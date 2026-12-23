import { sampleBlocks, type BlockSample } from './BlockRelief';
import { fieldNoise } from './FieldNoise';

/** How wind and weather eat a body: depths and lengths in metres. */
export interface WindRelief {
  readonly seed: number;
  /** Depth to which soft beds are eaten back, and the mean thickness of a bed. */
  readonly bedding: number;
  readonly bedThickness: number;
  /** 0 parts beds by steps, 1 wears them into bulges with grooves between. */
  readonly round?: number;
  /** Rise of the beds per metre along x and z. */
  readonly dipX: number;
  readonly dipZ: number;
  /** Depth of clustered rounded hollows, and their width. */
  readonly pockets: number;
  readonly pocketSize: number;
}

/** An opening worn right through a body: an oval tunnel, seen along its axis. */
export interface WindHole {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Level direction of the tunnel. */
  readonly alongX: number;
  readonly alongZ: number;
  readonly halfWidth: number;
  readonly halfHeight: number;
  /** Share by which the opening widens per half width of depth. */
  readonly flare?: number;
}

const UNIT = 1 / 4294967296;
/** Share of a bed over which its colour turns into that of the next. */
const TINT_BLEND = 0.25;
/** How unevenly bed boundaries are spaced: 0 is regular, 1 lets two of them meet. */
const UNEVEN = 0.82;
const BED_WANDER = { period: 6.5, reach: 0.55, finePeriod: 1.5, fineReach: 0.13 } as const;
/** Share of beds that resist, and how deep the weakest one goes. */
const HARD_BEDS = 0.42;
const SOFT_LEAST = 0.4;
/** A step between two beds is a slope this high, which a mesh can follow. */
const BED_RAMP = 0.17;
/** How far the middle of a bed bulges past its edges, as a share of the depth. */
const BED_BULGE = 0.3;
/** The same for fully rounded beds, and how sharply their edges fall away. */
const ROUND_BULGE = 0.85;
/** Beds pinch out sideways over this distance. */
const PINCH = { period: 4.2, least: 0.3, range: [0.25, 0.6] } as const;
/** Rounded beds fade into whole rock over wide stretches. */
const ROUND_PINCH = { least: 0.04, range: [0.34, 0.78] } as const;
const LAMINAE = { share: 0.23, depth: 0.3, period: 3.4 } as const;
const POCKET_ZONE = { period: 5.5, from: 0.5, to: 0.64 } as const;
const POCKET_WALL = [0.06, 0.62] as const;
const POCKET_STRETCH = 1.45;
const HOLE_WANDER = { period: 2.2, reach: 0.5 } as const;

export function bedHash(bed: number, seed: number): number {
  let value = Math.imul(bed, 374761393) ^ Math.imul(seed, 668265263);
  value = Math.imul(value ^ (value >>> 13), 1274126177);
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
  return ((value ^ (value >>> 15)) >>> 0) * UNIT;
}

function ramp(value: number, from: number, to: number): number {
  const share = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return share * share * (3 - 2 * share);
}

/** Height within the tilted, gently folded stack of beds that a point belongs to. */
export function bedLevel(x: number, y: number, z: number, { seed, dipX, dipZ }: WindRelief): number {
  const { period, reach, finePeriod, fineReach } = BED_WANDER;
  return (
    y -
    x * dipX -
    z * dipZ +
    (fieldNoise(x / period, y / (period * 2), z / period, seed + 71) - 0.5) * 2 * reach +
    (fieldNoise(x / finePeriod, 0.5, z / finePeriod, seed + 73) - 0.5) * 2 * fineReach
  );
}

/** Lower boundary of a bed, in mean bed thicknesses. */
export const edgeOf = (bed: number, seed: number): number => bed + (bedHash(bed, seed) - 0.5) * UNEVEN;

/** The bed at a level given in mean bed thicknesses. */
export function bedAt(level: number, seed: number): number {
  const near = Math.floor(level);
  if (level < edgeOf(near, seed)) {
    return near - 1;
  }
  return level >= edgeOf(near + 1, seed) ? near + 1 : near;
}

/** How weak a bed with a random share of 0..1 is: 0 for the beds that stand out, up to 1 for the softest. */
export function weaknessOf(share: number): number {
  return share < HARD_BEDS ? 0 : SOFT_LEAST + ((1 - SOFT_LEAST) * (share - HARD_BEDS)) / (1 - HARD_BEDS);
}

const weakness = (bed: number, seed: number): number => weaknessOf(bedHash(bed, seed + 19));

