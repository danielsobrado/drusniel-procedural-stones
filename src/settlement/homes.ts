import { SETTLEMENT_CONFIG, type HomeStyle } from '../config/settlementConfig';
import { StoneRandom } from '../world/stones/StoneRandom';
import type { HomeSite } from '../world/stones/trails/TrailPlan';
import { HomeBuilder, roundBox, type Distance, type HomeMesh, type Vector } from './HomeBuilder';
import { raise } from '../world/raise';

/** A pane that glows in the evening, in the scene's own space. */
export interface HomeLight {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Turn about the vertical axis of the way it faces. */
  readonly yaw: number;
  readonly wide: number;
  readonly high: number;
}

/** Depth of the door and the windows in the wall, and how far foundations reach down. */
const RECESS = 0.24;
/** How far the panes of windows lie behind the face of the wall. */
const PANE = -0.13;
const FOOTING = 0.5;
const SEED_LIMIT = 0x7fffffff;

/** Opening in a wall: its middle on the outer face, turn, and half sizes. */
export interface Opening {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly half: readonly [number, number];
  readonly door: boolean;
}

/** A home beside a trail: where it stands, its proportions and what others need to know of it. */
export interface HomePlan {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Turn about the vertical axis; the door looks along +z at 0. */
  readonly yaw: number;
  readonly size: number;
  readonly style: HomeStyle;
  readonly wide: number;
  readonly deep: number;
  readonly walls: number;
  /** Snow on the roof, 0 to 1, and how far it has broken up. */
  readonly snowed: number;
  readonly thaw: number;
  /** Weathering of the timber, 0 to 1. */
  readonly aged: number;
  readonly seed: number;
  readonly openings: readonly Opening[];
  /** Trail it belongs to, and the index of the point on it that the door looks to. */
  readonly trail: number;
  readonly point: number;
  readonly lights: readonly HomeLight[];
  /** Where someone at the door stands. */
  readonly door: Vector;
}

interface Frame {
  readonly build: HomeBuilder;
  readonly random: StoneRandom;
  readonly wide: number;
  readonly deep: number;
  readonly walls: number;
  readonly openings: readonly Opening[];
  readonly snowed: number;
  readonly thaw: number;
}

/** Into the wall's own axes: along it, up, and outwards. */
function facing({ x, y, z, yaw }: Opening, px: number, py: number, pz: number): Vector {
  const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)];
  return [(px - x) * cos - (pz - z) * sin, py - y, (px - x) * sin + (pz - z) * cos];
}

function outOf({ x, y, z, yaw }: Opening, along: number, up: number, out: number): Vector {
  const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)];
  return [x + along * cos + out * sin, y + up, z - along * sin + out * cos];
}

/** A door in front, a window beside it and one in a side wall. */
function openingsOf(random: StoneRandom, wide: number, deep: number, inset: number): Opening[] {
  const { door, window } = SETTLEMENT_CONFIG.homes;
  const side = random.chance(0.5) ? 1 : -1;
  const pane = [window.wide / 2, window.high / 2] as const;
  const sill = window.sill + window.high / 2;
  const front = deep / 2 - inset;
  return [
    { x: -side * wide * 0.17, y: door.high / 2, z: front, yaw: 0, half: [door.wide / 2, door.high / 2], door: true },
    { x: side * wide * 0.25, y: sill, z: front, yaw: 0, half: pane, door: false },
    { x: side * (wide / 2 - inset), y: sill, z: -deep * 0.04, yaw: (side * Math.PI) / 2, half: pane, door: false }
  ];
}

/** Holes for the openings, taken out of a wall. */
function pierced(solid: Distance, openings: readonly Opening[]): Distance {
  return (x, y, z) =>
    openings.reduce((distance, opening) => {
      const [along, up, out] = facing(opening, x, y, z);
      const hole = roundBox(along, up, out, [opening.half[0] + 0.02, opening.half[1] + 0.02, RECESS], 0.03);
      return Math.max(distance, -hole);
    }, solid(x, y, z));
}

