import type { Lump, Rubble, Vector } from './Rubble';

/** A plane that a lump could part along. */
export interface Cut {
  readonly normal: Vector;
  readonly offset: number;
  /** What speaks against it: 0 leaves two sturdy pieces of the wanted size and square edges. */
  readonly cost: number;
}

export interface CutWish {
  /** Proportions of a piece, in any order. */
  readonly stretch: readonly number[];
  /** Share of the volume below the plane that is asked for. */
  readonly share: number;
  /** Least share for either side. */
  readonly least: number;
}

/** Cells along the longest side of a lump, for judging its inside. */
const CELLS = 15;
/** Planes tried along each normal. */
const PLANES = 28;
/** Triangles that are enough to tell the edges of a cut. */
const EDGES = 2600;
/** A cube of points reaches this many times its spread to either side. */
const SPREAD = Math.sqrt(12);
/** Cosine between a face and a cut from which their edge counts as a blade, and what is left at its worst. */
const BLUNT = 0.55;
const WEIGHT = { shape: 1.5, blade: 1.1, share: 1.3 } as const;
/** Sums kept for each layer of points: how many, where, and their products. */
const SUMS = 10;

/** Points spread evenly through a lump, three numbers each. */
function inside(rubble: Rubble, lump: Lump): Float64Array {
  const { points, pointOf } = rubble;
  const { corners } = lump;
  const [from, to] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
  for (const corner of corners) {
    const at = pointOf[corner] * 3;
    for (let axis = 0; axis < 3; axis += 1) {
      from[axis] = Math.min(from[axis], points[at + axis]);
      to[axis] = Math.max(to[axis], points[at + axis]);
    }
  }
  const cell = Math.max(to[0] - from[0], to[1] - from[1], to[2] - from[2]) / CELLS;
  const [columns, rows] = [0, 2].map((axis) => Math.max(1, Math.ceil((to[axis] - from[axis]) / cell)));
  // Off the middle, so that no line runs along the edges of a regular mesh.
  const [startX, startZ] = [from[0] + cell * 0.4871, from[2] + cell * 0.5163];
  const crossings: number[][] = Array.from({ length: columns * rows }, () => []);
  for (let at = 0; at < corners.length; at += 3) {
    const [a, b, c] = [pointOf[corners[at]] * 3, pointOf[corners[at + 1]] * 3, pointOf[corners[at + 2]] * 3];
    const [ax, az, bx, bz, cx, cz] = [points[a], points[a + 2], points[b], points[b + 2], points[c], points[c + 2]];
    const area = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
    if (area === 0) {
      continue;
    }
    const lastColumn = Math.min(columns - 1, Math.floor((Math.max(ax, bx, cx) - startX) / cell));
    const lastRow = Math.min(rows - 1, Math.floor((Math.max(az, bz, cz) - startZ) / cell));
    const firstRow = Math.max(0, Math.ceil((Math.min(az, bz, cz) - startZ) / cell));
    for (let column = Math.max(0, Math.ceil((Math.min(ax, bx, cx) - startX) / cell)); column <= lastColumn; column += 1) {
      const x = startX + column * cell;
      for (let row = firstRow; row <= lastRow; row += 1) {
        const z = startZ + row * cell;
        const u = ((bx - x) * (cz - z) - (bz - z) * (cx - x)) / area;
        const v = ((cx - x) * (az - z) - (cz - z) * (ax - x)) / area;
        if (u >= 0 && v >= 0 && u + v <= 1) {
          crossings[row * columns + column].push(points[a + 1] * u + points[b + 1] * v + points[c + 1] * (1 - u - v));
        }
      }
    }
  }
  const found: number[] = [];
  crossings.forEach((heights, index) => {
    heights.sort((a, b) => a - b);
    const [x, z] = [startX + (index % columns) * cell, startZ + Math.floor(index / columns) * cell];
    for (let span = 0; span + 1 < heights.length; span += 2) {
      for (let y = from[1] + cell * Math.ceil((heights[span] - from[1]) / cell); y < heights[span + 1]; y += cell) {
        found.push(x, y, z);
      }
    }
  });
  return Float64Array.from(found);
}

/** Spread of points along their own three axes, longest first: square roots of the eigenvalues of their covariance. */
function spreads(sums: ArrayLike<number>, at: number): readonly [number, number, number] {
  const count = sums[at];
  const [x, y, z] = [sums[at + 1] / count, sums[at + 2] / count, sums[at + 3] / count];
  const [xx, yy, zz] = [sums[at + 4] / count - x * x, sums[at + 5] / count - y * y, sums[at + 6] / count - z * z];
  const [xy, xz, yz] = [sums[at + 7] / count - x * y, sums[at + 8] / count - x * z, sums[at + 9] / count - y * z];
  // A few turns of Jacobi's method; it needs no more than square roots, so every machine agrees.
  const m = [xx, xy, xz, xy, yy, yz, xz, yz, zz];
  for (let turn = 0; turn < 12; turn += 1) {
    const [p, q] = ([[0, 1], [0, 2], [1, 2]] as const)[turn % 3];
    const off = m[p * 3 + q];
    if (Math.abs(off) < 1e-14) {
      continue;
    }
    const half = (m[q * 4] - m[p * 4]) / (2 * off);
    const t = (half >= 0 ? 1 : -1) / (Math.abs(half) + Math.sqrt(half * half + 1));
    const c = 1 / Math.sqrt(t * t + 1);
    const s = t * c;
    for (let k = 0; k < 3; k += 1) {
      const [kp, kq] = [m[k * 3 + p], m[k * 3 + q]];
      m[k * 3 + p] = c * kp - s * kq;
      m[k * 3 + q] = s * kp + c * kq;
    }
    for (let k = 0; k < 3; k += 1) {
      const [pk, qk] = [m[p * 3 + k], m[q * 3 + k]];
      m[p * 3 + k] = c * pk - s * qk;
      m[q * 3 + k] = s * pk + c * qk;
    }
  }
  return [m[0], m[4], m[8]].map((value) => Math.sqrt(Math.max(0, value))).sort((a, b) => b - a) as unknown as [number, number, number];
}

