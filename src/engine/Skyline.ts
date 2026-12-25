import type { SkylineLayer } from '../config/looksConfig';
import { fieldNoise } from '../world/stones/formation/FieldNoise';
import { StoneRandom } from '../world/stones/StoneRandom';

const SEED = 3301;
/** Slope of loose rock, and the least and most of a height it buries. */
const SCREE = { slope: 0.62, least: 0.1, most: 0.3 } as const;
/** How far noise pushes a wall about, in degrees. */
const WEAR = { broad: 0.9, fine: 0.16 } as const;
/** Broken ground joining the foot of the rocks, as a share of the layer's height. */
const SHELF = { least: 0.03, most: 0.2, blocks: 90 } as const;

/** Share of pointed crowns among the rounded ones. */
const POINTED = 0.35;

/** Outline and shading of one layer of distant land, one value per column of a full turn. */
export interface SkylineProfile {
  /** Height in degrees. */
  readonly crest: Float32Array;
  /** Light on the rock faces, about 1. */
  readonly shade: Float32Array;
}

/** Noise round the horizon that meets itself at the seam. */
function around(turn: number, reach: number, salt: number, octaves: number): number {
  const angle = turn * Math.PI * 2;
  let sum = 0;
  let weight = 0.5;
  for (let octave = 0, scale = reach; octave < octaves; octave += 1, scale *= 2.1) {
    sum += fieldNoise(Math.cos(angle) * scale, salt + octave * 5.1, Math.sin(angle) * scale, SEED) * weight;
    weight *= 0.5;
  }
  return sum / (1 - 2 * weight);
}

/** A cliff in the side of a rock: where it stands, how far it drops and how wide it is, as shares. */
interface Cliff {
  readonly at: number;
  readonly drop: number;
  readonly run: number;
}

interface Butte {
  readonly centre: number;
  /** Half its width and its height, in degrees. */
  readonly half: number;
  readonly height: number;
  /** Drop of the top from one side to the other. */
  readonly tilt: number;
  readonly scree: number;
  /** Cliffs of the left and the right side, from the top out. */
  readonly sides: readonly [readonly Cliff[], readonly Cliff[]];
}

/** Noise in steps: one value per block round the horizon. */
function blocky(turn: number, blocks: number, salt: number): number {
  return fieldNoise(Math.floor(turn * blocks), salt, 0, SEED);
}

/** Height of one rock at an offset from its centre in degrees. */
function outline({ half, height, tilt, scree, sides }: Butte, offset: number, wear: number, broken: number): number {
  const across = offset + wear * Math.min(1, half * 0.5);
  const away = Math.abs(across) / half;
  const foot = height * scree;
  if (away >= 1) {
    return Math.max(0, foot - (away - 1) * half * SCREE.slope);
  }
  let level = 1 - tilt * (across / half + 1) * 0.5 - broken;
  for (const { at, drop, run } of sides[across < 0 ? 0 : 1]) {
    level -= drop * Math.min(1, Math.max(0, (away - at) / run));
  }
  return Math.max(foot, height * level * Math.min(1, (1 - away) / 0.05 + scree));
}

/** Ledges break the sides of a rock; a narrow one is nearly all side. */
function cliffs(random: StoneRandom, spire: boolean): Cliff[] {
  const count = 2 + Math.floor(random.next() * 3);
  const start = spire ? 0.12 : 0.45;
  return Array.from({ length: count }, (_, index) => ({
    at: start + ((index + random.next() * 0.8) / count) * (0.97 - start),
    drop: ((spire ? 0.75 : 0.6) / count) * (0.5 + random.next()),
    run: 0.03 + 0.07 * random.next()
  }));
}

/** Rocks in families: a tall one and the lower ones broken from it. */
function buttes({ count, width, height }: SkylineLayer, salt: number): Butte[] {
  const random = StoneRandom.fromSeed(SEED + Math.round(salt * 10));
  const spread = (low: number, high: number): number => low + (high - low) * random.next();
  const found: Butte[] = [];
  const add = (centre: number, half: number, tall: number): void => {
    const spire = half < tall * 0.45;
    found.push({
      centre, half, height: tall,
      tilt: spread(-0.2, 0.2),
      scree: spread(SCREE.least, SCREE.most),
      sides: [cliffs(random, spire), cliffs(random, spire)]
    });
  };
  for (let index = 0; index < count; index += 1) {
    const centre = ((index + random.next() * 1.6) / count) * 360;
    // Few are broad, and the broad ones are flat rather than tall.
    const broad = random.next() ** 2.2;
    const half = (width[0] + (width[1] - width[0]) * broad) / 2;
    const tall = height * spread(0.4, 1) * (1 - broad * 0.35);
    add(centre, half, tall);
    for (let child = 1 + Math.floor(random.next() * 4); child > 0; child -= 1) {
      const share = spread(0.3, 0.8);
      add(centre + half * spread(-2.1, 2.1), Math.max(half * share * 0.8, width[0] / 3), tall * spread(0.3, 0.85));
    }
  }
  return found;
}

