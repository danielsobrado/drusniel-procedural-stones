import { SNOW_CONFIG, type TrackKind } from '../config/snowConfig';
import { StoneRandom } from '../world/stones/StoneRandom';
import type { SnowSettings } from './SnowSettings';
import { marginOf, type Box, type Cut, type Outline, type TrackField } from './TrackField';
import { trackLines, type TrackGround, type TrackPoint } from './trackLines';

/** How somebody came to stand where they are: metres between steps and feet, how many steps, their turn, and the room they need. */
const ARRIVAL = { stride: 0.62, gauge: 0.2, count: 26, bend: 0.035, room: 0.3 } as const;
const STEP_SEED = 5381;
/** Side of the blocks of the map that long marks are cut in, in texels. */
const BLOCK = 32;
/** Metres over which a trail fades in and out. */
const FADE = 5;
/** How far a groove strays from its line, in metres, and how unevenly deep it is. */
const STRAY = { size: 0.13, uneven: 0.3 } as const;
/** Depth of a trampled bed and of the steps in it, as shares of the whole. */
const BED = { depth: 0.62, steps: 0.4, press: 0.8, wander: 0.34 } as const;
/** Wide marks lean more and pile up wider rims. */
const BED_RIM = 2.1;
/** How far marks lose their depth, edges and firmness once they are fully snowed in. */
const SNOWED_IN = { depth: 0.65, soft: 0.07, press: 0.85, rim: 0.6 } as const;
/** Lean of a wall: a little always, and a share of the depth. */
const WALL = { least: 0.012, share: 0.16 } as const;

export interface Step {
  readonly x: number;
  readonly z: number;
  /** Radians, as Math.atan2(x, z). */
  readonly heading: number;
  /** Where the same foot stood before, for the furrow it drags through deep snow. */
  readonly from?: { readonly x: number; readonly z: number };
  /** Share of the depth that the foot has reached; 1 when absent. */
  readonly share?: number;
}

/** A stretch that a foot drags through the snow, and which shares of its way to the next stand it covers. */
export interface Drag {
  readonly x: number;
  readonly z: number;
  readonly from: { readonly x: number; readonly z: number };
  readonly swing: readonly [number, number];
}

/** Where lumps of snow may lie: a spot on the edge of a mark and the way out of it. */
export interface Edge extends Step {
  readonly width: number;
}

export function cutOf({ trackDepth, rim, snowedIn }: Pick<SnowSettings, 'trackDepth' | 'rim' | 'snowedIn'>, share = 1): Cut {
  const depth = trackDepth * share * (1 - snowedIn * SNOWED_IN.depth);
  return {
    depth,
    rim: rim * (1 - snowedIn * SNOWED_IN.rim),
    rimWidth: SNOW_CONFIG.field.rimWidth * (0.6 + depth * 3),
    soft: WALL.least + depth * WALL.share + snowedIn * SNOWED_IN.soft,
    press: 1 - snowedIn * SNOWED_IN.press
  };
}

/** Press one step of a kind into the snow. */
export function printStep(field: TrackField, kind: TrackKind, { x, z, heading }: Step, cut: Cut): Box | undefined {
  const { print } = kind;
  if (print === undefined) {
    return undefined;
  }
  const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
  const size = Math.max(...print.map(([along, aside, radius]) => Math.hypot(along, aside) + radius));
  const outline: Outline = (px, pz) => {
    const along = (px - x) * sin + (pz - z) * cos;
    const aside = (px - x) * cos - (pz - z) * sin;
    let nearest = Infinity;
    for (const [forward, off, radius] of print) {
      nearest = Math.min(nearest, Math.hypot(along - forward, aside - off) - radius);
    }
    return { away: nearest };
  };
  return field.cut({ minX: x - size, minZ: z - size, maxX: x + size, maxZ: z + size }, outline, cut);
}

/** Drag a furrow through deep snow, from one stand of a foot to its next or over a part of that way. */
export function dragFoot(field: TrackField, { x, z, from, swing: [start, end] }: Drag, settings: Pick<SnowSettings, 'trackDepth' | 'rim' | 'snowedIn'>): Box | undefined {
  const { furrow, share, width } = SNOW_CONFIG.wade;
  if (settings.trackDepth <= furrow) {
    return undefined;
  }
  const [dx, dz] = [x - from.x, z - from.z];
  const span = dx * dx + dz * dz || 1;
  const outline: Outline = (px, pz) => {
    const along = Math.min(1, Math.max(0, ((px - from.x) * dx + (pz - from.z) * dz) / span));
    // The foot comes up out of the snow half way.
    return { away: Math.hypot(px - from.x - dx * along, pz - from.z - dz * along) - width, strength: 0.45 + 1.1 * Math.abs(start + (end - start) * along - 0.5) };
  };
  const cut = cutOf(settings, share * Math.min(1, (settings.trackDepth - furrow) / furrow));
  const box = { minX: Math.min(x, from.x) - width, minZ: Math.min(z, from.z) - width, maxX: Math.max(x, from.x) + width, maxZ: Math.max(z, from.z) + width };
  return field.cut(box, outline, { ...cut, press: cut.press * 0.5, soft: cut.soft * 1.8 });
}

