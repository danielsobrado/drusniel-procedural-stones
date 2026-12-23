import type { FormationPart } from '../../../config/formationConfig';
import type { SolidField } from './DualContour';
import { sampleBlocks, type BlockSample } from './BlockRelief';
import { fieldNoise } from './FieldNoise';
import { foldFacets, FractureField, type FractureRelief } from './Fracture';
import type { PlanSide } from './PlanCells';
import { holeDistance, windDepth, windReach, type WindHole, type WindRelief } from './WindRelief';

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

/** How wind has narrowed a shaft between its foot and its head; depths in metres. */
export interface WindWaist {
  /** Depth eaten at the foot, and the height at which that ends. */
  readonly undercut: number;
  readonly undercutTo: number;
  /** Depth eaten below the head, and the height at which the head juts out. */
  readonly overhang: number;
  readonly headFrom: number;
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
  readonly waist?: WindWaist;
  /** Most that carving takes off the sides, so that slim necks hold; depths level off towards it. */
  readonly core?: number;
  /** Radius of the edge round the underside of a shaft that hangs over open air. */
  readonly footRound?: number;
  /** Extra width where the shaft runs into the rock it carries, in metres. */
  readonly bloom?: number;
  /** Height over which the crown is broken into splinters. */
  readonly crest?: number;
  /** Share of the bedding that shows on the sides. */
  readonly bedded?: number;
  /** Share of the calm that the shaft keeps. */
  readonly calm?: number;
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
  /** Depth of broad, smooth hollows, in metres. */
  readonly swell?: number;
  readonly swellPeriod?: number;
  readonly wind?: WindRelief;
  readonly fracture?: FractureRelief;
}

