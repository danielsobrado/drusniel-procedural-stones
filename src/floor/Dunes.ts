import { valueNoise3 } from '../world/stones/fractured/RidgedNoise';
import type { GroundField } from './GroundField';

/** Long wind-blown dunes: a gentle windward side, a crisp crest and a steep slip face. */
export interface DuneSettings {
  /** Height of the tallest crests in metres. */
  readonly height: number;
  /** Metres from crest to crest. */
  readonly length: number;
  /** Direction the wind comes from, in radians. */
  readonly bearing: number;
  /** 0 keeps the crests sharp, 1 rolls them over. */
  readonly softness?: number;
}

/** Sand blown against the foot of the rocks. */
export interface DriftSettings {
  readonly height: number;
  /** How far the windward ramp runs out, in metres. */
  readonly reach: number;
  readonly bearing: number;
}

const CREST = 0.76;
/** Bends of the crest lines: size in dune lengths, period in dune lengths, phase. */
const BENDS = [
  [0.34, 5.3, 1.3],
  [0.13, 2.1, 4.1],
  [0.04, 0.83, 0.6]
] as const;
const SWELL = { least: 0.35, period: 3.7, step: 2.4 } as const;
/** Clear ground round the stage and where the dunes reach full height, in scene radii. */
export const DUNE_STAGE = { start: 1.1, end: 3.4 } as const;

const TURN = Math.PI * 2;

/** Direction the wind blows towards, as x and z. */
export function windFrom(bearing: number): readonly [number, number] {
  return [-Math.sin(bearing), -Math.cos(bearing)];
}

function smooth(from: number, to: number, value: number): number {
  const share = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return share * share * (3 - 2 * share);
}

/** Height of the dunes at a point, for a stage of the given radius. DUNE_SHADER is the same in GLSL. */
export function duneHeight(x: number, z: number, dunes: DuneSettings, stage: number): number {
  if (dunes.height === 0) {
    return 0;
  }
  const [windX, windZ] = windFrom(dunes.bearing);
  const along = (x * windX + z * windZ) / dunes.length;
  const across = (x * windZ - z * windX) / dunes.length;
  const bent = BENDS.reduce(
    (sum, [size, period, phase]) => sum + size * Math.sin((across / period) * TURN + phase),
    along
  );
  const row = Math.floor(bent);
  const share = bent - row;
  const swell = 0.5 + 0.5 * Math.sin((across / SWELL.period) * TURN + row * SWELL.step);
  const up = share / CREST;
  const down = (1 - share) / (1 - CREST);
  const sharp = share < CREST ? up * up * (1.5 - 0.5 * up) : down * (0.6 + 0.4 * down);
  const swept = share < CREST ? up : down;
  const shape = sharp + (swept * swept * (3 - 2 * swept) - sharp) * (dunes.softness ?? 0);
  const open = smooth(stage * DUNE_STAGE.start, stage * DUNE_STAGE.end, Math.hypot(x, z));
  return dunes.height * shape * (SWELL.least + (1 - SWELL.least) * swell) * open;
}

const float = (value: number): string => value.toFixed(5);

/** duneHeight for shaders, which light the crests more finely than the mesh can. */
export const DUNE_SHADER = `
/** Height, length and wind direction. */
uniform vec4 uFloorDunes;
uniform float uFloorStage;
uniform float uFloorDuneSoftness;

float duneHeight(vec2 point) {
  float along = dot(point, uFloorDunes.zw) / uFloorDunes.y;
  float across = (point.x * uFloorDunes.w - point.y * uFloorDunes.z) / uFloorDunes.y;
  float bent = along${BENDS.map(
    ([size, period, phase]) => ` + ${float(size)} * sin(across * ${float(TURN / period)} + ${float(phase)})`
  ).join('')};
  float row = floor(bent);
  float share = bent - row;
  float swell = 0.5 + 0.5 * sin(across * ${float(TURN / SWELL.period)} + row * ${float(SWELL.step)});
  float up = share / ${float(CREST)};
  float down = (1.0 - share) / ${float(1 - CREST)};
  float shape = share < ${float(CREST)} ? up * up * (1.5 - 0.5 * up) : down * (0.6 + 0.4 * down);
  float swept = share < ${float(CREST)} ? up : down;
  shape = mix(shape, swept * swept * (3.0 - 2.0 * swept), uFloorDuneSoftness);
  float open = smoothstep(uFloorStage * ${float(DUNE_STAGE.start)}, uFloorStage * ${float(DUNE_STAGE.end)}, length(point));
  return uFloorDunes.x * shape * mix(${float(SWELL.least)}, 1.0, swell) * open;
}
`;

