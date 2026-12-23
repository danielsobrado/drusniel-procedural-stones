import { shaftBox, type BodyField, type Shaft } from './FormationField';

const BLOCK = 4;
/** Blocks are skipped in steps of this many cells, judged by the lattice point between them. */
const STEP = 2;
/** Most that a carved field changes per metre, steps aside. */
const STEEPEST = 1.35;
/** Cells farther than this many cells from the surface cannot be crossed by it. */
const CROSSED_WITHIN = Math.sqrt(3) * 2;
/** Pull towards the middle of a cell's crossings, where the planes leave it free. */
const CENTRING = 0.08;
const OVERSHOOT = 0.2;
const PROBE = 0.06;
const EDGES = [
  [0, 1, 0], [2, 3, 0], [4, 5, 0], [6, 7, 0],
  [0, 2, 1], [1, 3, 1], [4, 6, 1], [5, 7, 1],
  [0, 4, 2], [1, 5, 2], [2, 6, 2], [3, 7, 2]
] as const;

/** Welded triangles with one surface normal per triangle, so creases stay known. */
export interface FacetNet {
  readonly positions: readonly number[];
  readonly indices: readonly number[];
  /** Three numbers per triangle. */
  readonly facings: readonly number[];
}

/**
 * Mesh a body's field by dual contouring: each crossed cell gets one vertex at
 * the corner, edge or plane that the surface forms inside it, so breaks stay
 * sharp on a coarse grid. Only blocks near the surface are sampled.
 */
export function meshField(field: BodyField, cell: number, floor: number): FacetNet {
  const { bounds, slack, body } = field;
  const pad = cell * 2;
  const origin = [bounds.min[0] - pad, Math.max(bounds.min[1] - pad, floor), bounds.min[2] - pad];
  const blocks = origin.map((start, axis) =>
    Math.max(1, Math.ceil((bounds.max[axis] + pad - start) / (cell * BLOCK)))
  );
  const [countX, countY, countZ] = blocks.map((count) => count * BLOCK + 1);
  const strideY = countX;
  const strideZ = countX * countY;
  const strides = [1, strideY, strideZ];
  const size = strideZ * countZ;
  const values = new Float32Array(size).fill(NaN);
  const vertexOf = new Int32Array(size).fill(-1);
  const crossingOf = new Int32Array(size * 3).fill(-1);
  /** Position and normal of every crossed lattice edge. */
  const crossings: number[] = [];
  const positions: number[] = [];
  const active: { x: number; y: number; z: number; shafts: readonly Shaft[] }[] = [];

  const half = (cell * BLOCK) / 2;
  const reach = (half * Math.sqrt(3) + cell) * STEEPEST + slack;
  const boxes = body.shafts.map((shaft) => shaftBox(shaft, reach + body.merge));
  for (let bz = 0; bz < blocks[2]; bz += 1) {
    for (let by = 0; by < blocks[1]; by += 1) {
      for (let bx = 0; bx < blocks[0]; bx += 1) {
        const x = origin[0] + bx * BLOCK * cell + half;
        const y = origin[1] + by * BLOCK * cell + half;
        const z = origin[2] + bz * BLOCK * cell + half;
        const shafts = body.shafts.filter((_, index) => {
          const [low, high] = boxes[index];
          return x > low[0] && x < high[0] && y > low[1] && y < high[1] && z > low[2] && z < high[2];
        });
        if (shafts.length > 0 && Math.abs(field.shape(x, y, z, shafts)) < reach) {
          active.push({ x: bx * BLOCK, y: by * BLOCK, z: bz * BLOCK, shafts });
        }
      }
    }
  }

  const corners = new Float64Array(8);
  const vertex: [number, number, number] = [0, 0, 0];
  for (const { x: startX, y: startY, z: startZ, shafts } of active) {
    const sample = (x: number, y: number, z: number): number => {
      const at = x + y * strideY + z * strideZ;
      let value = values[at];
      if (Number.isNaN(value)) {
        value = field.surface(origin[0] + x * cell, origin[1] + y * cell, origin[2] + z * cell, shafts);
        values[at] = value;
      }
      return value;
    };
    const cross = (at: number, axis: number, x: number, y: number, z: number, a: number, b: number): number => {
      const known = crossingOf[at * 3 + axis];
      if (known >= 0) {
        return known;
      }
      const share = (a / (a - b)) * cell;
      const px = origin[0] + x * cell + (axis === 0 ? share : 0);
      const py = origin[1] + y * cell + (axis === 1 ? share : 0);
      const pz = origin[2] + z * cell + (axis === 2 ? share : 0);
      const step = cell * PROBE;
      const p = field.surface(px + step, py - step, pz - step, shafts);
      const q = field.surface(px - step, py - step, pz + step, shafts);
      const r = field.surface(px - step, py + step, pz - step, shafts);
      const s = field.surface(px + step, py + step, pz + step, shafts);
      const nx = p - q - r + s;
      const ny = -p - q + r + s;
      const nz = -p + q - r + s;
      const length = Math.hypot(nx, ny, nz) || 1;
      const index = crossings.length;
      crossings.push(px, py, pz, nx / length, ny / length, nz / length);
      crossingOf[at * 3 + axis] = index;
      return index;
    };

    for (let step = 0; step < (BLOCK / STEP) ** 3; step += 1) {
      const fromX = startX + (step & 1) * STEP;
      const fromY = startY + ((step >> 1) & 1) * STEP;
      const fromZ = startZ + (step >> 2) * STEP;
      if (Math.abs(sample(fromX + 1, fromY + 1, fromZ + 1)) > cell * CROSSED_WITHIN + slack * 0.35) {
        continue;
      }
      for (let index = 0; index < STEP ** 3; index += 1) {
        const x = fromX + (index & 1);
        const y = fromY + ((index >> 1) & 1);
        const z = fromZ + (index >> 2);
        let inside = 0;
        for (let corner = 0; corner < 8; corner += 1) {
          const value = sample(x + (corner & 1), y + ((corner >> 1) & 1), z + (corner >> 2));
          corners[corner] = value;
          inside += value < 0 ? 1 : 0;
        }
        if (inside === 0 || inside === 8) {
          continue;
        }
        const at = x + y * strideY + z * strideZ;
        const found: number[] = [];
        for (const [from, to, axis] of EDGES) {
          const a = corners[from];
          const b = corners[to];
          if (a < 0 !== b < 0) {
            const cornerX = x + (from & 1);
            const cornerY = y + ((from >> 1) & 1);
            const cornerZ = z + (from >> 2);
            found.push(
              cross(cornerX + cornerY * strideY + cornerZ * strideZ, axis, cornerX, cornerY, cornerZ, a, b)
            );
          }
        }
        solveCorner(crossings, found, vertex);
        vertexOf[at] = positions.length / 3;
        [x, y, z].forEach((index3, axis) => {
          const low = origin[axis] + (index3 - OVERSHOOT) * cell;
          const high = origin[axis] + (index3 + 1 + OVERSHOOT) * cell;
          positions.push(Math.min(high, Math.max(low, vertex[axis])));
        });
      }
    }
  }

  const indices: number[] = [];
  const facings: number[] = [];
  for (const { x: startX, y: startY, z: startZ } of active) {
    for (let z = startZ; z < startZ + BLOCK; z += 1) {
      for (let y = startY; y < startY + BLOCK; y += 1) {
        for (let x = startX; x < startX + BLOCK; x += 1) {
          const at = x + y * strideY + z * strideZ;
          const here = [x, y, z];
          for (let axis = 0; axis < 3; axis += 1) {
            const crossing = crossingOf[at * 3 + axis];
            const [u, v] = [(axis + 1) % 3, (axis + 2) % 3];
            if (crossing < 0 || here[u] === 0 || here[v] === 0) {
              continue;
            }
            const ring = [
              vertexOf[at],
              vertexOf[at - strides[u]],
              vertexOf[at - strides[u] - strides[v]],
              vertexOf[at - strides[v]]
            ];
            if (ring.every((entry) => entry >= 0)) {
              pushQuad(values[at] < 0 ? ring : ring.reverse(), crossings, crossing, positions, indices, facings);
            }
          }
        }
      }
    }
  }
  return { positions, indices, facings };
}

