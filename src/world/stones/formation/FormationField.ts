import type { FormationPart } from '../../../config/formationConfig';
import type { SolidField } from './DualContour';
import { sampleBlocks, type BlockSample } from './BlockRelief';
import { fieldNoise } from './FieldNoise';
import type { PlanSide } from './PlanCells';

/** A length of a shaft between two cross-joints, shifted and set back from the rest. */
export interface Segment {
  readonly from: number;
  readonly inset: number;
  readonly shiftX: number;
  readonly shiftZ: number;
}

/** A break across the crown, relative to the middle of the top. */
export interface CrownCut {
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  readonly reach: number;
}

/** A convex prism broken into segments, with a cut crown, taper, flare and lean. */
export interface Shaft {
  readonly x: number;
  readonly z: number;
  readonly foot: number;
  readonly top: number;
  readonly sides: readonly PlanSide[];
  /** Farthest the shaft reaches from its axis, flare and shifts included. */
  readonly radius: number;
  /** Share of the plan size lost between the foot and the top. */
  readonly taper: number;
  /** Extra width at the root, in metres, and the height the root shows at. */
  readonly flare: number;
  readonly rootLevel: number;
  readonly leanX: number;
  readonly leanZ: number;
  readonly tiltX: number;
  readonly tiltZ: number;
  readonly edgeRound: number;
  readonly crownRound: number;
  /** Ordered from the foot up. */
  readonly segments: readonly Segment[];
  readonly cuts: readonly CrownCut[];
  /** Depth below the top at which the joint to the neighbours closes; 0 keeps it open. */
  readonly seal: number;
  readonly gap: number;
}

export interface Relief {
  readonly seed: number;
  /** Depth of the grooves running down the sides, and grooves per metre. */
  readonly fluting: number;
  readonly fluteFrequency: number;
  /** How deep broken blocks are set into the sides, and their size in metres. */
  readonly breaks: number;
  readonly blockWidth: number;
  readonly blockHeight: number;
  /** Depth of the open joints, and the share of joints that have opened. */
  readonly crackDepth: number;
  readonly crackShare: number;
  readonly topRelief: number;
  /** How far outlines wander from their straight sides, in metres. */
  readonly warp: number;
}

/** One body of a formation: shafts joined together and carved as one. */
export interface FormationBody {
  readonly part: FormationPart;
  readonly shafts: readonly Shaft[];
  /** Radius of the fillet where two shafts meet. */
  readonly merge: number;
  readonly relief: Relief;
}

export interface Bounds {
  readonly min: readonly [number, number, number];
  readonly max: readonly [number, number, number];
}

const FAR = 1e3;
/** Height over which one length of a shaft steps back to the next, in metres. */
const STEP_RISE = 0.22;
const WARP_PERIOD = { across: 1.7, along: 5 } as const;
const SEAL_OVERLAP = 1.5;
/** How much of the taper gathers towards the top. */
const TAPER_CURVE = 0.35;
const FLUTE_STRETCH = 0.05;
/** Share of the noise range that a groove spans. */
const GROOVE_WIDTH = 0.42;
const FLUTED_PATCH = 2.8;
/** Slimmer shafts take proportionally shallower relief. */
const FULL_RELIEF_RADIUS = 2.2;
/** Small chips break off only beside the joints of the large blocks. */
const CHIP = { scale: 2.1, depth: 0.3, reach: 0.32 } as const;
const CRACK_WIDTH = 0.17;
const TOP_PERIOD = 1.7;
const BLOCK_TURN = [0.86, 0.51] as const;

/** Larger of two distances with a rounded corner of the given radius. */
function roundMax(a: number, b: number, radius: number): number {
  const overlap = radius - Math.abs(a - b);
  const larger = a > b ? a : b;
  return overlap <= 0 || radius <= 0 ? larger : larger + (overlap * overlap) / (4 * radius);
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
  const { foot, sides, edgeRound, segments } = shaft;
  const rise = y > foot ? y - foot : 0;
  const level = Math.min(1, rise / (shaft.top - foot));
  let localX = x - shaft.x - shaft.leanX * rise;
  let localZ = z - shaft.z - shaft.leanZ * rise;
  const over = y - shaft.top;
  const size = 1 - shaft.taper * level * (1 - TAPER_CURVE + TAPER_CURVE * level);
  // Carving follows the taper, or it would leave thin fins near the tips.
  let inset = side * size;
  for (let index = segments.length - 1; index >= 0; index -= 1) {
    const segment = segments[index];
    if (y >= segment.from) {
      // The step at a cross-joint is a short slope; a true jump would tear the surface.
      const below = segments[index - 1];
      const share = Math.min(1, (y - segment.from) / STEP_RISE);
      const [inset0, shiftX0, shiftZ0] = below ? [below.inset, below.shiftX, below.shiftZ] : [0, 0, 0];
      inset += inset0 + (segment.inset - inset0) * share;
      localX -= shiftX0 + (segment.shiftX - shiftX0) * share;
      localZ -= shiftZ0 + (segment.shiftZ - shiftZ0) * share;
      break;
    }
  }
  if (shaft.seal > 0) {
    inset -= shaft.gap * SEAL_OVERLAP * Math.min(1, Math.max(0, -over / shaft.seal));
  }
  if (shaft.flare > 0) {
    const height = Math.max(0, y - shaft.rootLevel);
    inset -= shaft.flare / (1 + height * height * 1.3);
  }
  let distance = -FAR;
  for (const { nx, nz, reach } of sides) {
    distance = roundMax(distance, localX * nx + localZ * nz - reach * size, edgeRound);
  }
  distance = roundMax(
    distance + inset,
    over + top - localX * shaft.tiltX - localZ * shaft.tiltZ,
    shaft.crownRound
  );
  for (const { nx, ny, nz, reach } of shaft.cuts) {
    distance = Math.max(distance, localX * nx + over * ny + localZ * nz - reach);
  }
  return Math.max(distance, foot - y);
}