/** Distance from the middle of a line, to its left or right, and metres walked, for places near it. */
function bandAlong(line: readonly TrackPoint[], reach: number): (x: number, z: number) => { readonly aside: number; readonly walked: number } {
  const cell = Math.max(reach, 0.5);
  const near = new Map<string, number[]>();
  const key = (x: number, z: number): string => `${Math.floor(x / cell)}:${Math.floor(z / cell)}`;
  line.forEach(([x, z], index) => {
    const list = near.get(key(x, z));
    if (list === undefined) {
      near.set(key(x, z), [index]);
    } else {
      list.push(index);
    }
  });
  const lengths = [0];
  for (let index = 1; index < line.length; index += 1) {
    lengths.push(lengths[index - 1] + Math.hypot(line[index][0] - line[index - 1][0], line[index][1] - line[index - 1][1]));
  }
  return (x, z) => {
    let best = Infinity;
    let found = { aside: Infinity, walked: 0 };
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dz = -1; dz <= 1; dz += 1) {
        for (const index of near.get(key(x + dx * cell, z + dz * cell)) ?? []) {
          const [ax, az] = line[Math.max(0, index - 1)];
          const [bx, bz] = line[Math.max(1, index)] ?? line[index];
          const [sx, sz] = [bx - ax, bz - az];
          const span = sx * sx + sz * sz || 1;
          const share = Math.min(1, Math.max(0, ((x - ax) * sx + (z - az) * sz) / span));
          const [ox, oz] = [x - ax - sx * share, z - az - sz * share];
          const distance = Math.hypot(ox, oz);
          if (distance < best) {
            best = distance;
            found = { aside: Math.sign(ox * sz - oz * sx) * distance, walked: lengths[Math.max(0, index - 1)] + Math.sqrt(span) * share };
          }
        }
      }
    }
    return found;
  };
}

/** Cut a groove or a bed along a line, block by block so that empty ground is passed over. */
function cutBand(field: TrackField, line: readonly TrackPoint[], offset: number, width: number, cut: Cut, wander: number, phase: number): void {
  const total = (line.length - 1) * Math.hypot(line[1][0] - line[0][0], line[1][1] - line[0][1]);
  const reach = Math.abs(offset) + STRAY.size * 1.5 + width * (1 + wander) + marginOf(cut);
  const near = bandAlong(line, reach);
  const outline: Outline = (x, z) => {
    const { aside, walked } = near(x, z);
    const uneven = Math.sin(walked * 1.9 + phase) + Math.sin(walked * 4.7 + phase * 3 + Math.sign(aside));
    const ends = Math.min(1, Math.max(0, Math.min(walked, total - walked) / FADE));
    const stray = STRAY.size * (Math.sin(walked * 0.6 + phase) + 0.5 * Math.sin(walked * 1.7 + phase * 2));
    const deep = 1 - STRAY.uneven * (0.5 + 0.5 * Math.sin(walked * 0.9 + phase * 1.3) * Math.sin(walked * 2.3 + phase));
    return { away: Math.abs(aside - offset - stray) - width * (1 + wander * uneven * 0.5), strength: deep * ends * ends * (3 - 2 * ends) };
  };
  const blocks = Math.ceil(field.texels / BLOCK);
  const blockAt = (value: number): number => Math.min(blocks - 1, Math.max(0, Math.floor((value + field.half) / field.texel / BLOCK)));
  const touched = new Set<number>();
  for (const [x, z] of line) {
    for (let row = blockAt(z - reach); row <= blockAt(z + reach); row += 1) {
      for (let column = blockAt(x - reach); column <= blockAt(x + reach); column += 1) {
        touched.add(row * blocks + column);
      }
    }
  }
  for (const block of touched) {
    const [fromX, fromZ] = [(block % blocks) * BLOCK, Math.floor(block / blocks) * BLOCK];
    field.carve({ fromX, fromZ, toX: Math.min(fromX + BLOCK, field.texels), toZ: Math.min(fromZ + BLOCK, field.texels) }, outline, cut);
  }
}

function shifted(line: readonly TrackPoint[], aside: number): TrackPoint[] {
  return line.map(([x, z], index) => {
    const [ax, az] = line[Math.max(0, index - 1)];
    const [bx, bz] = line[Math.min(line.length - 1, index + 1)];
    const length = Math.hypot(bx - ax, bz - az) || 1;
    return [x + ((bz - az) / length) * aside, z - ((bx - ax) / length) * aside];
  });
}

