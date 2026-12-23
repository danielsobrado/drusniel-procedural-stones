import type { FormationPart } from '../../../config/formationConfig';
import { fieldNoise } from './FieldNoise';
import type { PlanSide } from './PlanCells';

/** A convex prism with rounded edges, a rounded tilted crown, taper and lean. */
export interface Shaft {
  readonly x: number;
  readonly z: number;
  readonly foot: number;
  readonly top: number;
  readonly sides: readonly PlanSide[];
  readonly radius: number;
  /** Share of the plan size lost between the foot and the top. */
  readonly taper: number;
  readonly leanX: number;
  readonly leanZ: number;
  readonly tiltX: number;
  readonly tiltZ: number;
  /** Depth below the top at which the joint to the neighbours closes; 0 keeps it open. */
  readonly seal: number;
  readonly gap: number;
  /** Rounding of the vertical edges and of the crown, in metres. */
  readonly edgeRound: number;
  readonly crownRound: number;
}

/** A thin wedge taken out along a wandering plane, near one spot. */
export interface Joint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly reach: number;
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  readonly width: number;
  readonly depth: number;
}

export interface Relief {
  readonly seed: number;
  /** Depth of the grooves running down the sides, and grooves per metre. */
  readonly fluting: number;
  readonly fluteFrequency: number;
  /** Depth of rough, uneven wear. */
  readonly erosion: number;
  readonly topRelief: number;
}

/** One body of a formation: shafts melted together and carved as one. */
export interface FormationBody {
  readonly part: FormationPart;
  readonly shafts: readonly Shaft[];
  /** Radius of the fillet where two shafts meet. */
  readonly merge: number;
  readonly relief: Relief;
  readonly joints: readonly Joint[];
}

/** The parts of a body that matter around one spot. */
export interface Neighbourhood {
  readonly shafts: readonly Shaft[];
  readonly joints: readonly Joint[];
}

export interface Bounds {
  readonly min: readonly [number, number, number];
  readonly max: readonly [number, number, number];
}

const FAR = 1e3;
const SEAL_OVERLAP = 1.5;
/** Slimmer shafts take proportionally shallower relief. */
const FULL_RELIEF_RADIUS = 1.5;
/** How much of the taper gathers towards the top. */
const TAPER_CURVE = 0.35;
const FLUTE_STRETCH = 0.05;
const FINE_FLUTE = { frequency: 2.35, depth: 0.42 } as const;
/** Share of the noise range that a groove spans. */
const GROOVE_WIDTH = 0.56;
const WARP = { period: 2.6, reach: 0.32 } as const;
const EROSION_PERIODS = [1.25, 0.42] as const;
/** Wear runs down the rock, so it is longer than it is wide. */
const EROSION_STRETCH = 0.45;
const TOP_PERIOD = 1.3;
const JOINT_WANDER = 0.35;

/** Larger of two distances with a rounded corner of the given radius. */
function roundMax(a: number, b: number, radius: number): number {
  const overlap = radius - Math.abs(a - b);
  const larger = a > b ? a : b;
  return overlap <= 0 || radius <= 0 ? larger : larger + (overlap * overlap) / (4 * radius);
}

/** Smaller of two distances with a filleted corner of the given radius. */
function roundMin(a: number, b: number, radius: number): number {
  return -roundMax(-a, -b, radius);
}

/** Signed distance estimate to one shaft, with relief added to its sides and top. */
export function shaftDistance(
  shaft: Shaft,
  x: number,
  y: number,
  z: number,
  side: number,
  top: number
): number {
  const { foot, sides, edgeRound } = shaft;
  const rise = y > foot ? y - foot : 0;
  const level = Math.min(1, rise / (shaft.top - foot));
  const localX = x - shaft.x - shaft.leanX * rise;
  const localZ = z - shaft.z - shaft.leanZ * rise;
  const size = 1 - shaft.taper * level * (1 - TAPER_CURVE + TAPER_CURVE * level);
  const closing = shaft.seal > 0 ? Math.min(1, Math.max(0, (shaft.top - y) / shaft.seal)) : 0;
  const swell = side - shaft.gap * SEAL_OVERLAP * closing;
  let around = -FAR;
  for (const { nx, nz, reach } of sides) {
    around = roundMax(around, localX * nx + localZ * nz - reach * size, edgeRound);
  }
  const over = y - shaft.top - localX * shaft.tiltX - localZ * shaft.tiltZ;
  return roundMax(around + swell, over + top, shaft.crownRound);
}

/** Groove depth in 0..1: thin at the bottom, with soft pillows between grooves. */
function groove(noise: number): number {
  const distance = Math.abs(noise - 0.5) * 2;
  return distance >= GROOVE_WIDTH
    ? 0
    : (1 - distance / GROOVE_WIDTH) ** 2;
}

/** The distance field of one body. */
export class BodyField {
  public readonly bounds: Bounds;
  /** Most that relief can move the surface. */
  public readonly slack: number;

