import type { MeshoptEncoder as Encoder, MeshoptSimplifier as Simplifier } from 'meshoptimizer';
import { EXPORT_CONFIG } from '../config/exportConfig';
import { FLOAT, packGlb, padded, parseGlb, readAccessor, WIDTHS, type Glb, type Gltf, type GltfAccessor, type GltfNode, type GltfPrimitive, type GltfView } from './glb';

export type OptimiseMode = 'none' | 'quantised' | 'compressed';

export interface OptimiseOptions {
  readonly mode: OptimiseMode;
  /** Share of the triangles that is kept in what is seen. */
  readonly keep: number;
  /** Bring the collision mesh down to its budget. */
  readonly lightCollision: boolean;
}

interface Tools {
  readonly encoder: typeof Encoder;
  readonly simplifier: typeof Simplifier;
}

const QUANTISATION = 'KHR_mesh_quantization';
const COMPRESSION = 'EXT_meshopt_compression';
const [SHORT, BYTE_NORMAL, WORD, LONG] = [5123, 5120, 5123, 5125];
const [VERTICES, INDICES] = [34962, 34963];
const MOST = 65535;
/** Largest error of a simplified mesh, as a share of its size; the wanted count decides before that. */
const LOOSE = 0.05;

/** A mesh with its numbers taken apart. */
interface Mesh {
  indices: Uint32Array;
  count: number;
  readonly attributes: Record<string, Float32Array>;
}

let loading: Promise<Tools> | null = null;

/** The encoder is only fetched by those who export. */
function loadTools(): Promise<Tools> {
  loading ??= import('meshoptimizer').then(async ({ MeshoptEncoder: encoder, MeshoptSimplifier: simplifier }) => {
    await Promise.all([encoder.ready, simplifier.ready]);
    return { encoder, simplifier };
  });
  return loading;
}

const widthOf = (name: string): number => (name.startsWith('TEXCOORD') ? 2 : 3);

function readMesh(glb: Glb, { attributes, indices }: GltfPrimitive): Mesh {
  const named = Object.fromEntries(Object.entries(attributes).map(([name, accessor]) => [name, readAccessor(glb, accessor) as Float32Array]));
  const count = named.POSITION.length / 3;
  return { attributes: named, count, indices: indices === undefined ? Uint32Array.from({ length: count }, (_, at) => at) : (readAccessor(glb, indices) as Uint32Array) };
}

/** Drop triangles where that shows least. Where a texture changes sides, both keep the same edge. */
function simplify(mesh: Mesh, keep: number, { simplifier }: Tools): void {
  const { weights } = EXPORT_CONFIG;
  const { POSITION, NORMAL, COLOR_0, TEXCOORD_0 } = mesh.attributes;
  const parts = [[NORMAL, 3, weights.normal], [COLOR_0, 3, weights.color], [TEXCOORD_0, 2, weights.uv]] as const;
  const used = parts.filter(([values]) => values !== undefined);
  const stride = used.reduce((sum, [, width]) => sum + width, 0);
  const packed = new Float32Array(mesh.count * stride);
  let offset = 0;
  for (const [values, width] of used) {
    for (let vertex = 0; vertex < mesh.count; vertex += 1) {
      for (let axis = 0; axis < width; axis += 1) {
        packed[vertex * stride + offset + axis] = values[vertex * width + axis];
      }
    }
    offset += width;
  }
  const target = Math.max(3, Math.floor((mesh.indices.length * keep) / 3) * 3);
  [mesh.indices] = simplifier.simplifyWithAttributes(mesh.indices, POSITION, 3, packed, stride, used.flatMap(([, width, weight]) => Array.from({ length: width }, () => weight)), null, target, LOOSE);
}

/** A bare shape with no more triangles than collision needs. */
function lighten(mesh: Mesh, { simplifier }: Tools): void {
  const { triangles, error } = EXPORT_CONFIG.collision;
  const positions = mesh.attributes.POSITION;
  // Corners that were parted for their normals count as one.
  const same = simplifier.generatePositionRemap(positions, 3);
  const welded = mesh.indices.map((index) => same[index]);
  const target = Math.min(welded.length, triangles * 3);
  const [indices] = simplifier.simplify(welded, positions, 3, target, error / simplifier.getScale(positions, 3), ['Prune']);
  mesh.indices = indices;
}

/** Order triangles and vertices the way graphics cards read them fastest, and leave out what no triangle uses. */
function reorder(mesh: Mesh, { encoder }: Tools): void {
  const indices = mesh.indices.slice();
  const [places, count] = encoder.reorderMesh(indices, true, true);
  for (const [name, values] of Object.entries(mesh.attributes)) {
    const width = widthOf(name);
    const moved = new Float32Array(count * width);
    for (let vertex = 0; vertex < places.length; vertex += 1) {
      const place = places[vertex];
      if (place < count) {
        for (let axis = 0; axis < width; axis += 1) {
          moved[place * width + axis] = values[vertex * width + axis];
        }
      }
    }
    mesh.attributes[name] = moved;
  }
  mesh.indices = indices;
  mesh.count = count;
}

