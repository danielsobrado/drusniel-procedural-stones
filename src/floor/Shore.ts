import { valueNoise3 } from '../world/stones/fractured/RidgedNoise';

/** A hollow in the ground beyond a wandering shore line. Lengths are in metres. */
export interface ShoreSettings {
  readonly depth: number;
  /** Direction from the stage in which the hollow lies, in radians. */
  readonly bearing: number;
  /** Distance from the middle of the stage to the shore. */
  readonly start: number;
}

const SEED = 6121;
/** Width of the bank, and how far and how fast the shore line wanders. */
const BANK = 4.5;
const WANDER = { reach: 4, period: 6.5 } as const;
/** Shoals: the least share of the full depth, and their size. */
const SHOALS = { least: 0.25, period: 4.6 } as const;

/** How far the ground lies below its usual height at a point. */
export function shoreDepth(x: number, z: number, { depth, bearing, start }: ShoreSettings): number {
  if (depth === 0) {
    return 0;
  }
  const bend = valueNoise3(x / WANDER.period, 1.5, z / WANDER.period, SEED) - 0.5;
  const beyond = x * Math.sin(bearing) + z * Math.cos(bearing) + bend * 2 * WANDER.reach - start;
  const share = Math.min(1, Math.max(0, beyond / BANK));
  const shoal = valueNoise3(x / SHOALS.period, 5.5, z / SHOALS.period, SEED);
  return depth * share * share * (3 - 2 * share) * (SHOALS.least + (1 - SHOALS.least) * Math.min(1, shoal * 1.7));
}