/** Door leaf, panes, frames and lintels set into their openings. */
function furnishOpenings({ build, random, openings }: Frame, lintel: number): void {
  for (const opening of openings) {
    const [wide, high] = opening.half;
    const [cos, sin] = [Math.cos(opening.yaw), Math.sin(opening.yaw)];
    const along = (length: number): Vector => [cos * length, 0, -sin * length];
    const out = (length: number): Vector => [sin * length, 0, cos * length];
    const board = (at: Vector, x: number, y: number, z: number, material: 'plank' | 'grey' | 'dark' | 'log'): void =>
      build.board(at, [along(x), [0, y, 0], out(z)], material);
    const back = PANE - 0.03;
    if (opening.door) {
      const leaves = 4;
      for (let leaf = 0; leaf < leaves; leaf += 1) {
        const at = ((leaf + 0.5) / leaves - 0.5) * 2 * wide;
        board(outOf(opening, at, random.signed(0.015), back + random.signed(0.008)), wide / leaves - 0.008, high, 0.03, 'plank');
      }
      for (const level of [-0.55, 0.5]) {
        board(outOf(opening, 0, high * level, back + 0.05), wide * 0.92, 0.055, 0.022, 'grey');
      }
      build.vessel(outOf(opening, wide * 0.66, -0.03, back + 0.07), [[0, 0], [0.035, 0.02], [0.035, 0.05], [0, 0.07]], 'dark');
      // A worn step.
      board(outOf(opening, 0, -high + 0.02, 0.26), wide * 1.25, 0.09, 0.26, 'grey');
    } else {
      board(outOf(opening, 0, 0, back - 0.02), wide, high, 0.02, 'dark');
      board(outOf(opening, 0, 0, back + 0.03), 0.025, high, 0.022, 'grey');
      board(outOf(opening, 0, 0, back + 0.03), wide, 0.025, 0.022, 'grey');
      board(outOf(opening, 0, -high - 0.05, 0.03), wide * 1.3, 0.05, 0.13, 'grey');
      if (build.fine) {
        for (const side of [-1, 1]) {
          const swing = random.range(0.03, 0.1);
          board(outOf(opening, side * (wide * 1.52 + 0.03), 0, 0.05 + swing), wide * 0.46, high * 1.04, 0.022, 'plank');
        }
      }
    }
    for (const side of [-1, 1]) {
      board(outOf(opening, side * (wide + 0.02), 0, -0.05), 0.055, high + 0.02, 0.12, 'grey');
    }
    if (lintel > 0) {
      const [a, b] = [-1, 1].map((side) => outOf(opening, side * (wide + 0.3), high + lintel, -0.02));
      build.log(a, b, lintel * 1.15, 'grey', 0.95, 5);
    }
  }
}

/** Split logs stacked against a wall. */
function woodpile({ build, random }: Frame, x: number, z: number, count: number, turned: boolean): void {
  const radius = 0.085;
  const rows = build.fine ? 4 : 2;
  for (let row = 0; row < rows; row += 1) {
    for (let index = 0; index < count - (row % 2); index += 1) {
      const along = (index + (row % 2) / 2) * radius * 2.05;
      const y = radius + row * radius * 1.8;
      const reach = random.range(0.24, 0.31);
      const [from, to]: [Vector, Vector] = turned
        ? [[x - reach, y, z + along], [x + reach, y, z + along]]
        : [[x + along, y, z - reach], [x + along, y, z + reach]];
      build.log(from, to, radius * random.range(0.85, 1.1), 'log', 1, 6);
    }
  }
}

function jar({ build, random }: Frame, x: number, z: number, size: number): void {
  const waist = random.range(0.8, 1);
  build.vessel([x, -0.03, z], [
    [size * 0.24, 0], [size * 0.42 * waist, size * 0.3], [size * 0.44, size * 0.58], [size * 0.24, size * 0.88], [size * 0.27, size], [size * 0.2, size], [size * 0.17, size * 0.8], [0, size * 0.7]
  ], 'clay');
}

interface Slab {
  /** Shares of the length and of the fall of the roof. */
  readonly from: number;
  readonly to: number;
  readonly top: number;
  readonly foot: number;
  readonly depth: number;
  readonly gap: number;
  readonly phase: number;
}

