import type { Obstacle, ObstacleShape, Pose } from './BreakAnimator';
import type { Point } from './MiningTypes';
import { outward, STILL } from './poses';

/** A box along the axes, from its least to its greatest corner. */
export interface Region {
  readonly least: Point;
  readonly most: Point;
}

export function covers(outer: Region, inner: Region): boolean {
  return [0, 1, 2].every((axis) => outer.least[axis] <= inner.least[axis] && outer.most[axis] >= inner.most[axis]);
}

/** Room around points, `reach` wide on every side. */
export function regionAround(points: ArrayLike<number>, pose: Pose, reach: number): Region {
  const [least, most] = [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]];
  for (let at = 0; at < points.length; at += 3) {
    outward([points[at], points[at + 1], points[at + 2]], pose).forEach((value, axis) => {
      least[axis] = Math.min(least[axis], value - reach);
      most[axis] = Math.max(most[axis], value + reach);
    });
  }
  return { least: least as unknown as Point, most: most as unknown as Point };
}

/** Points of a mesh at the size of its obstacle. */
export function sized(points: ArrayLike<number>, [x, y, z]: Point = [1, 1, 1]): Float32Array {
  const scale = [x, y, z];
  return Float32Array.from(points, (value, at) => value * scale[at % 3]);
}

/** The triangles of a mesh that reach into a region; corners that are not used are left out. */
export function trianglesWithin(
  { positions, indices }: Extract<ObstacleShape, { kind: 'mesh' }>,
  { pose = STILL, scale }: Pick<Obstacle, 'pose' | 'scale'>,
  region?: Region
): { readonly positions: Float32Array; readonly indices: Uint32Array } {
  const own = sized(positions, scale);
  const all = indices === undefined ? Uint32Array.from({ length: own.length / 3 }, (_, at) => at) : Uint32Array.from(indices);
  // A mirrored mesh would face inwards.
  if (scale !== undefined && scale[0] * scale[1] * scale[2] < 0) {
    for (let at = 0; at < all.length; at += 3) {
      [all[at], all[at + 1]] = [all[at + 1], all[at]];
    }
  }
  if (region === undefined) {
    return { positions: own, indices: all };
  }
  const placed = new Float32Array(own.length);
  for (let at = 0; at < own.length; at += 3) {
    placed.set(outward([own[at], own[at + 1], own[at + 2]], pose), at);
  }
  const copies = new Map<number, number>();
  const kept: number[] = [];
  for (let at = 0; at < all.length; at += 3) {
    const corners = [all[at], all[at + 1], all[at + 2]];
    const near = [0, 1, 2].every((axis) => {
      const [a, b, c] = corners.map((corner) => placed[corner * 3 + axis]);
      return Math.max(a, b, c) >= region.least[axis] && Math.min(a, b, c) <= region.most[axis];
    });
    if (near) {
      for (const corner of corners) {
        const copy = copies.get(corner) ?? copies.size;
        copies.set(corner, copy);
        kept.push(copy);
      }
    }
  }
  const few = new Float32Array(copies.size * 3);
  copies.forEach((copy, corner) => few.set(own.subarray(corner * 3, corner * 3 + 3), copy * 3));
  return { positions: few, indices: Uint32Array.from(kept) };
}

/** Height of a height field above its own zero, at a place in its own space; its rim runs on beyond it. */
export function fieldHeight({ columns, rows, size, heights }: Extract<ObstacleShape, { kind: 'field' }>, [across, up, along]: Point, x: number, z: number): number {
  const place = (value: number, span: number, cells: number): number => Math.min(cells - 1e-6, Math.max(0, (value / span + 0.5) * cells));
  const [column, row] = [place(x, size[0] * across, columns), place(z, size[1] * along, rows)];
  const [c, r] = [Math.floor(column), Math.floor(row)];
  const [u, v] = [column - c, row - r];
  const at = (right: number, down: number): number => heights[(c + right) * (rows + 1) + r + down];
  return ((at(0, 0) * (1 - u) + at(1, 0) * u) * (1 - v) + (at(0, 1) * (1 - u) + at(1, 1) * u) * v) * up;
}
