import type { Bounds } from './FormationField';
import { raise } from '../../raise';

const BLOCK = 4;
/** Blocks are skipped in steps of this many cells, judged by the lattice point between them. */
const STEP = 2;
/** Most that a carved field changes per metre, steps aside. */
const STEEPEST = 1.35;
/** Lattice points this many cells from the surface start a search; the rest is found by following it. */
const CROSSED_WITHIN = Math.sqrt(3) * 1.5;
/** Pull towards the middle of a cell's crossings, where the planes leave it free. */
const CENTRING = 0.08;
/** Corners stay this far inside their cell, so neighbouring triangles never fold over. */
const MARGIN = 0.02;
/** Reach of the measurement of a slope, in cells: steps finer than the mesh even out instead of tilting single triangles. */
const PROBE = 0.2;
/** The same where edges were cut on purpose. */
const EXACT_PROBE = 0.06;
const TRUSTED_AGREEMENT = 0.8;
/** How far a soft mesh evens out each time. */
const EVENING = 0.5;
const EDGES = [
  [0, 1, 0], [2, 3, 0], [4, 5, 0], [6, 7, 0],
  [0, 2, 1], [1, 3, 1], [4, 6, 1], [5, 7, 1],
  [0, 4, 2], [1, 5, 2], [2, 6, 2], [3, 7, 2]
] as const;

type Corner = readonly [number, number, number];

/** A solid given by its distance field, made of parts that each fill a box. */
export interface SolidField<Part> {
  readonly parts: readonly Part[];
  readonly bounds: Bounds;
  /** Most that relief can move the surface. */
  readonly slack: number;
  /** Most that relief adds outside the plain shape, where that is less. */
  readonly proud?: number;
  /** Cut by hand, so that steps are kept to the letter. */
  readonly exact?: boolean;
  /** Box around everything a part can touch, grown by a margin. */
  boxOf(part: Part, margin: number): readonly [Corner, Corner];
  /** Soft by nature: how often its mesh is evened out, so that rims run in curves instead of points. */
  readonly soft?: number;
  /** Distance without relief, for coarse tests. */
  shape(x: number, y: number, z: number, parts: readonly Part[]): number;
  surface(x: number, y: number, z: number, parts: readonly Part[]): number;
}