/** One slab with ragged sides and a rounded top. */
function slabOfSnow(build: HomeBuilder, lie: Slope, { from, to, top, foot, depth, gap, phase }: Slab): void {
  const ragged = (along: number, often: number): number => Math.sin(along * often + phase) * 0.6 + Math.sin(along * often * 2.7 + phase * 2) * 0.4;
  const wide = to - from - gap * 2;
  build.sheet((u, v) => {
    const across = from + gap + wide * u + ragged(v * (foot - top), 11) * 0.02;
    const down = top + (foot - top) * v + ragged(across * 6, 5) * 0.03;
    const [x, y, z] = lie(Math.min(0.99, Math.max(0.01, across)), Math.max(0, down));
    const rim = Math.min(1, 0.35 + Math.min(u, 1 - u) * wide * 14, 0.3 + v * 7, 0.2 + (1 - v) * 7);
    const lumps = 1 + 0.2 * Math.sin(across * 13 + phase) * Math.sin(down * 6 + phase) + 0.1 * ragged(across + down, 19);
    return [x, y + 0.03 + depth * lumps * Math.sqrt(rim), z];
  }, Math.max(5, Math.round(wide * 30)), Math.max(5, Math.round((foot - top) * 13)), 0.05 + depth * 0.4, 'snow');
}

/** A slope of a roof: places for shares of its length and of its fall. */
type Slope = (u: number, v: number) => Vector;

/** One unbroken cover that lies thickest along the ridge. */
function lyingSnow({ build, random, snowed }: Frame, lie: Slope): void {
  const edge = random.range(0.72, 0.86);
  const wave = random.range(0, 6);
  build.sheet((u, v) => {
    const reach = v * (Math.min(1.04, edge + snowed * 0.3) + Math.sin(u * 7 + wave) * 0.07 + Math.sin(u * 17 + wave) * 0.03);
    const rim = Math.min(1, v === 0 ? 1 : (1 - v) * 6, u * 9 + 0.12, (1 - u) * 9 + 0.12);
    const [x, y, z] = lie(0.02 + u * 0.96, reach);
    const lumps = 1 + snowed * (0.16 * Math.sin(u * 6.3 + wave) + 0.1 * Math.sin(v * 7 + u * 13 + wave));
    return [x, y + 0.035 + (0.17 + snowed * 0.3) * lumps * Math.sqrt(Math.max(0, rim)) * (0.8 + 0.2 * Math.sin(u * 11 + v * 5)), z];
  }, snowed > 0 ? 24 : 14, snowed > 0 ? 12 : 7, 0.1 + snowed * 0.12, 'snow');
}

/** Icicles along the hem of a roof slope. */
function hangIcicles({ build, thaw }: Frame, random: Frame['random'], lie: Slope, side: number): void {
  const { icicles } = SETTLEMENT_CONFIG.homes.thaw;
  const count = Math.round(icicles.count * thaw * (build.fine ? 1 : 0.4));
  for (let icicle = 0; icicle < count; icicle += 1) {
    const u = random.range(0.03, 0.97);
    // They hang in clusters where the drip is.
    const drip = Math.max(0, Math.sin(u * 17 + side * 2) * 0.5 + Math.sin(u * 41) * 0.5);
    const length = icicles.length * (0.18 + drip * random.range(0.4, 1));
    const [x, y, z] = lie(u, 1);
    build.log([x, y + 0.02, z - side * 0.02], [x + random.signed(0.012), y - length, z - side * 0.02], icicles.radius * (0.6 + length / icicles.length), 'ice', 0.08, 5);
  }
}