/** Depth in 0..1.3 to which a stack of beds is eaten at a level. */
function stackDepth(level: number, thickness: number, seed: number, round = 0): number {
  const at = level / thickness;
  const bed = bedAt(at, seed);
  const from = edgeOf(bed, seed);
  const to = edgeOf(bed + 1, seed);
  const own = weakness(bed, seed);
  const above = (to - at) * thickness;
  const below = (at - from) * thickness;
  const beside = above < below ? weakness(bed + 1, seed) : weakness(bed - 1, seed);
  const step = own + (beside - own) * 0.5 * (1 - Math.min(1, Math.min(above, below) / (BED_RAMP / 2)));
  const middle = (2 * (at - from)) / (to - from) - 1;
  const square = middle * middle;
  return step * (1 - round * 0.35) + (BED_BULGE + (ROUND_BULGE * square - BED_BULGE) * round) * square;
}

const pockets: BlockSample = { depth: 0, joint: 0, seam: 0 };

/** Most that the wind takes off a side. */
export function windReach({ bedding, round = 0, pockets: depth }: WindRelief): number {
  const bulge = BED_BULGE + (ROUND_BULGE - BED_BULGE) * round;
  return bedding * (1 + bulge * (1 + LAMINAE.depth) + LAMINAE.depth) + depth;
}

/** Depth to which soft beds are eaten back at a point. */
export function beddingDepth(x: number, y: number, z: number, wind: WindRelief): number {
  const { seed, bedding, bedThickness, round = 0 } = wind;
  let depth = 0;
  if (bedding > 0) {
    const level = bedLevel(x, y, z, wind);
    const { period, range } = PINCH;
    const mix = (from: number, to: number): number => from + (to - from) * round;
    const least = mix(PINCH.least, ROUND_PINCH.least);
    const spread = fieldNoise(x / period, y / 2.6, z / period, seed + 77);
    const pinch = least + (1 - least) * ramp(spread, mix(range[0], ROUND_PINCH.range[0]), mix(range[1], ROUND_PINCH.range[1]));
    depth += stackDepth(level, bedThickness, seed, round) * pinch;
    const thin = ramp(fieldNoise(x / LAMINAE.period, y / 1.9, z / LAMINAE.period, seed + 79), 0.4, 0.62);
    if (thin > 0) {
      depth += stackDepth(level, Math.max(bedThickness * LAMINAE.share, BED_RAMP * 1.6), seed + 5, round) * thin * LAMINAE.depth;
    }
    depth *= bedding;
  }
  return depth;
}

/** Depth that bedding and wind pockets take off the sides of a body at a point. */
export function windDepth(x: number, y: number, z: number, wind: WindRelief, bedded = true): number {
  const { seed, pocketSize } = wind;
  let depth = bedded ? beddingDepth(x, y, z, wind) : 0;
  if (wind.pockets > 0) {
    const { period, from, to } = POCKET_ZONE;
    const zone = ramp(fieldNoise(x / period, y / period, z / period, seed + 83), from, to);
    if (zone > 0) {
      sampleBlocks(x / (pocketSize * POCKET_STRETCH), y / pocketSize, z / (pocketSize * POCKET_STRETCH), seed + 89, pockets);
      depth += ramp(pockets.joint, ...POCKET_WALL) * zone * wind.pockets;
    }
  }
  return depth;
}

/** Colour of the bed at a point, from -1 for dark iron-rich beds to 1 for pale ones. */
export function bedShade(x: number, y: number, z: number, wind: WindRelief): number {
  const level = bedLevel(x, y, z, wind);
  const broad = bedHash(bedAt(level / wind.bedThickness, wind.seed), wind.seed + 31);
  const fine = bedHash(bedAt(level / (wind.bedThickness * LAMINAE.share), wind.seed + 5), wind.seed + 37);
  return broad * 1.2 + fine * 0.8 - 1;
}

/** Mineral of the bed at a point: iron at 0, pale lime at 1. */
export function bedMineral(x: number, y: number, z: number, wind: WindRelief): number {
  const level = bedLevel(x, y, z, wind) / wind.bedThickness;
  const bed = bedAt(level, wind.seed);
  const own = bedHash(bed, wind.seed + 41);
  // Colours run into each other where two beds meet.
  const above = edgeOf(bed + 1, wind.seed) - level;
  const next = bedHash(bed + 1, wind.seed + 41);
  return above >= TINT_BLEND ? own : next + (own - next) * (above / TINT_BLEND);
}

/** Distance outside an opening; negative within it. */
export function holeDistance(x: number, y: number, z: number, hole: WindHole, seed: number): number {
  const { period, reach } = HOLE_WANDER;
  const dx = x - hole.x;
  const dz = z - hole.z;
  const across = dx * hole.alongZ - dz * hole.alongX;
  const rise = y - hole.y;
  const deep = (dx * hole.alongX + dz * hole.alongZ) / hole.halfWidth;
  const wide = 1 + (hole.flare ?? 0) * deep * deep;
  const away = Math.hypot(across / hole.halfWidth, rise / hole.halfHeight) / wide;
  const uneven = (fieldNoise(x / period, y / period, z / period, seed + 97) - 0.5) * 2 * reach;
  return (away - 1) * Math.min(hole.halfWidth, hole.halfHeight) + uneven;
}