/** One body of a formation: shafts joined together and carved as one. */
export interface FormationBody {
  readonly part: FormationPart;
  readonly shafts: readonly Shaft[];
  /** Radius of the fillet where two shafts meet. */
  readonly merge: number;
  readonly relief: Relief;
  readonly holes?: readonly WindHole[];
  /** Size of a mesh cell at detail 1, where it differs from the part's own. */
  readonly cell?: number;
  /** Far scenery: it sets neither the size nor the light of the formation. */
  readonly distant?: boolean;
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
const SWELL_PERIOD = 2.9;
/** Heights over which a head narrows into its waist, and an undercut fades out. */
const HEAD_RAMP = 0.9;
/** Share of an undercut left at the very foot, where sand protects the rock. */
const FOOT_KEPT = 0.55;
/** Share of the waist that has worn back at the foot of a shaft. */
const WAIST_FOOT = 0.45;
const WORN_PERIOD = 3.4;
/** Depth of the steps across a top, as a share of the breaks in the sides. */
const PLATE_SHARE = 0.45;
const HOLE_ROUND = 0.9;
/** Distance from an opening within which beds still show. */
const HOLE_RELIEF = 1.6;
/** How fast a shaft narrows below the rock it carries, and how deep splinters reach into a cut crown. */
const BLOOM_FALL = 0.32;
const CUT_SPLINTER = 0.6;
/** Most that is broken off a crest, in crest heights. */
const CREST_MOST = 1.5;
const BLOCK_TURN = [0.86, 0.51] as const;

/** Larger of two distances with a rounded corner of the given radius. */
function roundMax(a: number, b: number, radius: number): number {
  const overlap = radius - Math.abs(a - b);
  const larger = a > b ? a : b;
  return overlap <= 0 || radius <= 0 ? larger : larger + (overlap * overlap) / (4 * radius);
}

/** Depth taken off a shaft's sides at a height. */
function waistDepth({ undercut, undercutTo, overhang, headFrom }: WindWaist, y: number): number {
  let depth = 0;
  if (undercut > 0 && y < undercutTo) {
    const share = Math.max(0, y) / undercutTo;
    depth += undercut * (1 - share * share) * (FOOT_KEPT + (1 - FOOT_KEPT) * Math.min(1, share * 4));
  }
  if (overhang > 0 && y < headFrom) {
    const below = Math.min(1, (headFrom - y) / HEAD_RAMP);
    const down = Math.max(0, y) / Math.max(headFrom, HEAD_RAMP);
    depth += overhang * below * (2 - below) * (WAIST_FOOT + (1 - WAIST_FOOT) * down);
  }
  return depth;
}

/** Depth of carving that levels off towards the most a slim shaft can lose. */
function levelled(inset: number, most: number): number {
  return inset > 0 && most !== Infinity ? (inset * most) / (inset + most) : inset;
}


/** Turned faces stand out by no more than this, and splinters by this share of their crest. */
const PROUD = 0.45;
const CREST_PROUD = 0.5;

/** Signed distance estimate to one shaft, with relief added to its sides and top. */
export function shaftDistance(
  shaft: Shaft,
  x: number,
  y: number,
  z: number,
  side: number,
  top: number,
  worn = 1,
  broken?: FractureField,
  share = 1,
  limit = FAR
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
  if (shaft.bloom !== undefined) {
    const below = Math.max(0, -over);
    inset -= shaft.bloom / (1 + below * below * BLOOM_FALL);
  }
  if (shaft.waist !== undefined) {
    inset += waistDepth(shaft.waist, y) * worn;
  }
  const most = shaft.core === undefined ? Infinity : shaft.core * size;
  if (broken === undefined) {
    inset = levelled(inset, most);
  }
  let distance = -FAR;
  for (const { nx, nz, reach } of sides) {
    distance = roundMax(distance, localX * nx + localZ * nz - reach * size, edgeRound);
  }
  const above = over + top - localX * shaft.tiltX - localZ * shaft.tiltZ;
  if (broken !== undefined) {
    const { bedded = 1, crest = 0 } = shaft;
    const least = Math.max(distance + levelled(inset, most) - PROUD, above - crest * CREST_PROUD, foot - y - crest * CREST_PROUD);
    if (least > limit) {
      return least;
    }
    const loose = broken.brokenness(shaft.calm ?? 1, -above, y - foot);
    const carved = share * size;
    const hangs = foot > 0;
    // Undersides follow the tilt of the top and break along the same blocks.
    const under = foot - y + localX * shaft.tiltX + localZ * shaft.tiltZ;
    let cut = -FAR;
    for (const { nx, ny, nz, reach } of shaft.cuts) {
      cut = Math.max(cut, localX * nx + over * ny + localZ * nz - reach);
    }
    const edge = shaft.footRound ?? 0;
    const { crownRound } = shaft;
    if (loose < 1) {
      inset += broken.wornBeds() * bedded * carved * (1 - loose);
    }
    if (loose === 0) {
      const face = roundMax(roundMax(distance + levelled(inset, most), above, crownRound), cut, crownRound);
      return hangs ? roundMax(face, under, edge) : Math.max(face, foot - y);
    }
    broken.settle();
    return foldFacets(broken, (facet) => {
      const splinter = crest * facet.crest * loose;
      const wall = distance + levelled(inset + (facet.joint + facet.bed * bedded) * carved * loose, most);
      const face = roundMax(roundMax(wall, above + splinter, crownRound), cut + splinter * CUT_SPLINTER, crownRound);
      return hangs ? roundMax(face, under + splinter, edge) : Math.max(face, foot - y);
    });
  }
  distance = roundMax(distance + inset, above, shaft.crownRound);
  for (const { nx, ny, nz, reach } of shaft.cuts) {
    const cut = localX * nx + over * ny + localZ * nz - reach;
    distance = shaft.core === undefined ? Math.max(distance, cut) : roundMax(distance, cut + top, shaft.crownRound);
  }
  return roundMax(distance, foot - y, shaft.footRound ?? 0);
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
  public readonly proud: number | undefined;
  private readonly blocks: BlockSample = { depth: 0, joint: 0, seam: 0 };
  private readonly broken: FractureField | undefined;

  public constructor(public readonly body: FormationBody) {
    const { fluting, breaks, crackDepth, topRelief, warp } = body.relief;
    const { swell = 0, wind, fracture } = body.relief;
    const broken = fracture === undefined ? 0 : FractureField.reachOf(fracture, wind) + crestOf(body.shafts);
    this.slack = broken +
      fluting + breaks * (1.2 + CHIP.depth) + crackDepth + topRelief + warp * 1.4 + body.merge * 0.25 +
      swell + (wind === undefined ? 0 : windReach(wind));
    this.proud = fracture && this.slack - broken + PROUD + crestOf(body.shafts) * CREST_PROUD;
    this.broken = fracture && new FractureField(fracture, wind);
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
    let distance = this.join(x, y, z, 0, 0, shafts);
    for (const hole of this.body.holes ?? []) {
      distance = Math.max(distance, -holeDistance(x, y, z, hole, this.body.relief.seed));
    }
    return distance;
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
    const plates = relief.wind === undefined ? 0 : side * PLATE_SHARE;
    if (relief.swell) {
      const { swellPeriod = SWELL_PERIOD } = relief;
      side += fieldNoise(x / swellPeriod, y / swellPeriod, z / swellPeriod, seed + 31) * relief.swell;
    }
    if (relief.wind !== undefined) {
      side += windDepth(x, y, z, relief.wind, this.broken === undefined);
    }
    const top =
      topRelief > 0
        ? (fieldNoise(x / TOP_PERIOD, 0.5, z / TOP_PERIOD, seed + 21) - 0.5) * 2 * topRelief
        : 0;
    // Tops break along the same blocks as sides, into low plates.
    // One side of a rock faces the wind more than the other.
    const worn =
      relief.wind === undefined ? 1 : 0.3 + 1.4 * fieldNoise(x / WORN_PERIOD, 0.5, z / WORN_PERIOD, seed + 37);
    this.broken?.moveTo(x, y, z);
    let distance = this.join(x, y, z, side, top + plates, shafts, worn, this.broken);
    for (const hole of this.body.holes ?? []) {
      let open = -holeDistance(x, y, z, hole, seed);
      if (this.broken !== undefined && Math.abs(open) < HOLE_RELIEF && distance < HOLE_RELIEF) {
        // Beds run on round the inside of an opening.
        open += (this.broken.wornBeds() + side * 0.5) * (1 - Math.abs(open) / HOLE_RELIEF);
      }
      distance = roundMax(distance, open, HOLE_ROUND);
    }
    return distance;
  }

  private join(x: number, y: number, z: number, side: number, top: number, shafts: readonly Shaft[], worn = 1, broken?: FractureField): number {
    const { merge } = this.body;
    let distance = FAR;
    for (const shaft of shafts) {
      const rise = y > shaft.foot ? y - shaft.foot : 0;
      const away = Math.hypot(x - shaft.x - shaft.leanX * rise, z - shaft.z - shaft.leanZ * rise);
      if (away - shaft.radius < distance + merge) {
        const share = Math.min(1, shaft.radius / FULL_RELIEF_RADIUS);
        distance = -roundMax(-distance, -shaftDistance(shaft, x, y, z, side * share, top, worn, broken, share, distance + merge), merge);
      }
    }
    return distance;
  }
}

/** Most that splinters take off or add to a crown. */
function crestOf(shafts: readonly Shaft[]): number {
  return Math.max(...shafts.map(({ crest = 0 }) => crest)) * CREST_MOST;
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