/** Judges planes through one lump. */
export class CutChoice {
  private readonly cloud: Float64Array;

  public constructor(private readonly rubble: Rubble, private readonly lump: Lump) {
    this.cloud = inside(rubble, lump);
  }

  /** How well a set of points has the wanted proportions, 0 to 1. */
  private shape(sums: ArrayLike<number>, at: number, stretch: readonly number[], thickness: number): number {
    if (sums[at] < 4) {
      return 0;
    }
    // A layer of one cell still has the thickness of the cell.
    const sides = spreads(sums, at).map((spread, index) => (spread * SPREAD + thickness) / stretch[index]);
    return Math.min(...sides) / Math.max(...sides);
  }

  /** Planes across some normals, best first. */
  public best(normals: readonly Vector[], { stretch, share, least }: CutWish, whim: () => number): Cut[] {
    const { cloud, lump, rubble: { points, pointOf } } = this;
    const { corners } = lump;
    const count = cloud.length / 3;
    const sorted = [...stretch].sort((a, b) => b - a);
    const thickness = Math.cbrt(lump.volume / Math.max(1, count));
    const step = Math.max(1, Math.floor(corners.length / 3 / EDGES)) * 3;
    const cuts: Cut[] = [];
    for (const normal of normals) {
      const [nx, ny, nz] = normal;
      let [low, high] = [Infinity, -Infinity];
      for (let at = 0; at < cloud.length; at += 3) {
        const reach = cloud[at] * nx + cloud[at + 1] * ny + cloud[at + 2] * nz;
        low = Math.min(low, reach);
        high = Math.max(high, reach);
      }
      const width = (high - low) / PLANES;
      if (!(width > 0)) {
        continue;
      }
      const layers = new Float64Array(PLANES * SUMS);
      for (let at = 0; at < cloud.length; at += 3) {
        const [x, y, z] = [cloud[at], cloud[at + 1], cloud[at + 2]];
        const layer = Math.min(PLANES - 1, Math.floor((x * nx + y * ny + z * nz - low) / width)) * SUMS;
        layers[layer] += 1;
        layers[layer + 1] += x;
        layers[layer + 2] += y;
        layers[layer + 3] += z;
        layers[layer + 4] += x * x;
        layers[layer + 5] += y * y;
        layers[layer + 6] += z * z;
        layers[layer + 7] += x * y;
        layers[layer + 8] += x * z;
        layers[layer + 9] += y * z;
      }
      // Rim of each plane and how much of it would be a blade, as steps from one plane to the next.
      const [rim, blade] = [new Float64Array(PLANES + 1), new Float64Array(PLANES + 1)];
      for (let at = 0; at < corners.length; at += step) {
        const [a, b, c] = [pointOf[corners[at]] * 3, pointOf[corners[at + 1]] * 3, pointOf[corners[at + 2]] * 3];
        const [p, q, r] = [a, b, c].map((from) => points[from] * nx + points[from + 1] * ny + points[from + 2] * nz - low);
        const first = Math.min(PLANES, Math.max(0, Math.ceil(Math.min(p, q, r) / width)));
        const last = Math.min(PLANES, Math.max(0, Math.ceil(Math.max(p, q, r) / width)));
        const [ux, uy, uz] = [points[b] - points[a], points[b + 1] - points[a + 1], points[b + 2] - points[a + 2]];
        const [vx, vy, vz] = [points[c] - points[a], points[c + 1] - points[a + 1], points[c + 2] - points[a + 2]];
        const [mx, my, mz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
        const area = Math.sqrt(mx * mx + my * my + mz * mz);
        if (area === 0 || first === last) {
          continue;
        }
        const lean = Math.abs(mx * nx + my * ny + mz * nz) / area;
        // Length of the line that a plane draws over a triangle of this size.
        const line = (area / (Math.max(p, q, r) - Math.min(p, q, r))) * Math.sqrt(Math.max(0, 1 - lean * lean));
        const sharp = line * Math.max(0, (lean - BLUNT) / (1 - BLUNT));
        rim[first] += line;
        rim[last] -= line;
        blade[first] += sharp;
        blade[last] -= sharp;
      }
      const [below, above] = [new Float64Array(SUMS), new Float64Array(SUMS)];
      for (let at = 0; at < layers.length; at += 1) {
        above[at % SUMS] += layers[at];
      }
      let [length, sharp] = [rim[0], blade[0]];
      for (let plane = 1; plane < PLANES; plane += 1) {
        for (let sum = 0; sum < SUMS; sum += 1) {
          const value = layers[(plane - 1) * SUMS + sum];
          below[sum] += value;
          above[sum] -= value;
        }
        length += rim[plane];
        sharp += blade[plane];
        const part = below[0] / count;
        if (Math.min(part, 1 - part) < least) {
          continue;
        }
        const worse = Math.min(this.shape(below, 0, sorted, thickness), this.shape(above, 0, sorted, thickness));
        const cost =
          WEIGHT.shape * (1 - worse) +
          WEIGHT.blade * (sharp / Math.max(length, 1e-9)) +
          WEIGHT.share * Math.min(Math.abs(part - share), Math.abs(1 - part - share)) * 2;
        cuts.push({ normal, offset: low + plane * width, cost: cost * whim() });
      }
    }
    return cuts.sort((a, b) => a.cost - b.cost);
  }
}