/** Snow that has cracked into slabs and slid, with laths showing between them, icicles at the hem and heaps below. */
function thawedRoof(frame: Frame, lie: Slope, side: number, laths = 0): void {
  const { build, random: shared, wide, deep, snowed, thaw } = frame;
  const random = shared.fork(`thaw:${side}`);
  const { slabs, heaps } = SETTLEMENT_CONFIG.homes.thaw;
  for (let lath = 1; lath <= laths; lath += 1) {
    const v = lath / (laths + 1);
    const lifted = (u: number): Vector => {
      const [x, y, z] = lie(u, v);
      return [x, y + 0.045, z];
    };
    const middle = random.range(0.4, 0.6);
    build.log(lifted(0.02), lifted(middle), 0.032, 'grey', 1, 5);
    build.log(lifted(middle), lifted(0.98), 0.032, 'grey', 1, 5);
  }

  const cracks = [0.01, ...Array.from({ length: slabs - 1 }, (_, crack) => (crack + 1 + random.signed(0.36)) / slabs), 0.99];
  const depth = 0.1 + snowed * 0.3;
  for (let slab = 0; slab < slabs; slab += 1) {
    const [from, to] = [cracks[slab], cracks[slab + 1]];
    // The first slabs to go have left the roof; others hang over its edge.
    if (random.next() < (thaw - 0.45) * 0.45) {
      continue;
    }
    const slid = thaw * random.range(0.04, 0.42);
    const low = Math.min(1.09, 0.95 + slid * 0.4);
    // Some have broken once more across, and the lower part has gone on without the upper one.
    const broken = random.next() < thaw * 0.9;
    const middle = slid + (low - slid) * random.range(0.35, 0.65);
    const apart = random.range(0.05, 0.13) * thaw;
    const parts = broken ? [[slid, middle, 0], [middle + apart, Math.min(1.12, low + apart * 0.5), random.signed(0.018)]] : [[slid, low, 0]];
    for (const [top, foot, aside] of parts) {
      slabOfSnow(build, lie, { from: from + aside, to: to + aside, top, foot, depth: depth * random.range(0.75, 1.1), gap: 0.01 + thaw * random.range(0.006, 0.024), phase: random.range(0, 6) });
    }
  }

  hangIcicles(frame, random, lie, side);
  for (let heap = 0; heap < heaps; heap += 1) {
    const at = random.signed(wide * 0.36);
    const [reach, high] = [random.range(0.55, 1), random.range(0.22, 0.42) * thaw];
    const foot = side * (deep / 2 + random.range(0.55, 0.75));
    const phase = random.range(0, 6);
    build.sheet((u, v) => {
      const [a, b] = [u * 2 - 1, v * 2 - 1];
      const mound = Math.max(0, 1 - a * a) * Math.max(0, 1 - b * b);
      return [at + a * reach, -0.12 + high * raise(mound, 0.6) * (1 + 0.3 * Math.sin(a * 7 + phase) * Math.cos(b * 6 + phase)), foot + b * 0.5];
    }, 10, 8, 0.1, 'snow');
  }
}

/** Snow on one side of a pitched roof: whole until the thaw is strong enough to break it up. */
function snowOnRoof(frame: Frame, lie: Slope, side: number, laths = 0): void {
  const { random, thaw } = frame;
  if (thaw > SETTLEMENT_CONFIG.homes.thaw.breaks) {
    thawedRoof(frame, lie, side, laths);
    return;
  }
  lyingSnow(frame, lie);
  if (thaw > 0) {
    hangIcicles(frame, random.fork(`thaw:${side}`), lie, side);
  }
}

/** A stone hut under hides, with snow lying on them. */
function snowHut(frame: Frame): void {
  const { build, random, wide, deep, walls, openings } = frame;
  const { styles, masonry } = SETTLEMENT_CONFIG.homes;
  const { pitch, eaves, batter } = styles.snow;
  const [x1, z1] = [wide / 2, deep / 2];
  const rise = z1 * pitch;
  const chimney = random.chance(0.5) ? 1 : -1;
  const body: Distance = (x, y, z) => {
    const lean = Math.max(0, y) * batter;
    const box = roundBox(x, y - (walls - FOOTING) / 2, z, [x1 - lean, (walls + FOOTING) / 2, z1 - lean], masonry.snow.round);
    // Gable ends carry the ridge.
    const gable = Math.max(Math.abs(x) - x1 + lean + 0.02, (Math.abs(z) + (y - walls) / pitch - z1 + 0.12) * 0.7, walls - 0.3 - y, x1 - lean - 0.55 - Math.abs(x));
    const stack = roundBox(x - chimney * (x1 + 0.1), y - (walls + rise) / 2, z + z1 * 0.15, [0.42 - y * 0.035, (walls + rise) / 2 + 0.75, 0.46 - y * 0.035], 0.12);
    return Math.min(box, gable, stack);
  };
  build.masonry(pierced(body, openings), [-x1 - 0.8, -FOOTING, -z1 - 0.4], [x1 + 0.8, walls + rise + 1, z1 + 0.4], masonry.snow, 'stone');
  furnishOpenings(frame, 0.11);
  const over = x1 + eaves * 0.7;
  const drop = z1 + eaves;
  const slope = (side: number, lift: number) => (u: number, v: number): Vector => {
    const x = -over + u * over * 2;
    const down = v * drop;
    // Hides hang between the rafters and flutter at their hem.
    const sag = Math.sin(u * Math.PI * 5) ** 2 * 0.07 * Math.sin(v * Math.PI) + Math.sin(u * Math.PI) * 0.09 * (1 - v);
    const hem = v === 1 ? Math.sin(u * 23) * 0.05 : 0;
    return [x, walls + rise + 0.12 + lift - down * pitch - sag + hem * 0.6, side * (down + hem)];
  };
  for (const side of [1, -1]) {
    build.sheet(slope(side, 0), 14, 6, 0.05, 'hide');
    snowOnRoof(frame, slope(side, 0), side, SETTLEMENT_CONFIG.homes.thaw.laths);
  }
  // Rafters cross above the ridge at both ends.
  for (const end of [-1, 1]) {
    for (const side of [-1, 1]) {
      const x = end * (over - 0.12) + side * 0.05;
      build.log([x, walls - eaves * pitch - 0.02, side * drop], [x, walls + rise + 0.55, -side * 0.45], 0.065, 'log', 0.8, 6);
    }
  }
  build.log([-over - 0.2, walls + rise + 0.04, 0], [over + 0.2, walls + rise + 0.06, 0], 0.08);
  // Stones weigh the hem down.
  woodpile(frame, -chimney * (x1 + 0.4), -z1 * 0.7, 7, true);
  build.box([wide * 0.03, 0.2, z1 + 0.55], [0.28, 0.22, 0.24], 'grey');
}