/** Point closest to all crossing planes, drawn gently to the middle of the crossings. */
function solveCorner(crossings: readonly number[], found: readonly number[], out: [number, number, number]): void {
  let mx = 0;
  let my = 0;
  let mz = 0;
  for (const at of found) {
    mx += crossings[at];
    my += crossings[at + 1];
    mz += crossings[at + 2];
  }
  mx /= found.length;
  my /= found.length;
  mz /= found.length;
  let xx = CENTRING;
  let yy = CENTRING;
  let zz = CENTRING;
  let [xy, xz, yz, bx, by, bz] = [0, 0, 0, 0, 0, 0];
  for (const at of found) {
    const nx = crossings[at + 3];
    const ny = crossings[at + 4];
    const nz = crossings[at + 5];
    const away = nx * (crossings[at] - mx) + ny * (crossings[at + 1] - my) + nz * (crossings[at + 2] - mz);
    xx += nx * nx;
    yy += ny * ny;
    zz += nz * nz;
    xy += nx * ny;
    xz += nx * nz;
    yz += ny * nz;
    bx += nx * away;
    by += ny * away;
    bz += nz * away;
  }
  const cx = yy * zz - yz * yz;
  const cy = xz * yz - xy * zz;
  const cz = xy * yz - xz * yy;
  const determinant = xx * cx + xy * cy + xz * cz;
  out[0] = mx + (cx * bx + cy * by + cz * bz) / determinant;
  out[1] = my + (cy * bx + (xx * zz - xz * xz) * by + (xy * xz - xx * yz) * bz) / determinant;
  out[2] = mz + (cz * bx + (xy * xz - xx * yz) * by + (xx * yy - xy * xy) * bz) / determinant;
}

function facing(positions: readonly number[], a: number, b: number, c: number, normal: readonly number[]): number {
  const [i, j, k] = [a * 3, b * 3, c * 3];
  const ux = positions[j] - positions[i];
  const uy = positions[j + 1] - positions[i + 1];
  const uz = positions[j + 2] - positions[i + 2];
  const vx = positions[k] - positions[i];
  const vy = positions[k + 1] - positions[i + 1];
  const vz = positions[k + 2] - positions[i + 2];
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  return (nx * normal[0] + ny * normal[1] + nz * normal[2]) / (Math.hypot(nx, ny, nz) || 1);
}

/** Split a quad along the diagonal whose triangles follow the surface best. */
function pushQuad(
  [a, b, c, d]: readonly number[],
  crossings: readonly number[],
  crossing: number,
  positions: readonly number[],
  indices: number[],
  facings: number[]
): void {
  const normal = [crossings[crossing + 3], crossings[crossing + 4], crossings[crossing + 5]];
  const first = Math.min(facing(positions, a, b, c, normal), facing(positions, a, c, d, normal));
  const second = Math.min(facing(positions, b, c, d, normal), facing(positions, b, d, a, normal));
  if (first >= second) {
    indices.push(a, b, c, a, c, d);
  } else {
    indices.push(b, c, d, b, d, a);
  }
  facings.push(...normal, ...normal);
}
