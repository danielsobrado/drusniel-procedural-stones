import type { SurfacePoints } from './gatherColour';
import { acrossOf, frameRotation } from './shapeSplats';
import { createCloud, type SplatCloud } from './SplatCloud';
import type { PointGrid } from './surfaceSampler';

export interface InnerOptions {
  readonly count: number;
  /** 0 to 1. */
  readonly amount: number;
  /** Deepest that light is seen to come from, in metres. */
  readonly depth: number;
  readonly seed: number;
}

/** Shares of the inner splats; the rest is soft glow. */
const VEINS = 0.3;
const BUBBLES = 0.25;
const VEIN_LENGTH = 14;
const BUBBLES_TOGETHER = 9;

/** A repeatable stream of numbers from 0 to 1. */
export function numbersFrom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

const dot = (a: readonly number[], b: readonly number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const crossed = (a: readonly number[], b: readonly number[]): number[] => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/**
 * Faint splats under a clear surface: soft glow, broken veins at several depths and
 * strings of bubbles. `room` is how thick the rock is beneath each point, in metres.
 */
export function innerSplats(points: SurfacePoints, grid: PointGrid, color: Float32Array, room: Float32Array, { count, amount, depth, seed }: InnerOptions): SplatCloud {
  const cloud = createCloud(points.count === 0 ? 0 : count);
  const random = numbersFrom(seed);
  const put = (index: number, at: readonly number[], scale: readonly number[], opacity: number, shown: readonly number[], along: readonly number[], normal: readonly number[]): void => {
    cloud.position.set(at, index * 3);
    cloud.scale.set(scale, index * 3);
    cloud.opacity[index] = opacity;
    cloud.color.set(shown.map((value) => Math.min(1, Math.max(0, value))), index * 3);
    frameRotation(along, normal, cloud.rotation, index * 4);
  };
  const place = (): { at: number[]; normal: number[]; pale: number[]; room: number } => {
    const index = Math.min(points.count - 1, Math.floor(random() * points.count));
    const part = (values: Float32Array): number[] => [...values.subarray(index * 3, index * 3 + 3)];
    return { at: part(points.position), normal: part(points.normal), pale: part(color), room: Math.min(depth, room[index] * 0.8) };
  };
  const sunk = (at: readonly number[], normal: readonly number[], by: number): number[] => at.map((value, axis) => value - normal[axis] * by);
  const lighter = (shown: readonly number[], by: number): number[] => shown.map((value) => value + (1 - value) * by);
  const nearest = ([x, y, z]: readonly number[], reach: number): number => {
    let [best, found] = [Infinity, -1];
    grid.near(x, y, z, reach, (other, squared) => {
      if (squared < best) {
        [best, found] = [squared, other];
      }
    });
    return found;
  };
  const veins = Math.floor(cloud.count * VEINS);
  const bubbles = veins + Math.floor(cloud.count * BUBBLES);
  let index = 0;
  while (index < veins) {
    const { at, normal: under, pale, room: most } = place();
    const by = most * (0.15 + 0.6 * random());
    const start = acrossOf(under);
    const turn = random() * Math.PI * 2;
    const side = crossed(under, start);
    let normal = under;
    let heading = start.map((value, axis) => value * Math.cos(turn) + side[axis] * Math.sin(turn));
    let above = at;
    const step = Math.max(0.004, most * (0.12 + 0.2 * random()));
    const steps = 4 + Math.floor(VEIN_LENGTH * random());
    for (let part = 0; part < steps && index < veins; part += 1) {
      // Broken here and there, and thinning out towards the end.
      if (random() > 0.18) {
        const faint = amount * (0.12 + 0.2 * random()) * (1 - part / (steps * 1.3));
        put(index, sunk(above, normal, by), [step * 0.55, step * 0.05, step * 0.22], faint, lighter(pale, 0.3), heading, normal);
        index += 1;
      }
      const bend = (random() - 0.5) * 0.9;
      const aside = crossed(normal, heading);
      const next = above.map((value, axis) => value + (heading[axis] + aside[axis] * bend) * step);
      const beneath = nearest(next, step * 2);
      if (beneath < 0) {
        break;
      }
      // Follow the surface, which may curve away.
      const [up, foot] = [points.normal, points.position].map((values) => [...values.subarray(beneath * 3, beneath * 3 + 3)]);
      const off = dot(next.map((value, axis) => value - foot[axis]), up);
      const settled = next.map((value, axis) => value - off * up[axis]);
      const way = settled.map((value, axis) => value - above[axis]);
      const lean = dot(way, up);
      const flat = way.map((value, axis) => value - lean * up[axis]);
      const length = Math.hypot(...flat);
      if (length === 0) {
        break;
      }
      [normal, above, heading] = [up, settled, flat.map((value) => value / length)];
    }
  }
  while (index < bubbles) {
    const { at, normal, pale, room: most } = place();
    const across = acrossOf(normal);
    const string = 1 + Math.floor(BUBBLES_TOGETHER * random());
    for (let part = 0; part < string && index < bubbles; part += 1) {
      const size = Math.max(0.0008, most * 0.009 * (0.4 + random()));
      const by = most * (0.1 + (0.8 * part) / string);
      const shifted = sunk(at, normal, by).map((value, axis) => value + across[axis] * (random() - 0.5) * most * 0.12);
      put(index, shifted, [size, size, size * 0.8], amount * (0.2 + 0.3 * random()), lighter(pale, 0.5), across, normal);
      index += 1;
    }
  }
  for (; index < cloud.count; index += 1) {
    const { at, normal, pale, room: most } = place();
    const size = Math.max(0.003, most * (0.18 + 0.3 * random()));
    put(index, sunk(at, normal, most * (0.35 + 0.5 * random())), [size, size, size * 0.6], amount * 0.05, lighter(pale, 0.15), acrossOf(normal), normal);
  }
  return cloud;
}
