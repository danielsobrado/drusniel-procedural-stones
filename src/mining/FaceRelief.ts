import type { BreakStyle } from '../config/materialConfig';

/** Height of a broken surface over its plane. */
export type Relief = (u: number, v: number) => number;

const UNIT = 1 / 4294967296;
const SKEW = (Math.sqrt(3) - 1) / 2;

function lattice(x: number, y: number, seed: number): number {
  let value = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ seed;
  value = Math.imul(value ^ (value >>> 13), 1274126177);
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
  return ((value ^ (value >>> 15)) >>> 0) * UNIT * 2 - 1;
}

/** Smooth noise from -1 to 1. */
export function swell(x: number, y: number, seed: number): number {
  const [ix, iy] = [Math.floor(x), Math.floor(y)];
  const [fx, fy] = [x - ix, y - iy];
  const s = fx * fx * (3 - 2 * fx);
  const t = fy * fy * (3 - 2 * fy);
  const near = lattice(ix, iy, seed) * (1 - s) + lattice(ix + 1, iy, seed) * s;
  const far = lattice(ix, iy + 1, seed) * (1 - s) + lattice(ix + 1, iy + 1, seed) * s;
  return near + (far - near) * t;
}

/** Noise from -1 to 1 made of plane triangles that meet in crisp folds. */
function chips(x: number, y: number, seed: number): number {
  const skew = (x + y) * SKEW;
  const [sx, sy] = [x + skew, y + skew];
  const [ix, iy] = [Math.floor(sx), Math.floor(sy)];
  const [fx, fy] = [sx - ix, sy - iy];
  const origin = lattice(ix, iy, seed);
  const corner = lattice(ix + 1, iy + 1, seed);
  if (fx > fy) {
    const middle = lattice(ix + 1, iy, seed);
    return origin + (middle - origin) * fx + (corner - middle) * fy;
  }
  const middle = lattice(ix, iy + 1, seed);
  return origin + (middle - origin) * fy + (corner - middle) * fx;
}

/** Flat treads joined by steep risers, one per unit. */
function terrace(value: number): number {
  const tread = Math.floor(value);
  const rise = Math.min(1, Math.max(0, (value - tread - 0.8) * 5));
  return tread + rise;
}

export interface FaceShape {
  /** Size of the piece that parts, in metres. */
  readonly size: number;
  /** Depth of the relief, in metres. */
  readonly depth: number;
  readonly style: BreakStyle;
  /** How steeply the second axis climbs through the beds, 0 to 1. */
  readonly climb: number;
  /** Where a shell-like face is deepest. */
  readonly center: readonly [number, number];
  readonly seed: number;
  /** Features finer than this are left out. */
  readonly finest: number;
}

const CHIP_WAVES = [0.42, 0.2, 0.1] as const;
const CHIP_DEPTHS = [1, 0.5, 0.28] as const;
const WANDER = 0.24;

/** The relief both sides of a break share. */
export function faceRelief({ size, depth, style, climb, center, seed, finest }: FaceShape): Relief {
  const wander = (1 - style.flatness) * WANDER * size;
  const fine = 1 + (style.layers - 1) * climb;
  const bent = 1 / (size * 0.95);
  const waves = CHIP_WAVES.map((wave, index) => ({
    rate: 1 / (wave * size),
    depth: depth * CHIP_DEPTHS[index] * style.facets,
    seed: seed + index * 7919 + 1
  })).filter(({ rate }) => 1 / rate > finest * 1.6);
  const tread = depth * 1.5;
  const flare = (style.bowl * 4) / size;
  return (u, v) => {
    const [x, y] = [u * bent, v * bent];
    const drift = swell(x * 1.7 + 5.2, y * 1.7 * fine, seed + 11);
    let height = wander * (swell(x, y, seed) + 0.45 * swell(x * 2.1 + 3.7, y * 2.1, seed + 5));
    if (style.steps > 0) {
      const slope = (drift * 1.3 + swell(x * 3.1, y * 3.1 * fine, seed + 23) * 0.7) * 1.1 * style.steps;
      height += tread * terrace(slope + 0.5);
    }
    for (const wave of waves) {
      const bend = drift * 0.35;
      height += wave.depth * chips(u * wave.rate + bend, v * wave.rate * fine - bend, wave.seed);
    }
    if (flare > 0) {
      const [du, dv] = [u - center[0], v - center[1]];
      const reach = Math.sqrt(du * du + dv * dv);
      // Hollow near the blow, straight further out, with ribs that fade with distance.
      height -= (flare * reach * reach) / (1 + reach / (size * 0.6));
      height += style.bowl * depth * 1.6 * Math.sin((reach / size) * 34) * Math.exp(-reach / (size * 0.5));
    }
    return height;
  };
}