/** A mud-brick house with a flat roof, a raised room and a cloth over its door. */
function mudHouse(frame: Frame): void {
  const { build, random, wide, deep, walls, openings } = frame;
  const { styles, masonry } = SETTLEMENT_CONFIG.homes;
  const { batter } = styles.desert;
  const { round } = masonry.desert;
  const [x1, z1] = [wide / 2, deep / 2];
  const high = random.chance(0.5) ? 1 : -1;
  const upper = walls * random.range(0.42, 0.6);
  const part = (mx: number, mz: number, hx: number, hz: number, top: number): Distance => (x, y, z) => {
    const lean = Math.max(0, y) * batter;
    const box = roundBox(x - mx, y - (top - FOOTING) / 2, z - mz, [hx - lean, (top + FOOTING) / 2, hz - lean], round);
    // A parapet runs round the sunken roof.
    const roof = roundBox(x - mx, y - top - 0.12, z - mz, [hx - lean - 0.27, 0.46, hz - lean - 0.27], 0.1);
    return Math.max(box, -roof);
  };
  const main = part(0, 0, x1, z1, walls + 0.22);
  const room = part(high * wide * 0.24, -deep * 0.12, wide * 0.26, deep * 0.37, walls + upper + 0.2);
  const annex = part(-high * (x1 + 0.45), -deep * 0.16, 0.75, deep * 0.3, walls * 0.64);
  const body: Distance = (x, y, z) => {
    const [a, b, c] = [main(x, y, z), room(x, y, z), annex(x, y, z)];
    return Math.min(a, b, c);
  };
  const above: Opening = {
    x: high * wide * 0.24, y: walls + upper * 0.62, z: deep * 0.25 - (walls + upper * 0.6) * batter, yaw: 0, half: [0.2, 0.24], door: false
  };
  build.masonry(pierced(body, [...openings, above]), [-x1 - 1.5, -FOOTING, -z1 - 0.4], [x1 + 1.5, walls + upper + 0.7, z1 + 0.4], masonry.desert, 'mud');
  furnishOpenings(frame, 0.08);
  build.board([above.x, above.y, above.z - 0.18], [[0.2, 0, 0], [0, 0.24, 0], [0, 0, 0.02]], 'dark');
  // Ends of the roof poles stick out in a row.
  const poles = build.fine ? 8 : 4;
  for (let pole = 0; pole < poles; pole += 1) {
    const x = ((pole + 0.5) / poles - 0.5) * wide * 0.86 + random.signed(0.05);
    const y = walls - 0.2 + random.signed(0.03);
    const face = z1 - y * batter;
    build.log([x, y, face - 0.25], [x + random.signed(0.03), y - 0.01, face + random.range(0.16, 0.36)], 0.062, 'log', 0.95, 6);
  }
  const [door] = openings;
  const [span, reach, top] = [1.05, 1.45, 2.32];
  const cloth = (u: number, v: number): Vector => {
    const hang = Math.sin(u * Math.PI) * 0.1 * v + Math.sin(v * Math.PI) * 0.13 * (0.6 + 0.4 * Math.sin(u * 9));
    const past = Math.max(0, v - 0.88) / 0.12;
    return [door.x + (u - 0.5) * span * 2.1, top + 0.13 - v * 0.42 - hang - past * 0.2, z1 - 0.14 + Math.min(v, 0.9) * reach * 1.1];
  };
  build.sheet(cloth, 10, 8, 0.02, 'cloth');
  for (const side of [-1, 1]) {
    build.log([door.x + side * span, -0.2, z1 + reach], [door.x + side * span * 0.98, top - 0.26, z1 + reach - 0.05], 0.045, 'log', 0.85, 6);
  }
  build.log([door.x - span * 1.1, top - 0.3, z1 + reach - 0.04], [door.x + span * 1.1, top - 0.28, z1 + reach - 0.04], 0.035, 'log', 0.9, 5);
  // A ladder leads up to the roof.
  const foot = -high * wide * 0.4;
  const leaning = (share: number, side: number): Vector => [foot + side * 0.2, -0.05 + share * (walls + 0.75), z1 + 0.75 - share * 0.86];
  if (Math.abs(foot - door.x) > 1.5) {
    for (const side of [-1, 1]) {
      build.log(leaning(0, side), leaning(1, side), 0.035, 'grey', 0.9, 5);
    }
    for (let rung = 1; rung < 9; rung += 1) {
      build.log(leaning(rung / 9.5, -1.15), leaning(rung / 9.5, 1.15), 0.022, 'grey', 1, 5);
    }
  }
  [[0.62, 0.55], [0.95, 0.4], [0.75, 0.32]].forEach(([away, size], index) =>
    jar(frame, door.x - Math.sign(door.x || 1) * -1 * (door.half[0] + away) + random.signed(0.05), z1 + 0.32 + (index % 2) * 0.28, size)
  );
}

