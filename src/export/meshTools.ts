import type { MeshoptEncoder as Encoder, MeshoptSimplifier as Simplifier } from 'meshoptimizer';
import { EXPORT_CONFIG } from '../config/exportConfig';
import { padded, type Gltf, type GltfAccessor, type GltfView } from './glb';

export interface MeshTools {
  readonly encoder: typeof Encoder;
  readonly simplifier: typeof Simplifier;
}

export const COMPRESSION = 'EXT_meshopt_compression';
export const QUANTISATION = 'KHR_mesh_quantization';
const [VERTICES, INDICES] = [34962, 34963];

/** A mesh with its numbers taken apart. */
export interface MeshNumbers {
  indices: Uint32Array;
  count: number;
  readonly attributes: Record<string, Float32Array>;
}

let loading: Promise<MeshTools> | null = null;

/** The encoder is only fetched by those who export. */
export function loadMeshTools(): Promise<MeshTools> {
  loading ??= import('meshoptimizer').then(async ({ MeshoptEncoder: encoder, MeshoptSimplifier: simplifier }) => {
    await Promise.all([encoder.ready, simplifier.ready]);
    return { encoder, simplifier };
  });
  // A later try starts again.
  loading.catch(() => {
    loading = null;
  });
  return loading;
}

/** Drop triangles where that shows least. Seen from `far`, hard edges may soften and specks go. Where a texture changes sides, both keep the same edge. */
export function simplify(mesh: MeshNumbers, tolerance: number, { simplifier }: MeshTools, far = false): void {
  const { weights } = EXPORT_CONFIG;
  const { POSITION, NORMAL, COLOR_0 } = mesh.attributes;
  const parts = [[NORMAL, 3, weights.normal], [COLOR_0, 3, weights.color]] as const;
  const used = parts.filter(([values]) => values !== undefined);
  const stride = used.reduce((sum, [, width]) => sum + width, 0);
  const packed = new Float32Array(mesh.count * stride);
  let offset = 0;
  for (const [values, width] of used) {
    const step = values.length / mesh.count;
    for (let vertex = 0; vertex < mesh.count; vertex += 1) {
      for (let axis = 0; axis < width; axis += 1) {
        packed[vertex * stride + offset + axis] = values[vertex * step + axis];
      }
    }
    offset += width;
  }
  [mesh.indices] = simplifier.simplifyWithAttributes(mesh.indices, POSITION, 3, packed, stride, used.flatMap(([, width, weight]) => Array.from({ length: width }, () => weight)), null, 0, tolerance, far ? ['ErrorAbsolute', 'Permissive', 'Prune'] : ['ErrorAbsolute']);
}

/** A bare shape with no more triangles than collision needs. */
export function lighten(mesh: MeshNumbers, { simplifier }: MeshTools): void {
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
export function reorder(mesh: MeshNumbers, { encoder }: MeshTools): void {
  const indices = mesh.indices.slice();
  const [places, count] = encoder.reorderMesh(indices, true, true);
  for (const [name, values] of Object.entries(mesh.attributes)) {
    const width = values.length / mesh.count;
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
export class GlbWriter {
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