/** Share of a drift behind the rock, and its length against the windward ramp. */
const LEE = { height: 0.6, reach: 2.2 } as const;
const SMOOTHING = 3;
/** Distance over which rock counts together, in ramp lengths; its weight; and what a pebble counts. */
const BULK = { reach: 0.3, gain: 1.7, least: 0.12 } as const;
/** Wind banks more against some stretches of rock than others. */
const UNEVEN = { least: 0.45, period: 0.55, seed: 2203 } as const;
/** Share that slips sideways with every cell, which wears thin streaks away. */
const SPREAD = 0.3;

/**
 * Carry a mark downwind from every rock cell, fading to nothing over a number
 * of cells. Sampling between cells spreads it sideways as it goes.
 */
function carry(
  rock: Float32Array,
  resolution: number,
  [stepX, stepZ]: readonly [number, number],
  cells: number
): Float32Array {
  const values = Float32Array.from(rock);
  const longest = Math.max(Math.abs(stepX), Math.abs(stepZ));
  const [dx, dz] = [stepX / longest, stepZ / longest];
  const fade = 1 / (longest * Math.max(cells, 1));
  const alongX = Math.abs(dx) === 1;
  const forwards = (alongX ? dx : dz) > 0;
  const slant = alongX ? dz : dx;
  const read = (main: number, side: number): number =>
    side < 0 || side >= resolution
      ? 0
      : values[alongX ? side * resolution + main : main * resolution + side];
  for (let line = 1; line < resolution; line += 1) {
    const main = forwards ? line : resolution - 1 - line;
    const from = forwards ? main - 1 : main + 1;
    for (let side = 0; side < resolution; side += 1) {
      const source = side - slant;
      const low = Math.floor(source);
      const share = source - low;
      const straight = read(from, low) * (1 - share) + read(from, low + 1) * share;
      const beside = (read(from, low - 1) + read(from, low + 2)) / 2;
      const carried = straight + (beside - straight) * SPREAD - fade;
      const index = alongX ? side * resolution + main : main * resolution + side;
      values[index] = Math.max(values[index], carried);
    }
  }
  return values;
}

function blur(values: Float32Array, resolution: number): Float32Array {
  const result = new Float32Array(values.length);
  for (let z = 0; z < resolution; z += 1) {
    for (let x = 0; x < resolution; x += 1) {
      let sum = 0;
      let count = 0;
      for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const [column, row] = [x + dx, z + dz];
        if (column >= 0 && row >= 0 && column < resolution && row < resolution) {
          sum += values[row * resolution + column];
          count += 1;
        }
      }
      result[z * resolution + x] = sum / count;
    }
  }
  return result;
}

/** Rock cells, marked by how much rock stands round them: a boulder gathers less sand than a wall. */
function bulkOf(rock: Uint8Array, resolution: number, reach: number): Float32Array {
  const averaged = (source: Float32Array, step: number, line: number): Float32Array => {
    const result = new Float32Array(source.length);
    for (let row = 0; row < resolution; row += 1) {
      let sum = 0;
      for (let at = -reach; at < resolution; at += 1) {
        const [enter, leave] = [at + reach, at - reach - 1];
        sum += enter < resolution ? source[row * line + enter * step] : 0;
        sum -= leave >= 0 ? source[row * line + leave * step] : 0;
        if (at >= 0) {
          result[row * line + at * step] = sum / (2 * reach + 1);
        }
      }
    }
    return result;
  };
  const near = averaged(averaged(Float32Array.from(rock), 1, resolution), resolution, 1);
  return near.map((share, index) => (rock[index] === 0 ? 0 : Math.min(1, share * BULK.gain + BULK.least)));
}

/** Sand banked against rocks: a ramp up the windward side and a tail in their lee. */
export function driftHeights(
  rock: Uint8Array,
  { extent, resolution }: Pick<GroundField, 'extent' | 'resolution'>,
  { height, reach, bearing }: DriftSettings
): Float32Array {
  const wind = windFrom(bearing);
  const cells = (reach * resolution) / (2 * extent);
  const bulk = bulkOf(rock, resolution, Math.max(1, Math.round(cells * BULK.reach)));
  const windward = carry(bulk, resolution, [-wind[0], -wind[1]], cells);
  const lee = carry(bulk, resolution, wind, cells * LEE.reach);
  let banks: Float32Array = windward.map((value, index) =>
    Math.max(value ** 1.6, lee[index] ** 1.5 * LEE.height)
  );
  for (let pass = 0; pass < SMOOTHING; pass += 1) {
    banks = blur(banks, resolution);
  }
  const cell = (2 * extent) / resolution;
  return banks.map((value, index) => {
    const [x, z] = [(index % resolution) * cell, Math.floor(index / resolution) * cell];
    const uneven = valueNoise3(x / (reach * UNEVEN.period), 2.5, z / (reach * UNEVEN.period), UNEVEN.seed);
    return value * height * (UNEVEN.least + (1 - UNEVEN.least) * 1.4 * uneven);
  });
}
