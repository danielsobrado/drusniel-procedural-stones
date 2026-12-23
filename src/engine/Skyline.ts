import type { SkylineLayer } from '../config/looksConfig';
import { fieldNoise } from '../world/stones/formation/FieldNoise';
import { StoneRandom } from '../world/stones/StoneRandom';

const SEED = 3301;
/** Share of a height where the cliff gives way to its scree, and how far that runs out. */
const SCREE = { top: 0.34, reach: 0.9 } as const;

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

interface Butte {
  readonly centre: number;
  readonly half: number;
  readonly height: number;
  /** Drop of the top from one side to the other. */
  readonly tilt: number;
  /** Width of the walls as a share of the rock. */
  readonly lean: number;
}

/** Height of one rock at an offset from its centre in half widths. */
function outline({ height, tilt, lean }: Butte, across: number, rough: number, fine: number): number {
  const side = across + (rough - 0.5) * 0.7 + (fine - 0.5) * 0.24;
  const away = Math.abs(side);
  if (away < 1) {
    const wall = Math.min(1, (1 - away) / lean) ** 0.7;
    const top = 1 - tilt * (side + 1) * 0.5 - Math.max(0, rough - 0.45) * 0.5 - (fine - 0.5) * 0.12;
    return height * (SCREE.top + (top - SCREE.top) * wall);
  }
  const scree = Math.max(0, 1 - (away - 1) / SCREE.reach);
  return height * SCREE.top * scree * scree;
}

/** Rocks in families: a tall one and the lower ones broken from it. */
function buttes({ count, width, height, roughness }: SkylineLayer, salt: number): Butte[] {
  const random = StoneRandom.fromSeed(SEED + Math.round(salt * 10));
  const spread = (low: number, high: number): number => low + (high - low) * random.next();
  const found: Butte[] = [];
  for (let index = 0; index < count; index += 1) {
    const centre = (index + random.next() * 1.6) / count;
    // Few are broad, and the broad ones are flat rather than tall.
    const broad = random.next() ** 2.2;
    const half = (width[0] + (width[1] - width[0]) * broad) / 720;
    const tall = height * spread(0.4, 1) * (1 - broad * 0.35);
    found.push({ centre, half, height: tall, tilt: spread(0, 0.25), lean: spread(0.15, 0.6) * (1 - broad * 0.7) });
    for (let child = Math.floor(random.next() * 4); child > 0; child -= 1) {
      const share = spread(0.3, 0.8);
      found.push({
        centre: centre + half * spread(-1.7, 1.7),
        half: Math.max(half * share * 0.8, 6 / roughness / 360),
        height: tall * spread(0.35, 0.85),
        tilt: spread(-0.3, 0.3),
        lean: spread(0.15, 0.7)
      });
    }
  }
  return found;
}

function rockCrest(layer: SkylineLayer, salt: number, columns: number): Float32Array {
  const crest = new Float32Array(columns);
  const rough = crest.map((_, column) => around(column / columns, layer.roughness, salt, 3));
  const fine = crest.map((_, column) => around(column / columns, layer.roughness * 5, salt + 9, 3));
  for (const butte of buttes(layer, salt)) {
    const reach = Math.ceil(butte.half * (1.5 + SCREE.reach) * columns);
    const middle = Math.round(butte.centre * columns);
    for (let offset = -reach; offset <= reach; offset += 1) {
      const column = (((middle + offset) % columns) + columns) % columns;
      const value = outline(butte, offset / columns / butte.half, rough[column], fine[column]);
      crest[column] = Math.max(crest[column], value);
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

/** The outline of one layer of land in the shape its configuration asks for. */
export function skylineProfile(layer: SkylineLayer, index: number, columns: number): SkylineProfile {
  const salt = index * 17.3 + 1;
  const crest = layer.shape === 'peaks' ? peakCrest(layer, salt, columns) : rockCrest(layer, salt, columns);
  const shade = Float32Array.from(crest, (_, column) => {
    const turn = column / columns;
    const slope = crest[(column + 2) % columns] - crest[(column + columns - 2) % columns];
    const facing = Math.max(-1, Math.min(1, slope / (layer.height * 0.1)));
    return 1 + facing * 0.12 + (around(turn, layer.roughness * 0.8, salt + 40, 4) - 0.5) * 0.7;
  });
  return { crest, shade };
}
