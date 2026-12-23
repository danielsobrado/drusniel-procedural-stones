import type { FracturedRockSpec, SheetJoints } from '../../../config/fracturedRockConfig';
import { smoothstep } from '../StoneVertexShading';
import { valueNoise3 } from './RidgedNoise';

/**
 * Granite unloaded by erosion: a rounded mass split by long joints that run
 * nearly level and sag with its outline, crossed by a few upright fractures.
 */

const SWELL = { frequency: 1.15, seedOffset: 5 } as const;
const JOINT_WARP = { frequency: 0.9, seedOffset: 17 } as const;
const JOINT_BREAK = { frequency: 1.7, seedOffset: 29, range: [0.36, 0.6] } as const;
const SHEET_SHIFT = { frequency: 0.8, seedOffset: 43 } as const;
const SPACING_WARP = 0.46;
const UPRIGHT_WANDER = { frequency: 1.6, amount: 0.16, seedOffset: 61 } as const;
const PITTING = [
  { frequency: 4.7, share: 0.6 },
  { frequency: 11, share: 0.4 }
] as const;
/** Level joints fade where the surface itself turns level. */
const CROWN = [0.99, 0.8] as const;
const MINIMUM_RADIUS = 0.35;

type Point = readonly [number, number, number];

function noise(point: Point, frequency: number, seed: number): number {
  return valueNoise3(point[0] * frequency, point[1] * frequency, point[2] * frequency, seed) - 0.5;
}

/** Inward cut and outward bulge of the sheet at a point. */
function sheetRelief(point: Point, joints: SheetJoints, seed: number): number {
  const [x, y, z] = point;
  const level =
    y +
    joints.sag * (x * x + z * z) +
    x * joints.tilt[0] +
    z * joints.tilt[1] +
    noise(point, JOINT_WARP.frequency, seed + JOINT_WARP.seedOffset) * joints.wander;
  const even = level / joints.thickness;
  const phase = even + (valueNoise3(even * 0.7, x * 0.6, z * 0.6, seed) - 0.5) * 2 * SPACING_WARP;
  const sheet = Math.floor(phase);
  const within = phase - sheet;
  const nearest = within < 0.5 ? sheet : sheet + 1;
  const gap = Math.min(within, 1 - within);

  const broken = smoothstep(
    valueNoise3(
      x * JOINT_BREAK.frequency + nearest * 7.1,
      nearest * 3.7,
      z * JOINT_BREAK.frequency,
      seed + JOINT_BREAK.seedOffset
    ),
    ...JOINT_BREAK.range
  );
  const cut = Math.exp(-((gap / joints.width) ** 2)) * joints.depth * (0.06 + 0.94 * broken);
  const shift = valueNoise3(
    x * SHEET_SHIFT.frequency + sheet * 5.3,
    sheet * 9.1,
    z * SHEET_SHIFT.frequency,
    seed + SHEET_SHIFT.seedOffset
  );
  const round = 1 - (2 * within - 1) ** 4;
  return (shift - 0.5) * joints.shift + round * joints.bulge - cut;
}

/** Displace a unit direction onto the sheeted surface. */
export function sculptSheeted(
  direction: Point,
  spec: FracturedRockSpec,
  joints: SheetJoints,
  cleaved: number
): Point {
  const { seed, size, shatter } = spec;
  const [dx, dy, dz] = direction;
  const box =
    (Math.abs(dx) ** joints.squareness +
      Math.abs(dy) ** joints.squareness +
      Math.abs(dz) ** joints.squareness) **
    (-1 / joints.squareness);
  let radius = cleaved * box;
  radius += noise(direction, SWELL.frequency, seed + SWELL.seedOffset) * shatter;

  const body: Point = [dx * radius * size[0], dy * radius * size[1], dz * radius * size[2]];
  const flank = smoothstep(-Math.abs(dy), -CROWN[0], -CROWN[1]);
  let relief = sheetRelief(body, joints, seed) * (0.12 + 0.88 * flank);
  for (const [x, y, z, offset, width, depth] of spec.cracks) {
    const distance =
      body[0] * x +
      body[1] * y +
      body[2] * z -
      offset +
      noise(body, UPRIGHT_WANDER.frequency, seed + UPRIGHT_WANDER.seedOffset) *
        UPRIGHT_WANDER.amount;
    relief -= Math.exp(-((distance / width) ** 2)) * depth;
  }
  for (const { frequency, share } of PITTING) {
    relief += noise(body, frequency, seed) * spec.chipDepth * share;
  }
  const reach = Math.max(MINIMUM_RADIUS, radius + relief);
  return [dx * reach * size[0], dy * reach * size[1], dz * reach * size[2]];
}