/** A log house on a stone foot, under a steep roof of shingles. */
function logHouse(frame: Frame): void {
  const { build, random, wide, deep, walls, openings, snowed } = frame;
  const { styles, masonry } = SETTLEMENT_CONFIG.homes;
  const { pitch, eaves } = styles.valley;
  const [x1, z1] = [wide / 2, deep / 2];
  const plinth = 0.42;
  const rise = z1 * pitch;
  const chimney = random.chance(0.5) ? 1 : -1;
  const foot: Distance = (x, y, z) => {
    const base = Math.max(
      roundBox(x, y - (plinth - FOOTING) / 2, z, [x1 + 0.12, (plinth + FOOTING) / 2, z1 + 0.12], 0.08),
      -roundBox(x - openings[0].x, y - 0.7, z - z1, [0.6, 0.68, 0.3], 0.03)
    );
    const stack = roundBox(x - chimney * (x1 + 0.24), y - (walls + rise) / 2, z + z1 * 0.2, [0.44 - y * 0.03, (walls + rise) / 2 + 0.85, 0.52 - y * 0.035], 0.08);
    return Math.min(base, stack);
  };
  build.masonry(foot, [-x1 - 0.95, -FOOTING, -z1 - 0.4], [x1 + 0.95, walls + rise + 1.1, z1 + 0.4], masonry.valley, 'stone');

  // Logs cross at the corners; those of the side walls lie half a log higher.
  const radius = 0.125;
  const rows = Math.ceil((walls - plinth) / (radius * 1.86));
  for (let row = 0; row < rows; row += 1) {
    const level = plinth + radius * 0.8 + row * radius * 1.86;
    for (const [yaw, reach, away] of [[0, x1, z1], [Math.PI, x1, z1], [Math.PI / 2, z1, x1], [-Math.PI / 2, z1, x1]] as const) {
      const side = Math.abs(Math.sin(yaw)) > 0.5;
      const y = level + (side ? radius * 0.93 : 0);
      const cuts = openings
        .filter((opening) => Math.abs(Math.sin((opening.yaw - yaw) / 2)) < 0.1 && Math.abs(opening.y - y) < opening.half[1] + radius * 0.6)
        .map((opening): readonly [number, number] => {
          const at = Math.abs(yaw) < 0.1 ? opening.x : -Math.sin(yaw) * opening.z;
          return [at - opening.half[0], at + opening.half[0]];
        });
      // Logs that run out under the eaves would come through the roof.
      const over = side && y > walls - 0.36 ? reach - 0.12 : reach + random.range(0.16, 0.3);
      let from = -over;
      for (const [start, end] of [...cuts.sort((a, b) => a[0] - b[0]), [over, over] as const]) {
        const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)];
        const place = (along: number): Vector => [along * cos + (away - radius * 0.6) * sin, y, (away - radius * 0.6) * cos - along * sin];
        if (start - from > 0.15) {
          build.log(place(from), place(start), radius * random.range(0.94, 1.05), 'log', random.range(0.94, 1.02), 7);
        }
        from = end;
      }
    }
  }
  furnishOpenings(frame, 0);

  // Upright boards close the gables.
  for (const end of [-1, 1]) {
    const boards = build.fine ? 13 : 7;
    for (let board = 0; board < boards; board += 1) {
      const z = ((board + 0.5) / boards - 0.5) * deep;
      const top = (z1 - Math.abs(z)) * pitch;
      build.box([end * (x1 - 0.1), walls + top / 2 - 0.05, z], [0.035 + (board % 2) * 0.012, top / 2 + 0.08, deep / boards / 2 - 0.006], 'plank');
    }
  }
  const over = x1 + eaves * 0.8;
  const drop = z1 + eaves;
  const length = Math.hypot(1, pitch);
  const courses = build.fine ? 9 : 5;
  const pieces = build.fine ? 13 : 6;
  for (const side of [1, -1]) {
    const across: Vector = [0, -pitch / length, side / length];
    const out: Vector = [0, 1 / length, (side * pitch) / length];
    const at = (down: number, lift: number): Vector => [0, walls + rise + 0.16 - down * pitch + out[1] * lift, side * down + out[2] * lift];
    const deck = at(drop / 2, -0.06);
    build.board(deck, [[over - 0.04, 0, 0], [0, across[1] * (drop * length) / 2, (across[2] * (drop * length)) / 2], [0, out[1] * 0.03, out[2] * 0.03]], 'shingle');
    for (let course = 0; course < courses; course += 1) {
      const down = ((course + 0.5) / courses) * drop;
      const half = (drop * length) / courses / 2;
      const shift = random.signed(0.1);
      for (let piece = 0; piece < pieces; piece += 1) {
        const width = over / pieces;
        const x = -over + (piece * 2 + 1) * width + shift * (piece > 0 && piece < pieces - 1 ? 1 : 0);
        const slip = random.signed(0.035);
        const [, y, z] = at(down + slip, 0.035);
        // Each shingle lies on the course below, so it leans out a little.
        const tilt = 0.06;
        const lie: Vector = [0, across[1] * half * 1.22 + out[1] * tilt * half, across[2] * half * 1.22 + out[2] * tilt * half];
        build.board([x, y, z], [[width * random.range(0.9, 0.99), 0, 0], lie, [0, out[1] * 0.018, out[2] * 0.018]], 'shingle', 0.014);
      }
    }
  }
  build.log([-over - 0.05, walls + rise + 0.2, 0], [over + 0.05, walls + rise + 0.2, 0], 0.09, 'log', 1, 6);
  if (snowed > 0) {
    for (const side of [1, -1]) {
      const lie: Slope = (u, v) => {
        const down = v * drop;
        return [-over + u * over * 2, walls + rise + 0.2 - down * pitch, side * down];
      };
      snowOnRoof(frame, lie, side);
    }
  }
  for (const end of [-1, 1]) {
    for (const side of [-1, 1]) {
      const lean: Vector = [0, (-pitch / length) * ((drop * length) / 2 + 0.05), (side / length) * ((drop * length) / 2 + 0.05)];
      build.board([end * over, walls + rise + 0.13 - (drop / 2) * pitch, (side * drop) / 2], [[0.03, 0, 0], lean, [0, 0.1 / length, (side * 0.1 * pitch) / length]], 'grey');
    }
  }
  // A small roof on posts over the door.
  const [door] = openings;
  const [span, reach] = [0.95, 1.35];
  const top = 2.1;
  const under = z1 + eaves - 0.16;
  for (const side of [-1, 1]) {
    build.log([door.x + side * span, -0.2, z1 + reach], [door.x + side * span, top - 0.1, z1 + reach], 0.065, 'log', 0.92, 6);
    build.log([door.x + side * span, top - 0.02, z1 + reach + 0.2], [door.x + side * span, top + 0.2, under], 0.05, 'log', 1, 6);
    build.log([door.x + side * span, top + 0.17, under + 0.1], [door.x + side * span, top + 0.1, z1 - 0.12], 0.045, 'log', 1, 6);
  }
  const boards = build.fine ? 7 : 4;
  for (let board = 0; board < boards; board += 1) {
    const share = (board + 0.5) / boards;
    build.board(
      [door.x + random.signed(0.03), top + 0.27 - share * 0.24, under + share * (z1 + reach + 0.3 - under)],
      [[span + 0.22, 0, 0], [0, -0.03, ((z1 + reach + 0.3 - under) / boards) * 0.56], [0, 0.017, 0.005]], 'shingle'
    );
  }
  woodpile(frame, -chimney * (x1 + 0.45), -z1 * 0.75, 9, true);
  const bench = openings[1].x;
  build.box([bench, 0.42, z1 + 0.42], [0.62, 0.03, 0.17], 'grey');
  for (const side of [-1, 1]) {
    build.box([bench + side * 0.45, 0.18, z1 + 0.42], [0.05, 0.22, 0.13], 'grey');
  }
  build.vessel([door.x - Math.sign(bench) * (span + 0.42), -0.03, z1 + 0.45], [[0.24, 0], [0.3, 0.3], [0.3, 0.45], [0.25, 0.74], [0.22, 0.74], [0.21, 0.68], [0, 0.68]], 'plank');
}

