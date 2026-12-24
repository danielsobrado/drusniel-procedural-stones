import type { Point } from './MiningTypes';
import { materialOf, type MaterialSettings } from './MaterialSettings';

/**
 * Ore as a function of space alone, so that a vein runs on through every piece
 * that a rock is cut into. The rock shader holds the same formulas in GLSL.
 */

/** Numbers that both versions of the field work from. Lengths in metres. */
export interface VeinShape {
  readonly spacing: number;
  /** Half thickness of flat veins and of the stringers between them. */
  readonly sheets: number;
  readonly web: number;
  readonly nodules: number;
  /** Unit normals of the main set of flat veins and of a weaker one across it. */
  readonly normal: Point;
  readonly across: Point;
  readonly wander: number;
  readonly amount: number;
  readonly richness: number;
  readonly exposure: number;
}

/** Thickness of the second set of flat veins, as a share of the first. */
export const ACROSS = 0.55;
/** Largest radius and half thickness, in spacings, for which neighbouring cells suffice. */
const WIDEST = 0.4;
/** Distances beyond this many spacings are not told apart. */
export const FAR = 0.12;
/** Veins thinner than this pinch out, so that none runs on as a hairline. */
export const PINCH = 0.007;
/** Width over which ore gives way to host, in metres. */
export const EDGE = 0.004;

const DEGREE = Math.PI / 180;
/** Strike of the main set; the origin of a rock varies the rest. */
const STRIKE = 0.7;

const fract = (value: number): number => value - Math.floor(value);
const smoothstep = (from: number, to: number, value: number): number => {
  const share = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return share * share * (3 - 2 * share);
};

/** An even roll from 0 to 1 for a point; the same in GLSL to about a thousandth. */
export function hash3(x: number, y: number, z: number): number {
  const [a, b, c] = [fract(x * 0.1031), fract(y * 0.1031), fract(z * 0.1031)];
  const shift = a * (c + 31.32) + b * (b + 31.32) + c * (a + 31.32);
  return fract((a + shift + b + shift) * (c + shift));
}

function noise3(x: number, y: number, z: number): number {
  const [i, j, k] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const ease = (f: number): number => f * f * (3 - 2 * f);
  const [u, v, w] = [ease(x - i), ease(y - j), ease(z - k)];
  const row = (dj: number, dk: number): number => {
    const from = hash3(i, j + dj, k + dk);
    return from + (hash3(i + 1, j + dj, k + dk) - from) * u;
  };
  const slab = (dk: number): number => {
    const from = row(0, dk);
    return from + (row(1, dk) - from) * v;
  };
  const near = slab(0);
  return near + (slab(1) - near) * w;
}

/** Shape of a material's veins under these settings, or nothing for a material that is the rock itself. */
export function veinShape(settings: MaterialSettings): VeinShape | undefined {
  const { vein } = materialOf(settings);
  if (vein === undefined) {
    return undefined;
  }
  const { dip, wander } = vein;
  const { amount, thickness, size, richness, exposure } = settings;
  const spacing = vein.spacing * size;
  const steep = dip * DEGREE;
  const limit = WIDEST * spacing;
  const wide = (value: number): number => Math.min(limit, value * size * thickness);
  return {
    spacing,
    sheets: wide(vein.sheets),
    web: wide(vein.web),
    nodules: wide(vein.nodules),
    normal: [Math.sin(steep) * Math.cos(STRIKE), Math.cos(steep), Math.sin(steep) * Math.sin(STRIKE)],
    across: [-Math.sin(STRIKE) * 0.94, 0.34, Math.cos(STRIKE) * 0.94],
    wander,
    amount,
    richness,
    exposure
  };
}

/**
 * Depth inside the ore in metres, negative in the host. `depth` is 0 on the
 * weathered skin and 1 inside the rock or on a fresh face.
 */