/** Collects numbers into one buffer, with or without compression. */
class Writer {
  public readonly views: GltfView[] = [];
  public readonly accessors: GltfAccessor[] = [];
  private readonly parts: Uint8Array[] = [];
  private length = 0;
  /** Bytes that the views take once they are decoded. */
  private decoded = 0;

  public constructor(private readonly encoder: typeof Encoder | null) {}

  private store(bytes: Uint8Array): number {
    const start = this.length;
    this.parts.push(bytes);
    this.length += padded(bytes.length);
    return start;
  }

  public plain(bytes: Uint8Array): number {
    return this.views.push({ buffer: 0, byteOffset: this.store(bytes), byteLength: bytes.length }) - 1;
  }

  public add(values: ArrayBufferView, count: number, stride: number, accessor: Omit<GltfAccessor, 'bufferView' | 'count'>, filter?: string): number {
    const bytes = new Uint8Array(values.buffer, values.byteOffset, values.byteLength);
    const mode = accessor.type === 'SCALAR' ? 'TRIANGLES' : 'ATTRIBUTES';
    const target = mode === 'TRIANGLES' ? INDICES : VERTICES;
    const strided = mode === 'ATTRIBUTES' && { byteStride: stride };
    if (this.encoder === null) {
      this.views.push({ buffer: 0, byteOffset: this.store(bytes), byteLength: bytes.length, ...strided, target });
    } else {
      const packed = this.encoder.encodeGltfBuffer(bytes, count, stride, mode);
      const extension = { buffer: 0, byteOffset: this.store(packed), byteLength: packed.length, byteStride: stride, count, mode, ...(filter && { filter }) };
      this.views.push({ buffer: 1, byteOffset: this.decoded, byteLength: bytes.length, ...strided, target, extensions: { [COMPRESSION]: extension } });
      this.decoded += padded(bytes.length);
    }
    return this.accessors.push({ bufferView: this.views.length - 1, count, ...accessor }) - 1;
  }

  public buffers(): Gltf['buffers'] {
    return [
      { byteLength: this.length },
      ...(this.encoder === null ? [] : [{ byteLength: this.decoded, extensions: { [COMPRESSION]: { fallback: true } } }])
    ];
  }

  public bin(): Uint8Array {
    const bin = new Uint8Array(this.length);
    let at = 0;
    for (const part of this.parts) {
      bin.set(part, at);
      at += padded(part.length);
    }
    return bin;
  }
}

/** Whole numbers for places, and the grid that leads back to metres. */
interface Grid {
  readonly origin: readonly number[];
  readonly step: number;
}

function writeMesh({ indices, count, attributes }: Mesh, writer: Writer, encoder: typeof Encoder | null): { readonly primitive: Pick<GltfPrimitive, 'attributes' | 'indices'>; readonly grid: Grid } {
  const { POSITION, NORMAL, COLOR_0, TEXCOORD_0, ...others } = attributes;
  const [least, most] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
  POSITION.forEach((value, at) => {
    least[at % 3] = Math.min(least[at % 3], value);
    most[at % 3] = Math.max(most[at % 3], value);
  });
  const step = Math.max(...most.map((value, axis) => value - least[axis]), 1e-6) / MOST;
  // Attributes have to start at multiples of four bytes, so three numbers take the room of four.
  const spread = <T extends Uint16Array | Int8Array>(values: Float32Array, into: T, change: (value: number, axis: number) => number): T => {
    values.forEach((value, at) => {
      into[Math.floor(at / 3) * 4 + (at % 3)] = change(value, at % 3);
    });
    return into;
  };
  const places = spread(POSITION, new Uint16Array(count * 4), (value, axis) => Math.round((value - least[axis]) / step));
  const span = most.map((value, axis) => Math.round((value - least[axis]) / step));
  const written: Record<string, number> = {
    POSITION: writer.add(places, count, 8, { componentType: SHORT, type: 'VEC3', min: [0, 0, 0], max: span })
  };
  if (NORMAL !== undefined) {
    written.NORMAL = writer.add(spread(NORMAL, new Int8Array(count * 4), (value) => Math.round(value * 127)), count, 4, { componentType: BYTE_NORMAL, normalized: true, type: 'VEC3' });
  }
  if (COLOR_0 !== undefined) {
    written.COLOR_0 = writer.add(spread(COLOR_0, new Uint16Array(count * 4), (value) => Math.round(Math.min(1, Math.max(0, value)) * MOST)), count, 8, { componentType: WORD, normalized: true, type: 'VEC3' });
  }
  if (TEXCOORD_0 !== undefined) {
    const packed = encoder?.encodeFilterExp(TEXCOORD_0, count, 8, EXPORT_CONFIG.uvBits, 'Separate');
    written.TEXCOORD_0 = writer.add(packed ?? TEXCOORD_0, count, 8, { componentType: FLOAT, type: 'VEC2' }, packed && 'EXPONENTIAL');
  }
  for (const [name, values] of Object.entries(others)) {
    const width = widthOf(name);
    written[name] = writer.add(values, count, width * 4, { componentType: FLOAT, type: width === 2 ? 'VEC2' : 'VEC3' });
  }
  const triangles = count > MOST ? indices : Uint16Array.from(indices);
  return {
    primitive: { attributes: written, indices: writer.add(triangles, triangles.length, triangles.BYTES_PER_ELEMENT, { componentType: count > MOST ? LONG : WORD, type: 'SCALAR' }) },
    grid: { origin: least, step }
  };
}