const BUILDERS: Readonly<Record<HomeStyle, (frame: Frame) => void>> = { snow: snowHut, desert: mudHouse, valley: logHouse };

/** Decide everything about the home for a site but its mesh. */
export function planHome(site: HomeSite, index: number, style: HomeStyle, seed: number, { snowed = 0, thaw = 0, aged = 0 }: Partial<Pick<HomePlan, 'snowed' | 'thaw' | 'aged'>> = {}): HomePlan {
  const { site: ground, styles, door } = SETTLEMENT_CONFIG.homes;
  const form = styles[style];
  const random = StoneRandom.fromSeed(seed).fork(`home:${index}`);
  const size = site.radius / ground.radius;
  const wide = form.wide * random.range(0.9, 1.04);
  const deep = form.deep * random.range(0.92, 1.05);
  const walls = form.walls * random.range(0.96, 1.05);
  const openings = openingsOf(random.fork('openings'), wide, deep, 0).map((opening) => {
    // Walls that lean in take their openings with them.
    const inset = opening.y * form.batter;
    return { ...opening, x: opening.x - Math.sin(opening.yaw) * inset, z: opening.z - Math.cos(opening.yaw) * inset };
  });
  const { x, y, z } = site;
  const yaw = site.yaw + random.signed(0.12);
  const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)];
  const placed = ([px, py, pz]: Vector): Vector => [x + (px * cos + pz * sin) * size, y + py * size, z + (pz * cos - px * sin) * size];
  return {
    x, y, z, yaw, size, style, wide, deep, walls, openings, snowed, thaw, aged,
    seed: random.integer(0, SEED_LIMIT),
    trail: site.trail,
    point: site.point,
    lights: openings
      .filter((opening) => !opening.door)
      .map((opening) => {
        const [px, py, pz] = placed(outOf(opening, 0, 0, PANE));
        return { x: px, y: py, z: pz, yaw: yaw + opening.yaw, wide: opening.half[0] * 2 * size, high: opening.half[1] * 2 * size };
      }),
    door: placed([openings[0].x + door.wide * 0.8, 0, deep / 2 + 0.95])
  };
}

/** The mesh of a home in the scene's space; `detail` scales its density. */
export function meshHome(plan: HomePlan, detail: number): HomeMesh {
  const { style, wide, deep, walls, openings, seed, snowed, thaw, aged } = plan;
  const random = StoneRandom.fromSeed(seed);
  const build = new HomeBuilder(random.fork('wear'), detail, seed, aged);
  BUILDERS[style]({ build, random: random.fork('build'), wide, deep, walls, openings, snowed, thaw });
  return build.finish([plan.x, plan.y, plan.z], plan.yaw, plan.size);
}