export function veinDepth(shape: VeinShape, x: number, y: number, z: number, depth = 1): number {
  const { spacing, wander, normal, across } = shape;
  const [px, py, pz] = [x / spacing, y / spacing, z / spacing];
  const stray = (shift: number): number => (noise3(px * 0.9 + shift, py * 0.9 + shift, pz * 0.9 + shift) - 0.5) * wander;
  const [qx, qy, qz] = [px + stray(3.1), py + stray(17.7), pz + stray(41.3)];
  const { amount, richness, exposure } = shape;
  const rich = smoothstep(0.78 - 0.66 * amount, 1.06 - 0.66 * amount, noise3(px * 0.55 + 23, py * 0.55 + 23, pz * 0.55 + 23));
  const swell = 0.35 + 1.3 * noise3(px * 2.1 + 57, py * 2.1 + 57, pz * 2.1 + 57);
  const width = rich * swell * (exposure + (1 - exposure) * depth);
  const reach = FAR * spacing;
  let inside = -reach;

  const flat = (unit: Point, half: number): number =>
    half * width - PINCH - Math.abs(fract(qx * unit[0] + qy * unit[1] + qz * unit[2]) - 0.5) * spacing;
  if (shape.sheets > 0) {
    inside = Math.max(inside, flat(normal, shape.sheets), flat(across, shape.sheets * ACROSS));
  }
  if (shape.web > 0) {
    const ridge = Math.abs(noise3(qx * 1.9 + 71, qy * 1.9 + 71, qz * 1.9 + 71) - 0.5);
    inside = Math.max(inside, shape.web * width - PINCH - ridge * spacing * 0.45);
  }
  if (shape.nodules > 0) {
    const [bx, by, bz] = [Math.floor(qx - 0.5), Math.floor(qy - 0.5), Math.floor(qz - 0.5)];
    const lumps = (noise3(px * 6.1 + 5, py * 6.1 + 5, pz * 6.1 + 5) - 0.5) * 0.5;
    for (let corner = 0; corner < 8; corner += 1) {
      const [cx, cy, cz] = [bx + (corner & 1), by + ((corner >> 1) & 1), bz + ((corner >> 2) & 1)];
      const away = Math.hypot(
        qx - cx - 0.25 - 0.5 * hash3(cx + 17, cy + 17, cz + 17),
        qy - cy - 0.25 - 0.5 * hash3(cx + 31, cy + 31, cz + 31),
        qz - cz - 0.25 - 0.5 * hash3(cx + 53, cy + 53, cz + 53)
      );
      const radius = shape.nodules * width * (0.35 + 0.65 * hash3(cx + 71, cy + 71, cz + 71)) * (1 + lumps) - PINCH;
      inside = Math.max(inside, radius - away * spacing);
    }
  }
  // Lumps of host left within a vein.
  const gangue = noise3(px * 8.3 + 91, py * 8.3 + 91, pz * 8.3 + 91) - 0.32 - 0.6 * richness;
  return Math.max(-reach, Math.min(inside, -gangue * spacing * 0.12));
}

/** Share of ore at a point, from 0 in clean host rock to 1 inside a vein. */
export function veinShare(shape: VeinShape, x: number, y: number, z: number, depth = 1): number {
  return smoothstep(-EDGE, EDGE, veinDepth(shape, x, y, z, depth));
}

const TRIES = 24;
const SAMPLES = 480;
/** Share of the skin that ore should take, at least, to lead the player to it. */
const LEAD = 0.06;
const ROOM = 40;

/** Surface points of a rock in its own space, lengths in metres. */
export interface Skin {
  readonly positions: ArrayLike<number>;
  readonly scale: number;
}

/** Where in the field a rock lies: the first place, from its seed on, that shows ore on the skin. */
export function veinOrigin(settings: MaterialSettings, seed: number, skins: readonly Skin[]): Point {
  const shape = veinShape(settings);
  const place = (attempt: number): Point => {
    const [a, b, c] = [seed % 8191, settings.seed + 11, attempt + 3];
    return [hash3(a, b, c) * ROOM, hash3(a + 191, b, c) * ROOM, hash3(a, b + 97, c) * ROOM];
  };
  if (shape === undefined) {
    return place(0);
  }
  const total = skins.reduce((sum, { positions }) => sum + positions.length / 3, 0);
  const stride = Math.max(1, Math.floor(total / SAMPLES)) * 3;
  let best = { origin: place(0), shown: -1 };
  for (let attempt = 0; attempt < TRIES && best.shown < LEAD; attempt += 1) {
    const origin = place(attempt);
    let ore = 0;
    let count = 0;
    for (const { positions, scale } of skins) {
      for (let at = 0; at + 2 < positions.length; at += stride) {
        ore += veinShare(shape, positions[at] * scale + origin[0], positions[at + 1] * scale + origin[1], positions[at + 2] * scale + origin[2], 0);
        count += 1;
      }
    }
    const shown = ore / Math.max(1, count);
    if (shown > best.shown) {
      best = { origin, shown };
    }
  }
  return best.origin;
}

/** Closed triangle mesh, lengths in metres. */
export interface ClosedMesh {
  readonly positions: ArrayLike<number>;
  readonly indices: ArrayLike<number>;
}