/** Steps along a line, foot by foot, a little uneven. */
function stepsAlong(line: readonly TrackPoint[], { stride = 0.7, gauge = 0.2, gait = 2, tread = 0 }: TrackKind, random: StoneRandom): Step[] {
  const steps: Step[] = [];
  const spacing = Math.hypot(line[1][0] - line[0][0], line[1][1] - line[0][1]);
  let foot = 0;
  for (let walked = 0.2; walked < (line.length - 1) * spacing; walked += (stride * 2) / gait * (0.88 + random.next() * 0.24)) {
    const at = Math.min(line.length - 2, Math.floor(walked / spacing));
    const share = walked / spacing - at;
    const [ax, az] = line[at];
    const [bx, bz] = line[at + 1];
    const heading = Math.atan2(bx - ax, bz - az);
    const side = foot % 2 === 0 ? 1 : -1;
    const aside = side * gauge * 0.5 + (random.next() - 0.5) * (0.05 + tread * 0.8);
    steps.push({
      x: ax + (bx - ax) * share + Math.cos(heading) * aside,
      z: az + (bz - az) * share - Math.sin(heading) * aside,
      heading: heading + side * 0.12 + (random.next() - 0.5) * 0.16
    });
    foot += 1;
  }
  return steps;
}

/** Steps of somebody who has walked up to a place in a gentle curve and stands there, the last ones first. */
export function stepsTo({ x, z, heading }: Step, clearanceAt: (x: number, z: number) => number): Step[] {
  const { stride, gauge, count, bend, room } = ARRIVAL;
  const steps: Step[] = [];
  const at = { x, z, heading };
  for (let index = 0; index < count && clearanceAt(at.x, at.z) > room; index += 1) {
    const aside = ((index % 2 === 0 ? 1 : -1) * gauge) / 2;
    steps.push({ x: at.x + Math.cos(at.heading) * aside, z: at.z - Math.sin(at.heading) * aside, heading: at.heading });
    if (index > 0) {
      at.heading += bend;
      at.x -= Math.sin(at.heading) * stride;
      at.z -= Math.cos(at.heading) * stride;
    }
  }
  return steps;
}

/** Widest a kind of track gets on either side of its line. */
export function trackWidth({ tread = 0, ruts = [], gauge = 0, parallel = 1, spread = 0 }: TrackKind): number {
  return Math.max(tread, gauge, ...ruts.map(([aside, width]) => Math.abs(aside) + width)) + ((parallel - 1) * spread) / 2;
}

/** Mark the snow with everything the settings ask for. Returns the edges where lumps may lie. */
export function layTracks(field: TrackField, settings: SnowSettings, ground: TrackGround): Edge[] {
  const kind = SNOW_CONFIG.tracks[settings.tracks];
  const random = StoneRandom.fromSeed(STEP_SEED + settings.trackSeed);
  const edges: Edge[] = [];
  const { parallel = 1, spread = 0, tread, ruts = [] } = kind;
  for (const middle of trackLines(settings, ground, trackWidth(kind))) {
    for (let walker = 0; walker < parallel; walker += 1) {
      const line = parallel === 1 ? middle : shifted(middle, (walker - (parallel - 1) / 2) * spread * (0.8 + random.next() * 0.4));
      const phase = random.next() * 40;
      if (tread !== undefined) {
        const bed = cutOf(settings, BED.depth);
        cutBand(field, line, 0, tread, { ...bed, soft: bed.soft * 3, rimWidth: bed.rimWidth * BED_RIM, press: bed.press * BED.press }, BED.wander, phase);
      }
      for (const [aside, width, depth] of ruts) {
        const rut = cutOf(settings, depth);
        cutBand(field, line, aside, width, tread === undefined ? rut : { ...rut, rim: rut.rim * 0.4, soft: rut.soft * 1.6 }, 0.3, phase);
      }
      const steps = stepsAlong(line, kind, random);
      const cut = cutOf(settings, tread === undefined ? 1 : BED.depth + BED.steps);
      const width = Math.max(tread ?? 0, ...ruts.map(([aside, rut]) => Math.abs(aside) + rut), 0.06);
      steps.forEach((step, index) => {
        const ends = Math.min(1, Math.min(index + 1, steps.length - index) / 6);
        const pressed = { ...cut, depth: cut.depth * ends * (0.75 + random.next() * 0.4), rim: tread === undefined ? cut.rim : cut.rim * 0.3 };
        printStep(field, kind, step, pressed);
        edges.push({ ...step, width });
      });
    }
  }
  return edges;
}