/** Groove depth in 0..1: thin at the bottom, with flat ribs between grooves. */
function groove(noise: number): number {
  const distance = Math.abs(noise - 0.5) * 2;
  return distance >= GROOVE_WIDTH ? 0 : 1 - distance / GROOVE_WIDTH;
}

/** The distance field of one body. */
export class BodyField implements SolidField<Shaft> {
  public readonly bounds: Bounds;
  /** Most that relief can move the surface. */
  public readonly slack: number;
  private readonly blocks: BlockSample = { depth: 0, joint: 0, seam: 0 };

  public constructor(public readonly body: FormationBody) {
    const { fluting, breaks, crackDepth, topRelief, warp } = body.relief;
    this.slack = fluting + breaks * (1.2 + CHIP.depth) + crackDepth + topRelief + warp * 1.4 + body.merge * 0.25;
    this.bounds = shaftBounds(body.shafts, breaks * 0.3 + warp * 1.4 + 0.1);
  }

  public get parts(): readonly Shaft[] {
    return this.body.shafts;
  }

  public boxOf(shaft: Shaft, margin: number): readonly [[number, number, number], [number, number, number]] {
    return shaftBox(shaft, margin + this.body.merge);
  }

  /** Distance without relief, for coarse tests. */
  public shape(x: number, y: number, z: number, shafts = this.body.shafts): number {
    return this.join(x, y, z, 0, 0, shafts);
  }

  /** Distance with grooves, broken blocks and open joints. */
  public surface(px: number, y: number, pz: number, shafts = this.body.shafts): number {
    const { relief } = this.body;
    let x = px;
    let z = pz;
    if (relief.warp > 0) {
      const { across, along } = WARP_PERIOD;
      x += (fieldNoise(px / across, y / along, pz / across, relief.seed + 51) - 0.5) * 2 * relief.warp;
      z += (fieldNoise(px / across, y / along, pz / across, relief.seed + 57) - 0.5) * 2 * relief.warp;
    }
    const { seed, fluting, fluteFrequency, breaks, crackDepth, topRelief } = relief;
    let side = 0;
    if (breaks > 0 || crackDepth > 0) {
      const { blocks } = this;
      const [cos, sin] = BLOCK_TURN;
      const u = (x * cos + z * sin) / relief.blockWidth;
      const v = y / relief.blockHeight;
      const w = (z * cos - x * sin) / relief.blockWidth;
      sampleBlocks(u, v, w, seed, blocks);
      side = blocks.depth * breaks;
      const { joint, seam } = blocks;
      if (seam < relief.crackShare && joint < CRACK_WIDTH) {
        side += crackDepth * (1 - joint / CRACK_WIDTH);
      }
      if (joint < CHIP.reach) {
        sampleBlocks(u * CHIP.scale, v * CHIP.scale, w * CHIP.scale, seed + 17, blocks);
        side += blocks.depth * breaks * CHIP.depth * (1 - joint / CHIP.reach);
      }
    }
    if (fluting > 0) {
      const patch = fieldNoise(x / FLUTED_PATCH, y / (FLUTED_PATCH * 2), z / FLUTED_PATCH, seed + 3);
      if (patch > 0.42) {
        const noise = fieldNoise(
          x * fluteFrequency,
          y * fluteFrequency * FLUTE_STRETCH,
          z * fluteFrequency,
          seed + 5
        );
        side += groove(noise) * fluting * Math.min(1, (patch - 0.42) * 6);
      }
    }
    const top =
      topRelief > 0
        ? (fieldNoise(x / TOP_PERIOD, 0.5, z / TOP_PERIOD, seed + 21) - 0.5) * 2 * topRelief
        : 0;
    return this.join(x, y, z, side, top, shafts);
  }

  private join(x: number, y: number, z: number, side: number, top: number, shafts: readonly Shaft[]): number {
    const { merge } = this.body;
    let distance = FAR;
    for (const shaft of shafts) {
      const rise = y > shaft.foot ? y - shaft.foot : 0;
      const away = Math.hypot(x - shaft.x - shaft.leanX * rise, z - shaft.z - shaft.leanZ * rise);
      if (away - shaft.radius < distance + merge) {
        const share = Math.min(1, shaft.radius / FULL_RELIEF_RADIUS);
        distance = -roundMax(-distance, -shaftDistance(shaft, x, y, z, side * share, top), merge);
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
    [Math.min(x, farX) - reach, foot - margin, Math.min(z, farZ) - reach],
    [Math.max(x, farX) + reach, crown, Math.max(z, farZ) + reach]
  ];
}