/** Volume of a closed mesh. */
export function meshVolume({ positions, indices }: ClosedMesh): number {
  let volume = 0;
  for (let at = 0; at < indices.length; at += 3) {
    const [a, b, c] = [indices[at] * 3, indices[at + 1] * 3, indices[at + 2] * 3];
    volume +=
      positions[a] * (positions[b + 1] * positions[c + 2] - positions[b + 2] * positions[c + 1]) +
      positions[a + 1] * (positions[b + 2] * positions[c] - positions[b] * positions[c + 2]) +
      positions[a + 2] * (positions[b] * positions[c + 1] - positions[b + 1] * positions[c]);
  }
  return volume / 6;
}

const COLUMNS = 22;

/**
 * Volume of a closed mesh and of the ore in it, in cubic metres. Columns of
 * samples run through the mesh from one face to the next, so nothing outside counts.
 */
export function oreVolume(
  { positions, indices }: ClosedMesh,
  settings: MaterialSettings,
  origin: Point,
  columns = COLUMNS
): { readonly volume: number; readonly ore: number } {
  const volume = meshVolume({ positions, indices });
  const low = [Infinity, Infinity];
  const high = [-Infinity, -Infinity];
  const corner = (index: number, axis: number): number => positions[indices[index] * 3 + axis];
  for (let at = 0; at < indices.length; at += 3) {
    const [ax, bx, cx] = [0, 1, 2].map((step) => corner(at + step, 0));
    const [az, bz, cz] = [0, 1, 2].map((step) => corner(at + step, 2));
    low[0] = Math.min(low[0], ax, bx, cx);
    low[1] = Math.min(low[1], az, bz, cz);
    high[0] = Math.max(high[0], ax, bx, cx);
    high[1] = Math.max(high[1], az, bz, cz);
  }
  const shape = veinShape(settings);
  if (shape === undefined || indices.length === 0) {
    return { volume, ore: volume };
  }
  const step = Math.max(high[0] - low[0], high[1] - low[1]) / columns;
  const [across, along] = [Math.ceil((high[0] - low[0]) / step), Math.ceil((high[1] - low[1]) / step)];
  const crossings: number[][] = Array.from({ length: across * along }, () => []);
  // An odd share of a cell keeps the columns off edges that lie on a grid.
  const centre = (cell: number, axis: number): number => low[axis] + (cell + 0.4871 + axis * 0.0213) * step;
  for (let at = 0; at < indices.length; at += 3) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = [0, 1, 2].flatMap((next) => [0, 1, 2].map((axis) => corner(at + next, axis)));
    const area = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
    if (area === 0) {
      continue;
    }
    const cells = (axis: number, a: number, b: number, c: number, count: number): readonly [number, number] => [
      Math.max(0, Math.floor((Math.min(a, b, c) - low[axis]) / step) - 1),
      Math.min(count - 1, Math.floor((Math.max(a, b, c) - low[axis]) / step))
    ];
    const [fromX, toX] = cells(0, ax, bx, cx, across);
    const [fromZ, toZ] = cells(1, az, bz, cz, along);
    for (let i = fromX; i <= toX; i += 1) {
      for (let k = fromZ; k <= toZ; k += 1) {
        const [x, z] = [centre(i, 0), centre(k, 1)];
        const v = ((x - ax) * (cz - az) - (cx - ax) * (z - az)) / area;
        const w = ((bx - ax) * (z - az) - (x - ax) * (bz - az)) / area;
        if (v >= 0 && w >= 0 && v + w <= 1) {
          crossings[i * along + k].push(ay + (by - ay) * v + (cy - ay) * w);
        }
      }
    }
  }
  let filled = 0;
  let found = 0;
  crossings.forEach((heights, index) => {
    heights.sort((a, b) => a - b);
    const [x, z] = [centre(Math.floor(index / along), 0), centre(index % along, 1)];
    for (let pair = 0; pair + 1 < heights.length; pair += 2) {
      const [bottom, top] = [heights[pair], heights[pair + 1]];
      const count = Math.max(1, Math.round((top - bottom) / step));
      const length = (top - bottom) / count;
      for (let sample = 0; sample < count; sample += 1) {
        found += length * veinShare(shape, x + origin[0], bottom + (sample + 0.5) * length + origin[1], z + origin[2]);
      }
      filled += top - bottom;
    }
  });
  return { volume, ore: filled === 0 ? 0 : (volume * found) / filled };
}