/** Lead a node from the grid of its mesh back to where the mesh was. */
function placeOnGrid(node: GltfNode, { origin: [x, y, z], step }: Grid): void {
  const { matrix, translation, rotation, scale } = node;
  if (matrix !== undefined) {
    const moved = [0, 1, 2, 3].map((row) => matrix[row] * x + matrix[4 + row] * y + matrix[8 + row] * z + matrix[12 + row]);
    node.matrix = [...matrix.slice(0, 12).map((value) => value * step), ...moved];
    return;
  }
  if (translation === undefined && rotation === undefined && scale === undefined) {
    node.translation = [x, y, z];
    node.scale = [step, step, step];
    return;
  }
  throw new Error('Nodes of a model are expected to have a matrix or no transform.');
}

/** Rewrite a model with smaller and better ordered meshes. Nodes, names, materials and pictures stay. */
export async function optimiseGlb(data: Uint8Array<ArrayBuffer>, { mode, keep, lightCollision }: OptimiseOptions): Promise<Uint8Array<ArrayBuffer>> {
  if (mode === 'none' && keep >= 1 && !lightCollision) {
    return data;
  }
  const tools = await loadTools();
  const glb = parseGlb(data);
  const { json } = glb;
  const encoder = mode === 'compressed' ? tools.encoder : null;
  const writer = new Writer(encoder);
  for (const image of json.images ?? []) {
    if (image.bufferView !== undefined) {
      const { byteOffset = 0, byteLength } = json.bufferViews![image.bufferView];
      image.bufferView = writer.plain(glb.bin.subarray(byteOffset, byteOffset + byteLength));
    }
  }
  json.meshes?.forEach(({ primitives }, index) => {
    const nodes = json.nodes!.filter(({ mesh }) => mesh === index);
    const bare = nodes.some(({ name = '' }) => isHidden(name));
    const [first] = primitives;
    const mesh = readMesh(glb, first);
    if (bare && lightCollision && nodes.some(({ name = '' }) => name.includes(COLLISION))) {
      lighten(mesh, tools);
    } else if (!bare && keep < 1) {
      simplify(mesh, keep, tools);
    }
    reorder(mesh, tools);
    if (mode === 'none') {
      Object.assign(first, writeFloats(mesh, writer));
      return;
    }
    const { primitive, grid } = writeMesh(mesh, writer, encoder);
    Object.assign(first, primitive);
    nodes.forEach((node) => placeOnGrid(node, grid));
  });
  json.bufferViews = writer.views;
  json.accessors = writer.accessors;
  json.buffers = writer.buffers();
  const needed = [...(mode === 'none' ? [] : [QUANTISATION]), ...(encoder === null ? [] : [COMPRESSION])];
  if (needed.length > 0) {
    json.extensionsUsed = [...new Set([...(json.extensionsUsed ?? []), ...needed])];
    json.extensionsRequired = [...new Set([...(json.extensionsRequired ?? []), ...needed])];
  }
  return packGlb({ json, bin: writer.bin() });
}

function writeFloats({ indices, count, attributes }: Mesh, writer: Writer): Pick<GltfPrimitive, 'attributes' | 'indices'> {
  const written = Object.fromEntries(
    Object.entries(attributes).map(([name, values]) => {
      const width = widthOf(name);
      const axes = [0, 1, 2].slice(0, width);
      const edge = (pick: (a: number, b: number) => number, from: number): number[] => values.reduce((found, value, at) => {
        found[at % width] = pick(found[at % width], value);
        return found;
      }, axes.map(() => from));
      const bounds = name === 'POSITION' && { min: edge(Math.min, Infinity), max: edge(Math.max, -Infinity) };
      const type = (Object.keys(WIDTHS) as (keyof typeof WIDTHS)[]).find((key) => WIDTHS[key] === width)!;
      return [name, writer.add(values, count, width * 4, { componentType: FLOAT, type, ...bounds })];
    })
  );
  const triangles = count > MOST ? indices : Uint16Array.from(indices);
  return { attributes: written, indices: writer.add(triangles, triangles.length, triangles.BYTES_PER_ELEMENT, { componentType: count > MOST ? LONG : WORD, type: 'SCALAR' }) };
}

/** Ends the name of a mesh that things collide with, and starts that of a hull. */
export const COLLISION = '-colonly';
export const HULL = 'UCX_';
/** Ends the name of the surface that can be walked on. */
export const WALKABLE = '-navmesh';

/** Whether a node is there for the engine, not for the eye. */
export function isHidden(name: string): boolean {
  return name.includes(COLLISION) || name.startsWith(HULL) || name.includes(WALKABLE);
}
