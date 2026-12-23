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
  /** A lower shoulder on one side: where it starts and how high it stands. */
  readonly step: number;
  readonly shoulder: number;
  readonly lean: number;
}

/** Height of one rock at an offset from its centre in half widths. */
function outline({ height, tilt, step, shoulder, lean }: Butte, across: number, rough: number): number {
  const side = across + (rough - 0.5) * 0.3;
  const away = Math.abs(side);
  if (away < 1) {
    const wall = Math.min(1, (1 - away) / (lean * (0.4 + rough)));
    const top = side * Math.sign(step) > Math.abs(step) ? shoulder : 1 - tilt * (side + 1) * 0.5;
    return height * (SCREE.top + (top * (0.94 + rough * 0.12) - SCREE.top) * wall);
  }
  const scree = Math.max(0, 1 - (away - 1) / SCREE.reach);
  return height * SCREE.top * scree * scree;
}

function buttes({ count, width, height }: SkylineLayer, salt: number): Butte[] {
  const random = StoneRandom.fromSeed(SEED + salt);
  const between = ([low, high]: readonly [number, number], share: number): number =>
    low + (high - low) * share;
  return Array.from({ length: count }, (_, index) => {
    const broad = random.next() ** 2;
    return {
      centre: (index + random.next() * 1.6) / count,
      half: between(width, broad) / 720,
      height: height * (0.35 + 0.65 * random.next() ** 1.4),
      tilt: random.next() * 0.22,
      step: (random.next() - 0.5) * 1.7,
      shoulder: 0.5 + random.next() * 0.45,
      lean: 0.1 + random.next() * 0.35
    };
  });
}

function rockCrest(layer: SkylineLayer, salt: number, columns: number): Float32Array {
  const crest = new Float32Array(columns);
  for (const butte of buttes(layer, salt)) {
    const reach = Math.ceil(butte.half * (1.2 + SCREE.reach) * columns);
    const middle = Math.round(butte.centre * columns);
    for (let offset = -reach; offset <= reach; offset += 1) {
      const column = (((middle + offset) % columns) + columns) % columns;
      const rough = around(column / columns, layer.roughness, salt, 4);
      const value = outline(butte, offset / columns / butte.half, rough);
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
