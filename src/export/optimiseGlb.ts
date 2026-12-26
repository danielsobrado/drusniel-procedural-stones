import type { MeshoptEncoder as Encoder } from 'meshoptimizer';
import { EXPORT_CONFIG } from '../config/exportConfig';
import { FLOAT, packGlb, parseGlb, readAccessor, WIDTHS, type Glb, type GltfMaterial, type GltfNode, type GltfPrimitive, type GltfTextureInfo } from './glb';
import { COLLISION, isHidden, levelOf, TREE } from './nodeNames';
import { COMPRESSION, GlbWriter, lighten, loadMeshTools, QUANTISATION, reorder, simplify, type MeshNumbers } from './meshTools';

export type OptimiseMode = 'none' | 'quantised' | 'compressed';

export interface OptimiseOptions {
  readonly mode: OptimiseMode;
  /** Metres that each level may move when triangles are dropped; nothing is dropped at 0. */
  readonly tolerances: readonly number[];
  /** Bring the collision mesh down to its budget. */
  readonly lightCollision: boolean;
}

const TRANSFORM = 'KHR_texture_transform';
const [WORD, BYTE_NORMAL, SMALL, LONG] = [5123, 5120, 5121, 5125];
const MOST = 65535;

function readMesh(glb: Glb, { attributes, indices }: GltfPrimitive): MeshNumbers {
  const named = Object.fromEntries(Object.entries(attributes).map(([name, accessor]) => [name, readAccessor(glb, accessor) as Float32Array]));
  const count = named.POSITION.length / 3;
  return { attributes: named, count, indices: indices === undefined ? Uint32Array.from({ length: count }, (_, at) => at) : (readAccessor(glb, indices) as Uint32Array) };
}

/** Whole numbers for texture coordinates, one grid for all meshes of a material. */
interface UvGrid {
  readonly origin: readonly [number, number];
  readonly span: number;
}

/** The grids of materials whose coordinates fit one finely enough, and whose textures are not turned already. */
function uvGrids(meshes: readonly (readonly [number | undefined, MeshNumbers])[], materials: readonly GltfMaterial[]): Map<number, UvGrid> {
  const edges = new Map<number, [number, number, number, number]>();
  for (const [material, { attributes: { TEXCOORD_0 } }] of meshes) {
    if (material !== undefined && TEXCOORD_0 !== undefined) {
      const edge = edges.get(material) ?? [Infinity, Infinity, -Infinity, -Infinity];
      TEXCOORD_0.forEach((value, at) => {
        edge[at % 2] = Math.min(edge[at % 2], value);
        edge[2 + (at % 2)] = Math.max(edge[2 + (at % 2)], value);
      });
      edges.set(material, edge);
    }
  }
  const grids = new Map<number, UvGrid>();
  edges.forEach(([left, low, right, high], material) => {
    const span = Math.max(right - left, high - low, Number.EPSILON);
    const textures = texturesOf(materials[material]);
    const free = textures.length > 0 && textures.every(({ extensions }) => extensions?.[TRANSFORM] === undefined);
    if (free && span / MOST <= EXPORT_CONFIG.uv.step) {
      grids.set(material, { origin: [left, low], span });
    }
  });
  return grids;
}

const texturesOf = ({ pbrMetallicRoughness, normalTexture, occlusionTexture, emissiveTexture }: GltfMaterial): GltfTextureInfo[] =>
  [pbrMetallicRoughness?.baseColorTexture, pbrMetallicRoughness?.metallicRoughnessTexture, normalTexture, occlusionTexture, emissiveTexture].filter((info) => info !== undefined);

/** Have the textures of a material read whole numbers. */
function readFromGrid(material: GltfMaterial, { origin, span }: UvGrid): void {
  texturesOf(material).forEach((info) => {
    info.extensions = { ...info.extensions, [TRANSFORM]: { offset: origin, scale: [span, span] } };
  });
}

/** Whole numbers for places, and the grid that leads back to metres. */
interface Grid {
  readonly origin: readonly number[];
  readonly step: number;
}