  public constructor(public readonly body: FormationBody) {
    const { relief, joints, merge } = body;
    this.slack =
      relief.fluting * (1 + FINE_FLUTE.depth) +
      relief.erosion +
      relief.topRelief +
      merge * 0.25 +
      joints.reduce((most, { depth }) => Math.max(most, depth), 0);
    this.bounds = shaftBounds(body.shafts, relief.erosion + 0.1);
  }

  /** Distance without relief, for coarse tests and open-space probes. */
  public shape(x: number, y: number, z: number, { shafts }: Neighbourhood = this.body): number {
    const { merge } = this.body;
    let distance = FAR;
    for (const shaft of shafts) {
      distance = roundMin(distance, shaftDistance(shaft, x, y, z, 0, 0), merge);
    }
    return distance;
  }

  /** Distance with grooves, wear and joints. */
  public surface(x: number, y: number, z: number, near: Neighbourhood = this.body): number {
    const { merge, relief } = this.body;
    const { shafts, joints } = near;
    const { seed, fluting, erosion, topRelief, fluteFrequency: frequency } = relief;
    let side = 0;
    let top = 0;
    if (erosion > 0) {
      const [broad, fine] = EROSION_PERIODS;
      side =
        ((fieldNoise(x / broad, (y / broad) * EROSION_STRETCH, z / broad, seed + 11) - 0.5) * 1.35 +
          (fieldNoise(x / fine, (y / fine) * EROSION_STRETCH, z / fine, seed + 12) - 0.5) * 0.65) *
        erosion;
    }
    if (fluting > 0) {
      const sway = (fieldNoise(x * 0.3, y / WARP.period, z * 0.3, seed + 3) - 0.5) * WARP.reach;
      const u = (x + sway) * frequency;
      const w = (z - sway) * frequency;
      const v = y * frequency * FLUTE_STRETCH;
      const { frequency: fine, depth } = FINE_FLUTE;
      side +=
        (groove(fieldNoise(u, v, w, seed)) +
          groove(fieldNoise(u * fine, v * fine + 7.7, w * fine, seed + 5)) * depth) *
        fluting;
    }
    if (topRelief > 0) {
      top = (fieldNoise(x / TOP_PERIOD, 0.5, z / TOP_PERIOD, seed + 21) - 0.5) * 2 * topRelief;
    }

    let distance = FAR;
    for (const shaft of shafts) {
      const rise = y > shaft.foot ? y - shaft.foot : 0;
      const away = Math.hypot(x - shaft.x - shaft.leanX * rise, z - shaft.z - shaft.leanZ * rise);
      if (away - shaft.radius + side < distance + merge) {
        const carved = side * Math.min(1, shaft.radius / FULL_RELIEF_RADIUS);
        distance = roundMin(distance, shaftDistance(shaft, x, y, z, carved, top), merge);
      }
    }
    for (const joint of joints) {
      const { nx, ny, nz, width, depth, reach } = joint;
      const [dx, dy, dz] = [x - joint.x, y - joint.y, z - joint.z];
      const away = dx * nx + dy * ny + dz * nz;
      const span = 1 - (dx * dx + dy * dy + dz * dz) / (reach * reach);
      if (Math.abs(away) > width + JOINT_WANDER || span <= 0) {
        continue;
      }
      const wander = (fieldNoise(x * 0.9, y * 0.9, z * 0.9, seed + 31) - 0.5) * 2 * JOINT_WANDER;
      const share = 1 - Math.abs(away + wander) / width;
      if (share > 0) {
        const broken = fieldNoise(x * 0.55, y * 0.55, z * 0.55, seed + 37);
        distance += depth * share * Math.min(1, span * 3) * Math.min(1, Math.max(0, broken * 3 - 0.8));
      }
    }
    return distance;
  }
}

function shaftBounds(shafts: readonly Shaft[], margin: number): Bounds {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const shaft of shafts) {
    const [low, high] = shaftBox(shaft, margin);
    for (let axis = 0; axis < 3; axis += 1) {
      min[axis] = Math.min(min[axis], low[axis]);
      max[axis] = Math.max(max[axis], high[axis]);
    }
  }
  return { min, max };
}

/** Axis-aligned box around a shaft. */
export function shaftBox(
  { x, z, foot, top, radius, leanX, leanZ, tiltX, tiltZ }: Shaft,
  margin: number
): readonly [[number, number, number], [number, number, number]] {
  const reach = radius + margin;
  const crown = top + (Math.abs(tiltX) + Math.abs(tiltZ)) * radius + margin;
  const farX = x + leanX * (top - foot);
  const farZ = z + leanZ * (top - foot);
  return [
    [Math.min(x, farX) - reach, foot, Math.min(z, farZ) - reach],
    [Math.max(x, farX) + reach, crown, Math.max(z, farZ) + reach]
  ];
}
