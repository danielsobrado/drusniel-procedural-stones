import type { CrystalHabit } from '../../config/crystalConfig';
import { StoneRandom } from '../stones/StoneRandom';

/** Outward normal and distance from the origin. */
export type Plane = readonly [number, number, number, number];
type Point = readonly [number, number, number];

/** A crystal of length 1 that grows along y from its root at 0: its faces, and flat triangles between them. */
export interface CrystalForm {
  /** The first is the root, which stays in the rock. */
  readonly planes: readonly Plane[];
  readonly positions: Float32Array;
  readonly normals: Float32Array;
}

/** Most faces that a form may have; shaders keep room for as many. */
export const MOST_FACES = 14;
const ROOT = 0.06;
const FAR = 4;

const dot = (a: readonly number[], b: readonly number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Point, b: Point): Point => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Point): Point => {
  const length = Math.hypot(...a) || 1;
  return [a[0] / length, a[1] / length, a[2] / length];
};

function facesOf(habit: CrystalHabit, index: number): Plane[] {
  const random = StoneRandom.fromSeed(index * 97 + habit.sides).fork('crystal-form');
  const { sides, taper, flat, uneven } = habit;
  const wide = 0.5 / random.range(...habit.slim);
  const rise = (habit.tip * Math.PI) / 180;
  const apex: Point = [random.signed(wide * uneven * 0.6), 1, random.signed(wide * uneven * 0.6 * flat)];
  const planes: Plane[] = [[0, -1, 0, ROOT]];
  const turnOf = (side: number): Point => {
    const turn = (side / sides) * Math.PI * 2;
    return [Math.cos(turn), 0, Math.sin(turn)];
  };
  for (let side = 0; side < sides; side += 1) {
    const [x, , z] = turnOf(side);
    const reach = Math.hypot(x, z * flat) * wide * (1 + random.signed(uneven));
    const slant = Math.hypot(1, taper);
    planes.push([x / slant, taper / slant, z / slant, reach / slant]);
  }
  if (habit.tip > 80) {
    // A level end, with narrow faces round it.
    planes.push([0, 1, 0, 1]);
  }
  if (habit.tip < 90) {
    const slope = habit.tip > 80 ? Math.PI / 4 : rise;
    for (let side = 0; side < sides; side += 1) {
      const [x, , z] = turnOf(side);
      // Every other tip face is the smaller one.
      const back = wide * (side % 2 === 0 ? random.range(0, 0.12) : random.range(0.1, 0.42)) * (uneven > 0.25 ? 1 : 0.5);
      const normal: Point = [x * Math.cos(slope), Math.sin(slope), z * Math.cos(slope)];
      const level = habit.tip > 80 ? wide * Math.cos(slope) * random.range(0.78, 0.95) + Math.sin(slope) : dot(normal, apex) + back * Math.cos(slope);
      planes.push([...normal, level]);
    }
  }
  return planes;
}

/** The corners of one face, in order: a great square cut by every other face. */
function cornersOf(planes: readonly Plane[], face: number): Point[] {
  const own = planes[face];
  const normal: Point = [own[0], own[1], own[2]];
  const across = unit(cross(normal, Math.abs(normal[1]) > 0.8 ? [1, 0, 0] : [0, 1, 0]));
  const up = cross(normal, across);
  let ring: Point[] = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([u, v]) => [0, 1, 2].map((axis) => normal[axis] * own[3] + (across[axis] * u + up[axis] * v) * FAR) as unknown as Point);
  planes.forEach((plane, other) => {
    if (other === face) {
      return;
    }
    const outside = ring.map((point) => dot(plane, point) - plane[3]);
    ring = ring.flatMap((point, at) => {
      const next = (at + 1) % ring.length;
      const kept = outside[at] <= 0 ? [point] : [];
      if (outside[at] > 0 !== outside[next] > 0) {
        const share = outside[at] / (outside[at] - outside[next]);
        kept.push([0, 1, 2].map((axis) => point[axis] + (ring[next][axis] - point[axis]) * share) as unknown as Point);
      }
      return kept;
    });
  });
  return ring;
}

export function crystalForm(habit: CrystalHabit, index: number): CrystalForm {
  const planes = facesOf(habit, index);
  const positions: number[] = [];
  const normals: number[] = [];
  planes.forEach((plane, face) => {
    // The root is never seen.
    if (face === 0) {
      return;
    }
    const ring = cornersOf(planes, face);
    for (let corner = 2; corner < ring.length; corner += 1) {
      for (const point of [ring[0], ring[corner - 1], ring[corner]]) {
        positions.push(...point);
        normals.push(plane[0], plane[1], plane[2]);
      }
    }
  });
  return { planes, positions: Float32Array.from(positions), normals: Float32Array.from(normals) };
}

export function crystalForms(habit: CrystalHabit): CrystalForm[] {
  return Array.from({ length: habit.forms }, (_, index) => crystalForm(habit, index));
}
