import type { StoneMeshData } from '../../world/stones/StoneGeometry';
import { fieldNoise } from '../../world/stones/formation/FieldNoise';
import type { Point } from '../MiningTypes';
import { frameOf, type Vector } from '../Rubble';
import type { Bite } from './biteShape';
import type { Cutter } from './LatticeSolid';

/** Numbers of one stretch of a crack: its two ends, and the way the rock faces there. */
export const CRACK_STRIDE = 9;
/** Cracks that run from the blow to the rim of the chunk. */
const SPOKES = 4;
const WANDER = 0.32;

/** Where the surface of a mesh cracks before a chunk comes out: along its rim, and from the blow towards it. */
export function surfaceCracks({ positions, normals, indices }: Pick<StoneMeshData, 'positions' | 'normals' | 'indices'>, cutter: Cutter, { point, facing, size }: Bite, keep?: Uint8Array): number[] {
  const { min, max } = cutter;
  const [u, v] = frameOf(facing as Vector);
  const ways = Array.from({ length: SPOKES }, (_, index): Point => {
    const turn = ((index + 0.3) / SPOKES) * Math.PI * 2 + size * 7;
    return [0, 1, 2].map((axis) => u[axis] * Math.cos(turn) + v[axis] * Math.sin(turn)) as unknown as Point;
  });
  const known = new Map<number, readonly number[]>();
  const valuesOf = (vertex: number): readonly number[] => {
    let values = known.get(vertex);
    if (values === undefined) {
      const [x, y, z] = [positions[vertex * 3], positions[vertex * 3 + 1], positions[vertex * 3 + 2]];
      const bend = (fieldNoise(x * 2.7, y * 2.7, z * 2.7, 5) - 0.5) * 2 * WANDER * size;
      const off = [x - point[0], y - point[1], z - point[2]];
      values = [cutter.distance(x, y, z), ...ways.map((way) => off[0] * way[0] + off[1] * way[1] + off[2] * way[2] + bend)];
      known.set(vertex, values);
    }
    return values;
  };
  const lines: number[] = [];
  for (let face = 0; face < indices.length; face += 3) {
    if (keep !== undefined && keep[face / 3] === 0) {
      continue;
    }
    const corners = [indices[face], indices[face + 1], indices[face + 2]];
    if (corners.some((vertex) => [0, 1, 2].some((axis) => positions[vertex * 3 + axis] < min[axis] || positions[vertex * 3 + axis] > max[axis]))) {
      continue;
    }
    const values = corners.map(valuesOf);
    if (values.every(([rim]) => rim > 0)) {
      continue;
    }
    for (let line = 0; line <= SPOKES; line += 1) {
      // Spokes go one way only, and end at the rim.
      if (line > 0 && (values.some(([rim]) => rim > 0) || values[0][1 + (line % SPOKES)] < 0)) {
        continue;
      }
      const ends: number[] = [];
      for (let corner = 0; corner < 3; corner += 1) {
        const [a, b] = [values[corner][line], values[(corner + 1) % 3][line]];
        if (a < 0 !== b < 0) {
          const share = a / (a - b);
          const [from, to] = [corners[corner] * 3, corners[(corner + 1) % 3] * 3];
          for (let axis = 0; axis < 3; axis += 1) {
            ends.push(positions[from + axis] + (positions[to + axis] - positions[from + axis]) * share);
          }
        }
      }
      if (ends.length === 6) {
        const at = corners[0] * 3;
        lines.push(...ends, normals[at], normals[at + 1], normals[at + 2]);
      }
    }
  }
  return lines;
}
