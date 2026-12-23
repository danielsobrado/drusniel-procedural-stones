import { smoothstep } from './StoneVertexShading';

export interface IndexedPositions {
  readonly positions: Float32Array;
  readonly indices: Uint16Array;
}

/** Curvature thresholds that turn mesh shape into crease and ridge signals. */
export interface CurvatureRange {
  readonly creaseStart: number;
  readonly creaseEnd: number;
  readonly ridgeStart: number;
  readonly ridgeEnd: number;
}

/** Area-weighted smooth normals of a welded mesh. */
export function computeSmoothNormals(
  { positions, indices }: IndexedPositions,
  target: Float32Array = new Float32Array(positions.length)
): Float32Array {
  target.fill(0);
  for (let face = 0; face < indices.length; face += 3) {
    const a = indices[face] * 3;
    const b = indices[face + 1] * 3;
    const c = indices[face + 2] * 3;
    const ux = positions[c] - positions[b];
    const uy = positions[c + 1] - positions[b + 1];
    const uz = positions[c + 2] - positions[b + 2];
    const vx = positions[a] - positions[b];
    const vy = positions[a + 1] - positions[b + 1];
    const vz = positions[a + 2] - positions[b + 2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    for (let corner = 0; corner < 3; corner += 1) {
      const offset = indices[face + corner] * 3;
      target[offset] += nx;
      target[offset + 1] += ny;
      target[offset + 2] += nz;
    }
  }
  for (let offset = 0; offset < target.length; offset += 3) {
    const length = Math.hypot(target[offset], target[offset + 1], target[offset + 2]) || 1;
    target[offset] /= length;
    target[offset + 1] /= length;
    target[offset + 2] /= length;
  }
  return target;
}

/** Signed curvature per vertex: positive in creases, negative on ridges. */
export function computeCurvature(
  { positions, indices }: IndexedPositions,
  normals: Float32Array
): Float32Array {
  const count = positions.length / 3;
  const sums = new Float32Array(positions.length);
  const lengths = new Float32Array(count);
  for (let index = 0; index < indices.length; index += 1) {
    const from = indices[index];
    const to = indices[index % 3 === 2 ? index - 2 : index + 1];
    let squared = 0;
    for (let axis = 0; axis < 3; axis += 1) {
      const delta = positions[to * 3 + axis] - positions[from * 3 + axis];
      sums[from * 3 + axis] += delta;
      squared += delta * delta;
    }
    lengths[from] += Math.sqrt(squared);
  }
  return Float32Array.from({ length: count }, (_, vertex) => {
    const offset = vertex * 3;
    const projected =
      sums[offset] * normals[offset] +
      sums[offset + 1] * normals[offset + 1] +
      sums[offset + 2] * normals[offset + 2];
    return projected / Math.max(lengths[vertex], 1e-6);
  });
}

export function creaseSignal(curvature: number, range: CurvatureRange): number {
  return smoothstep(curvature, range.creaseStart, range.creaseEnd);
}

export function ridgeSignal(curvature: number, range: CurvatureRange): number {
  return smoothstep(-curvature, range.ridgeStart, range.ridgeEnd);
}

export interface MeshBounds {
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly footprintRadius: number;
}

/** Size of a body resting on y = 0 and centred on the vertical axis. */
export function measureBody(positions: Float32Array): MeshBounds {
  let width = 0;
  let height = 0;
  let depth = 0;
  let footprintRadius = 0;
  for (let offset = 0; offset < positions.length; offset += 3) {
    const x = positions[offset];
    const z = positions[offset + 2];
    width = Math.max(width, Math.abs(x) * 2);
    height = Math.max(height, positions[offset + 1]);
    depth = Math.max(depth, Math.abs(z) * 2);
    footprintRadius = Math.max(footprintRadius, Math.hypot(x, z));
  }
  return { width, height, depth, footprintRadius };
}