/** The same solid as a soft one. */
export function softly<Part>(field: SolidField<Part>, soft: number): SolidField<Part> {
  const { parts, bounds, slack, proud, exact } = field;
  return {
    parts, bounds, slack, proud, exact, soft,
    boxOf: (part, margin) => field.boxOf(part, margin),
    shape: (x, y, z, near) => field.shape(x, y, z, near),
    surface: (x, y, z, near) => field.surface(x, y, z, near)
  };
}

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
export function meshField<Part>(field: SolidField<Part>, cell: number, floor: number): FacetNet {
  const { bounds, slack, parts } = field;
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

  const half = (cell * BLOCK) / 2;
  const reach = (half * Math.sqrt(3) + cell) * STEEPEST + slack;
  const outer = reach - slack + (field.proud ?? slack);
  const boxes = parts.map((part) => field.boxOf(part, reach));
  const nearby: (readonly Part[] | undefined)[] = new Array(blocks[0] * blocks[1] * blocks[2]);
  /** Parts that can reach the block around a lattice point. */
  const partsAt = (x: number, y: number, z: number): readonly Part[] => {
    const bx = Math.min(blocks[0] - 1, Math.floor(x / BLOCK));
    const by = Math.min(blocks[1] - 1, Math.floor(y / BLOCK));
    const bz = Math.min(blocks[2] - 1, Math.floor(z / BLOCK));
    const at = bx + (by + bz * blocks[1]) * blocks[0];
    let near = nearby[at];
    if (near === undefined) {
      const px = origin[0] + bx * BLOCK * cell + half;
      const py = origin[1] + by * BLOCK * cell + half;
      const pz = origin[2] + bz * BLOCK * cell + half;
      near = parts.filter((_, index) => {
        const [low, high] = boxes[index];
        return px > low[0] && px < high[0] && py > low[1] && py < high[1] && pz > low[2] && pz < high[2];
      });
      nearby[at] = near;
    }
    return near;
  };
  const sample = (x: number, y: number, z: number): number => {
    const at = x + y * strideY + z * strideZ;
    let value = values[at];
    if (Number.isNaN(value)) {
      value = field.surface(origin[0] + x * cell, origin[1] + y * cell, origin[2] + z * cell, partsAt(x, y, z));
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
    const step = cell * (field.exact ? EXACT_PROBE : PROBE);
    const near = partsAt(x, y, z);
    const p = field.surface(px + step, py - step, pz - step, near);
    const q = field.surface(px - step, py - step, pz + step, near);
    const r = field.surface(px - step, py + step, pz - step, near);
    const t = field.surface(px + step, py + step, pz + step, near);
    const nx = p - q - r + t;
    const ny = -p - q + r + t;
    const nz = -p + q - r + t;
    const length = Math.hypot(nx, ny, nz) || 1;
    const index = crossings.length;
    crossings.push(px, py, pz, nx / length, ny / length, nz / length);
    crossingOf[at * 3 + axis] = index;
    return index;
  };

  const corners = new Float64Array(8);
  const vertex: [number, number, number] = [0, 0, 0];
  /** Cells to look at: 0 untouched, 1 waiting or done. */
  const met = new Uint8Array(size);
  const waiting: number[] = [];
  const crossed: number[] = [];
  const meet = (x: number, y: number, z: number): void => {
    const at = x + y * strideY + z * strideZ;
    if (x < 0 || y < 0 || z < 0 || x >= countX - 1 || y >= countY - 1 || z >= countZ - 1 || met[at] === 1) {
      return;
    }
    met[at] = 1;
    waiting.push(at);
  };
  const follow = (): void => {
    for (let at = waiting.pop(); at !== undefined; at = waiting.pop()) {
      const z = Math.floor(at / strideZ);
      const y = Math.floor((at - z * strideZ) / strideY);
      const x = at - z * strideZ - y * strideY;
      let inside = 0;
      for (let corner = 0; corner < 8; corner += 1) {
        const value = sample(x + (corner & 1), y + ((corner >> 1) & 1), z + (corner >> 2));
        corners[corner] = value;
        inside += value < 0 ? 1 : 0;
      }
      if (inside === 0 || inside === 8) {
        continue;
      }
      const found: number[] = [];
      for (const [from, to, axis] of EDGES) {
        const a = corners[from];
        const b = corners[to];
        if (a < 0 === b < 0) {
          continue;
        }
        const ex = from & 1;
        const ey = (from >> 1) & 1;
        const ez = from >> 2;
        found.push(cross(at + ex + ey * strideY + ez * strideZ, axis, x + ex, y + ey, z + ez, a, b));
        // The surface goes on into the cells that share this edge.
        const sideX = axis === 0 ? 0 : ex * 2 - 1;
        const sideY = axis === 1 ? 0 : ey * 2 - 1;
        const sideZ = axis === 2 ? 0 : ez * 2 - 1;
        meet(x + sideX, y, z);
        meet(x, y + sideY, z);
        meet(x, y, z + sideZ);
        meet(x + sideX, y + sideY, z + sideZ);
      }
      solveCorner(crossings, found, vertex);
      vertexOf[at] = positions.length / 3;
      crossed.push(at);
      const here = [x, y, z];
      for (let axis = 0; axis < 3; axis += 1) {
        const low = origin[axis] + (here[axis] + MARGIN) * cell;
        const high = origin[axis] + (here[axis] + 1 - MARGIN) * cell;
        positions.push(Math.min(high, Math.max(low, vertex[axis])));
      }
    }
  };

  for (let bz = 0; bz < blocks[2]; bz += 1) {
    for (let by = 0; by < blocks[1]; by += 1) {
      for (let bx = 0; bx < blocks[0]; bx += 1) {
        const [x, y, z] = [bx * BLOCK, by * BLOCK, bz * BLOCK];
        const near = partsAt(x, y, z);
        const away =
          near.length === 0
            ? Infinity
            : field.shape(
                origin[0] + x * cell + half,
                origin[1] + y * cell + half,
                origin[2] + z * cell + half,
                near
              );
        if (away <= -reach || away >= outer) {
          continue;
        }
        // Deep relief leaves a wide band of blocks in question; the carved field settles most at once.
        if (field.proud !== undefined && Math.abs(sample(x + STEP, y + STEP, z + STEP)) > reach - slack) {
          continue;
        }
        for (let step = 0; step < raise(BLOCK / STEP, 3); step += 1) {
          const fromX = x + (step & 1) * STEP;
          const fromY = y + ((step >> 1) & 1) * STEP;
          const fromZ = z + (step >> 2) * STEP;
          if (Math.abs(sample(fromX + 1, fromY + 1, fromZ + 1)) > cell * CROSSED_WITHIN) {
            continue;
          }
          for (let index = 0; index < raise(STEP, 3); index += 1) {
            meet(fromX + (index & 1), fromY + ((index >> 1) & 1), fromZ + (index >> 2));
          }
        }
        follow();
      }
    }
  }

  const indices: number[] = [];
  const facings: number[] = [];
  for (const at of crossed) {
    const z = Math.floor(at / strideZ);
    const y = Math.floor((at - z * strideZ) / strideY);
    const here = [at - z * strideZ - y * strideY, y, z];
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
  if (field.soft) {
    const cells = crossed.map((at) => {
      const z = Math.floor(at / strideZ);
      const y = Math.floor((at - z * strideZ) / strideY);
      return [at - z * strideZ - y * strideY, y, z] as const;
    });
    const clamped = (vertex: number, axis: number, value: number): number => {
      const low = origin[axis] + (cells[vertex][axis] + MARGIN) * cell;
      return Math.min(low + (1 - 2 * MARGIN) * cell, Math.max(low, value));
    };
    const even = evened(positions, indices, field.soft, clamped);
    return { positions: even, indices, facings: facingsOf(even, indices) };
  }
  return { positions, indices, facings };
}

/** Move every vertex towards the middle of its neighbours, as far as its own cell allows: other work relies on where it lies. */
function evened(
  positions: readonly number[], indices: readonly number[], rounds: number, clamped: (vertex: number, axis: number, value: number) => number
): number[] {
  let from = positions;
  for (let round = 0; round < rounds; round += 1) {
    const sums = new Float64Array(positions.length);
    const beside = new Uint16Array(positions.length / 3);
    for (let corner = 0; corner < indices.length; corner += 1) {
      const [vertex, next] = [indices[corner], indices[corner % 3 === 2 ? corner - 2 : corner + 1]];
      beside[vertex] += 1;
      for (let axis = 0; axis < 3; axis += 1) {
        sums[vertex * 3 + axis] += from[next * 3 + axis];
      }
    }
    from = from.map((value, at) => {
      const vertex = Math.floor(at / 3);
      return beside[vertex] === 0 ? value : clamped(vertex, at % 3, value + (sums[at] / beside[vertex] - value) * EVENING);
    });
  }
  return [...from];
}

export function facingsOf(positions: readonly number[], indices: readonly number[]): number[] {
  const facings: number[] = [];
  for (let face = 0; face < indices.length; face += 3) {
    facings.push(...triangleNormal(positions, indices[face], indices[face + 1], indices[face + 2]));
  }
  return facings;
}

/** Point closest to all crossing planes, drawn gently to the middle of the crossings. */
export function solveCorner(crossings: readonly number[], found: readonly number[], out: [number, number, number]): void {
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

/** Normal of a triangle by its own corners. */
function triangleNormal(positions: readonly number[], a: number, b: number, c: number): [number, number, number] {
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
  const length = Math.hypot(nx, ny, nz) || 1;
  return [nx / length, ny / length, nz / length];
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
  const agreement = (own: readonly number[]): number =>
    own[0] * normal[0] + own[1] * normal[1] + own[2] * normal[2];
  const cuts = [
    [a, b, c, a, c, d],
    [b, c, d, b, d, a]
  ].map((corners) => {
    const first = triangleNormal(positions, corners[0], corners[1], corners[2]);
    const second = triangleNormal(positions, corners[3], corners[4], corners[5]);
    return { corners, normals: [first, second], worst: Math.min(agreement(first), agreement(second)) };
  });
  const { corners, normals } = cuts[0].worst >= cuts[1].worst ? cuts[0] : cuts[1];
  indices.push(...corners);
  for (const own of normals) {
    // Where the mesh cuts a corner of the surface, it is lit as the triangle it is.
    facings.push(...(agreement(own) < TRUSTED_AGREEMENT ? own : normal));
  }
}