function rockCrest(layer: SkylineLayer, salt: number, columns: number): Float32Array {
  const degrees = 360 / columns;
  const broad = new Float32Array(columns);
  const broken = new Float32Array(columns);
  const crest = Float32Array.from({ length: columns }, (_, column) => {
    const turn = column / columns;
    const rough = around(turn, layer.roughness, salt, 3);
    const fine = around(turn, layer.roughness * 5, salt + 9, 3);
    broad[column] = (rough - 0.5) * 2 * WEAR.broad + (fine - 0.5) * 2 * WEAR.fine;
    const chip = blocky(turn + (fine - 0.5) * 0.0012, layer.roughness * 9, salt + 3);
    broken[column] =
      Math.max(0, rough - 0.5) * 0.4 + (fine - 0.5) * 0.05 + Math.max(0, chip - 0.6) * 0.22;
    const shelf = blocky(turn + (rough - 0.5) * 0.02, SHELF.blocks, salt + 21) * 0.5 + rough * 0.5;
    return layer.height * (SHELF.least + (SHELF.most - SHELF.least) * shelf ** 2) * (0.93 + 0.14 * fine);
  });
  for (const butte of buttes(layer, salt)) {
    const reach = Math.ceil((butte.half + WEAR.broad + (butte.height * SCREE.most) / SCREE.slope) / degrees);
    const middle = Math.round(butte.centre / degrees);
    for (let offset = -reach; offset <= reach; offset += 1) {
      const column = (((middle + offset) % columns) + columns) % columns;
      crest[column] = Math.max(
        crest[column],
        outline(butte, offset * degrees, broad[column], broken[column])
      );
    }
  }
  return crest;
}

/** Crowns of trees over a thicket: rounded ones, and pointed ones among them. */
function treeCrest({ count, width, height, roughness, pointed: share = POINTED }: SkylineLayer, salt: number, columns: number): Float32Array {
  const random = StoneRandom.fromSeed(SEED + Math.round(salt * 10));
  const degrees = 360 / columns;
  const crest = Float32Array.from({ length: columns }, (_, column) => {
    const turn = column / columns;
    return height * (0.25 + 0.45 * around(turn, 7, salt + 5, 3) + 0.14 * around(turn, roughness, salt, 3));
  });
  for (let index = 0; index < count; index += 1) {
    const middle = Math.round(((index + random.next()) / count) * columns);
    const half = (width[0] + (width[1] - width[0]) * random.next()) / 2;
    const tall = height * (0.45 + 0.55 * random.next());
    const pointed = random.next() < share;
    const reach = Math.ceil((half * 1.3) / degrees);
    for (let offset = -reach; offset <= reach; offset += 1) {
      const column = (((middle + offset) % columns) + columns) % columns;
      const leaf = around(column / columns, roughness * 6, salt + index * 0.37, 3) - 0.5;
      const away = Math.abs(offset * degrees) / half + leaf * 0.5;
      if (away < 1) {
        const crown = pointed ? 1 - 0.75 * Math.max(0, away) : 0.35 + 0.65 * Math.sqrt(1 - Math.max(0, away) ** 2);
        crest[column] = Math.max(crest[column], tall * crown * (0.94 + leaf * 0.12));
      }
    }
  }
  return crest;
}

/** Sharp ridges folded out of noise. */
function peakCrest(layer: SkylineLayer, salt: number, columns: number): Float32Array {
  return Float32Array.from({ length: columns }, (_, column) => {
    const angle = (column / columns) * Math.PI * 2;
    let sum = 0;
    let weight = 0.5;
    let above = 1;
    for (let octave = 0, scale = layer.count / 6; octave < 7; octave += 1, scale *= 2.07) {
      const noise = fieldNoise(Math.cos(angle) * scale + 20, salt + octave * 3.7, Math.sin(angle) * scale, SEED);
      const ridge = 1 - Math.abs(noise * 2 - 1);
      sum += ridge * ridge * weight * above;
      above = Math.min(1, ridge * 1.3);
      weight *= 0.5;
    }
    return Math.max(0, sum * 1.5 - 0.35) * layer.height;
  });
}

const CRESTS = { rocks: rockCrest, peaks: peakCrest, massif: peakCrest, trees: treeCrest } as const;
/** Columns either side over which the lie of the land is judged, as a share of a turn. */
const SLOPE_REACH = 0.0025;

/** The outline of one layer of land in the shape its configuration asks for. */
export function skylineProfile(layer: SkylineLayer, index: number, columns: number): SkylineProfile {
  const salt = index * 17.3 + 1;
  const crest = CRESTS[layer.shape](layer, salt, columns);
  const reach = Math.max(1, Math.round(columns * SLOPE_REACH));
  const at = (column: number): number => crest[(column + columns) % columns];
  const shade = Float32Array.from(crest, (_, column) => {
    const slope = at(column + reach) - at(column - reach);
    const facing = Math.max(-1, Math.min(1, slope / (layer.height * 0.35)));
    return 1 + facing * 0.12 + (around(column / columns, 9, salt + 40, 2) - 0.5) * 0.3;
  });
  return { crest, shade };
}