function writeMesh({ indices, count, attributes }: MeshNumbers, writer: GlbWriter, encoder: typeof Encoder | null, uvGrid: UvGrid | undefined, fine: number): { readonly primitive: Pick<GltfPrimitive, 'attributes' | 'indices'>; readonly grid: Grid } {
  const { POSITION, NORMAL, COLOR_0, TEXCOORD_0, ...others } = attributes;
  const [least, most] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
  POSITION.forEach((value, at) => {
    least[at % 3] = Math.min(least[at % 3], value);
    most[at % 3] = Math.max(most[at % 3], value);
  });
  const step = Math.max(fine, Math.max(...most.map((value, axis) => value - least[axis])) / MOST);
  // Attributes have to start at multiples of four bytes, so three numbers take the room of four.
  const spread = <T extends Uint16Array | Uint8Array | Int8Array | Float32Array>(values: Float32Array, into: T, change: (value: number, axis: number) => number): T => {
    values.forEach((value, at) => {
      into[Math.floor(at / 3) * 4 + (at % 3)] = change(value, at % 3);
    });
    return into;
  };
  const places = spread(POSITION, new Uint16Array(count * 4), (value, axis) => Math.round((value - least[axis]) / step));
  const span = most.map((value, axis) => Math.round((value - least[axis]) / step));
  const written: Record<string, number> = {
    POSITION: writer.add(places, count, 8, { componentType: WORD, type: 'VEC3', min: [0, 0, 0], max: span })
  };
  if (NORMAL !== undefined) {
    // Two of three numbers tell a direction, which packs better.
    const packed = encoder?.encodeFilterOct(spread(NORMAL, new Float32Array(count * 4), (value) => value), count, 4, 8);
    written.NORMAL = writer.add(
      packed ?? spread(NORMAL, new Int8Array(count * 4), (value) => Math.round(value * 127)), count, 4,
      { componentType: BYTE_NORMAL, normalized: true, type: 'VEC3' }, packed && 'OCTAHEDRAL'
    );
  }
  if (COLOR_0 !== undefined) {
    written.COLOR_0 = writer.add(spread(COLOR_0, new Uint8Array(count * 4), (value) => Math.round(Math.min(1, Math.max(0, value)) * 255)), count, 4, { componentType: SMALL, normalized: true, type: 'VEC3' });
  }
  if (TEXCOORD_0 !== undefined && uvGrid !== undefined) {
    const { origin, span: width } = uvGrid;
    const words = Uint16Array.from(TEXCOORD_0, (value, at) => Math.round(((value - origin[at % 2]) / width) * MOST));
    written.TEXCOORD_0 = writer.add(words, count, 4, { componentType: WORD, normalized: true, type: 'VEC2' });
  } else if (TEXCOORD_0 !== undefined) {
    const packed = encoder?.encodeFilterExp(TEXCOORD_0, count, 8, EXPORT_CONFIG.uv.bits, 'Separate');
    written.TEXCOORD_0 = writer.add(packed ?? TEXCOORD_0, count, 8, { componentType: FLOAT, type: 'VEC2' }, packed && 'EXPONENTIAL');
  }
  for (const [name, values] of Object.entries(others)) {
    const width = values.length / count;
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

/** How much larger than its numbers a node shows a mesh. */
function scaleOf({ matrix, scale }: GltfNode): number {
  return matrix === undefined ? (scale?.[0] ?? 1) : Math.hypot(matrix[0], matrix[1], matrix[2]);
}

/** Rewrite a model with smaller and better ordered meshes. Nodes, names and pictures stay. */
export async function optimiseGlb(data: Uint8Array<ArrayBuffer>, { mode, tolerances, lightCollision }: OptimiseOptions): Promise<Uint8Array<ArrayBuffer>> {
  if (mode === 'none' && !lightCollision && tolerances.every((tolerance) => tolerance === 0)) {
    return data;
  }
  const tools = await loadMeshTools();
  const glb = parseGlb(data);
  const { json } = glb;
  const encoder = mode === 'compressed' ? tools.encoder : null;
  const writer = new GlbWriter(encoder);
  for (const image of json.images ?? []) {
    if (image.bufferView !== undefined) {
      const { byteOffset = 0, byteLength } = json.bufferViews![image.bufferView];
      image.bufferView = writer.plain(glb.bin.subarray(byteOffset, byteOffset + byteLength));
    }
  }
  const read = (json.meshes ?? []).map(({ primitives: [primitive] }, index) => {
    const nodes = json.nodes!.filter(({ mesh }) => mesh === index);
    const [{ name = '' }] = nodes;
    const mesh = readMesh(glb, primitive);
    const tolerance = tolerances[levelOf(name)] ?? 0;
    const size = scaleOf(nodes[0]);
    if (lightCollision && name.includes(COLLISION)) {
      lighten(mesh, tools);
    } else if (!isHidden(name) && !name.includes(TREE) && tolerance > 0) {
      simplify(mesh, tolerance / size, tools);
    }
    reorder(mesh, tools);
    return { nodes, primitive, mesh, size };
  });
  const grids = mode === 'none' ? new Map<number, UvGrid>() : uvGrids(read.map(({ primitive, mesh }) => [primitive.material, mesh]), json.materials ?? []);
  for (const { nodes, primitive, mesh, size } of read) {
    if (mode === 'none') {
      Object.assign(primitive, writeFloats(mesh, writer));
    } else {
      const { primitive: written, grid } = writeMesh(mesh, writer, encoder, grids.get(primitive.material ?? -1), EXPORT_CONFIG.grid / size);
      Object.assign(primitive, written);
      nodes.forEach((node) => placeOnGrid(node, grid));
    }
  }
  grids.forEach((grid, material) => readFromGrid(json.materials![material], grid));
  json.bufferViews = writer.views;
  json.accessors = writer.accessors;
  json.buffers = writer.buffers();
  const needed = [...(mode === 'none' ? [] : [QUANTISATION]), ...(encoder === null ? [] : [COMPRESSION]), ...(grids.size === 0 ? [] : [TRANSFORM])];
  if (needed.length > 0) {
    json.extensionsUsed = [...new Set([...(json.extensionsUsed ?? []), ...needed])];
    json.extensionsRequired = [...new Set([...(json.extensionsRequired ?? []), ...needed])];
  }
  return packGlb({ json, bin: writer.bin() });
}

function writeFloats({ indices, count, attributes }: MeshNumbers, writer: GlbWriter): Pick<GltfPrimitive, 'attributes' | 'indices'> {
  const written = Object.fromEntries(
    Object.entries(attributes).map(([name, values]) => {
      const width = values.length / count;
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
