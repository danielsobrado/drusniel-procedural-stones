import { driftHeights, type DriftSettings } from './Dunes';
import { valueNoise3 } from '../world/stones/fractured/RidgedNoise';

const CHANNELS = 4;
const RELIEF_OCTAVES = [
  { period: 7, weight: 0.7 },
  { period: 2.6, weight: 0.24 },
  { period: 0.9, weight: 0.06 }
] as const;
const RELIEF_SEED = 4177;
const CONTACT_BAND = 0.12;
/** The same where wind piles things up, so that the outline of a stone is found without gaps. */
const WIND_BAND = 0.7;
const OCCLUSION_REACH = 0.45;
const DIAGONAL = Math.SQRT2;
const EDGE_FADE_CELLS = 6;
/** Room beside a trail that the ground stays under, reach over which it eases back, its depth, and the height up to which it carries the trail. */
const TRAIL_ROOM = 0.35;
const TRAIL_REACH = 3;
const TRAIL_DEPTH = 0.07;
const TRAIL_LOW = 1.6;
/** Snow that fills a trail to over its edge, in metres. */
const TRAIL_COVER = 0.17;

/** A placed stone: body-space mesh and its column-major world matrix. */
export interface FootprintSource {
  readonly positions: ArrayLike<number>;
  readonly indices: ArrayLike<number>;
  readonly matrix: ArrayLike<number>;
}

export interface GroundFieldOptions {
  /** Half width of the sampled square, centred on the origin. */
  readonly extent: number;
  readonly resolution: number;
  readonly relief: number;
  readonly berm: number;
  readonly bermWidth: number;
  readonly apronWidth: number;
  /** Hollow the wind scours round the stones, with a low lip beyond it; none when absent. */
  readonly scoop?: { readonly depth: number; readonly width: number };
  /** Sand banked against the stones; none when absent. */
  readonly drift?: DriftSettings;
  /** Ground under the stones; the rolling floor when absent. */
  readonly heightAt?: (x: number, z: number) => number;
  /** Snow lying over low trails and yards, 0 to 1. */
  readonly trailSnow?: number;
  /** Trails the ground runs up to: metres to the edge of the nearest, negative on it, and its height. */
  readonly worn?: (x: number, z: number) => { readonly edge: number; readonly height: number };
}

export interface GroundField {
  readonly extent: number;
  readonly resolution: number;
  /** Height, occlusion, apron proximity and distance to the nearest stone. */
  readonly data: Float32Array;
}

function centredNoise(x: number, z: number): number {
  return RELIEF_OCTAVES.reduce(
    (sum, { period, weight }) =>
      sum + (valueNoise3(x / period, 0.5, z / period, RELIEF_SEED) - 0.5) * 2 * weight,
    0
  );
}

const RELIEF_AT_ORIGIN = centredNoise(0, 0);

/** Rolling floor height; zero at the origin so a single stone never floats. */
export function floorRelief(x: number, z: number, relief: number): number {
  return relief === 0 ? 0 : (centredNoise(x, z) - RELIEF_AT_ORIGIN) * relief;
}

function cellCentre(index: number, extent: number, resolution: number): number {
  return ((index + 0.5) / resolution) * 2 * extent - extent;
}

function groundOf({ heightAt, relief }: GroundFieldOptions): (x: number, z: number) => number {
  return heightAt ?? ((x, z) => floorRelief(x, z, relief));
}

/** Mark cells covered by the part of a stone that stands near the floor. */
function rasteriseFootprint(
  distance: Float32Array,
  source: FootprintSource,
  options: GroundFieldOptions,
  band: number
): void {
  const { extent, resolution } = options;
  const groundAt = groundOf(options);
  const { positions, indices, matrix: m } = source;
  const count = positions.length / 3;
  const points = new Float32Array(count * 3);
  for (let vertex = 0; vertex < count; vertex += 1) {
    const x = positions[vertex * 3];
    const y = positions[vertex * 3 + 1];
    const z = positions[vertex * 3 + 2];
    points[vertex * 3] = m[0] * x + m[4] * y + m[8] * z + m[12];
    points[vertex * 3 + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
    points[vertex * 3 + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
  }
  const toCell = (value: number): number => ((value + extent) / (2 * extent)) * resolution - 0.5;
  for (let face = 0; face < indices.length; face += 3) {
    const [a, b, c] = [indices[face] * 3, indices[face + 1] * 3, indices[face + 2] * 3];
    const lowest = Math.min(points[a + 1], points[b + 1], points[c + 1]);
    if (lowest > groundAt(points[a], points[a + 2]) + band) {
      continue;
    }
    const [ax, az] = [toCell(points[a]), toCell(points[a + 2])];
    const [bx, bz] = [toCell(points[b]), toCell(points[b + 2])];
    const [cx, cz] = [toCell(points[c]), toCell(points[c + 2])];
    const area = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
    const minX = Math.max(0, Math.floor(Math.min(ax, bx, cx)));
    const maxX = Math.min(resolution - 1, Math.ceil(Math.max(ax, bx, cx)));
    const minZ = Math.max(0, Math.floor(Math.min(az, bz, cz)));
    const maxZ = Math.min(resolution - 1, Math.ceil(Math.max(az, bz, cz)));
    if (area === 0) {
      continue;
    }
    for (let z = minZ; z <= maxZ; z += 1) {
      for (let x = minX; x <= maxX; x += 1) {
        const u = ((x - ax) * (cz - az) - (cx - ax) * (z - az)) / area;
        const v = ((bx - ax) * (z - az) - (x - ax) * (bz - az)) / area;
        if (u >= 0 && v >= 0 && u + v <= 1) {
          distance[z * resolution + x] = 0;
        }
      }
    }
  }
}

/**
 * Mark the inside of every stone, whose mesh may meet the floor only along its outline.
 * What cannot be reached from the border without stepping next to a marked cell is inside.
 */
function fillFootprint(distance: Float32Array, resolution: number): void {
  const last = resolution - 1;
  const besideStone = (index: number): boolean => {
    const [x, z] = [index % resolution, Math.floor(index / resolution)];
    return (
      distance[index] === 0 ||
      (x > 0 && distance[index - 1] === 0) || (x < last && distance[index + 1] === 0) ||
      (z > 0 && distance[index - resolution] === 0) || (z < last && distance[index + resolution] === 0)
    );
  };
  const open = new Uint8Array(distance.length);
  const waiting: number[] = [];
  const visit = (index: number): void => {
    if (open[index] === 0) {
      open[index] = 1;
      if (!besideStone(index)) {
        waiting.push(index);
      }
    }
  };
  for (let at = 0; at < resolution; at += 1) {
    [at, last * resolution + at, at * resolution, at * resolution + last].forEach(visit);
  }
  for (let index = waiting.pop(); index !== undefined; index = waiting.pop()) {
    const x = index % resolution;
    if (x > 0) visit(index - 1);
    if (x < last) visit(index + 1);
    if (index >= resolution) visit(index - resolution);
    if (index < last * resolution) visit(index + resolution);
  }
  open.forEach((reached, index) => {
    if (reached === 0) {
      distance[index] = 0;
    }
  });
}

/** Two-pass chamfer distance, in cells. */
function spreadDistance(distance: Float32Array, resolution: number): void {
  const relax = (x: number, z: number, dx: number, dz: number, cost: number): void => {
    const fromX = x + dx;
    const fromZ = z + dz;
    if (fromX < 0 || fromZ < 0 || fromX >= resolution || fromZ >= resolution) {
      return;
    }
    const index = z * resolution + x;
    distance[index] = Math.min(distance[index], distance[fromZ * resolution + fromX] + cost);
  };
  const sweep = (direction: 1 | -1): void => {
    for (let row = 0; row < resolution; row += 1) {
      const z = direction === 1 ? row : resolution - 1 - row;
      for (let column = 0; column < resolution; column += 1) {
        const x = direction === 1 ? column : resolution - 1 - column;
        relax(x, z, -direction, 0, 1);
        relax(x, z, 0, -direction, 1);
        relax(x, z, -direction, -direction, DIAGONAL);
        relax(x, z, direction, -direction, DIAGONAL);
      }
    }
  };
  sweep(1);
  sweep(-1);
}

/** Depth of a scoured hollow by distance from the stone, uneven round it. */
function scoopAt(metres: number, x: number, z: number, scoop: GroundFieldOptions['scoop']): number {
  if (scoop === undefined || scoop.depth === 0) {
    return 0;
  }
  const away = metres / scoop.width;
  const uneven = valueNoise3(x / (scoop.width * 2.2), 4.5, z / (scoop.width * 2.2), RELIEF_SEED);
  return scoop.depth * (0.3 + 1.1 * uneven) * (Math.exp(-(away ** 2)) - 0.45 * Math.exp(-((away - 2) ** 2) * 1.6));
}

/** Ground kept just under a trail, and running back to its own height beside it. */
function besideTrail(height: number, { edge, height: bed }: { readonly edge: number; readonly height: number }, cover: number): number {
  if (edge > TRAIL_REACH) {
    return height;
  }
  const away = Math.min(1, Math.max(0, edge - TRAIL_ROOM) / (TRAIL_REACH - TRAIL_ROOM));
  const share = away * away * (3 - 2 * away);
  // A trail that has left the ground only keeps drifts off.
  const wanted = bed < TRAIL_LOW ? bed - TRAIL_DEPTH + cover : Math.min(height, bed - TRAIL_DEPTH);
  return wanted + (height - wanted) * share;
}

/** Bake what the floor and the stones need to know about each other. */
export function computeGroundField(
  sources: readonly FootprintSource[],
  options: GroundFieldOptions
): GroundField {
  const { extent, resolution, berm, bermWidth, apronWidth, trailSnow = 0 } = options;
  const groundAt = groundOf(options);
  const distance = new Float32Array(resolution * resolution).fill(Infinity);
  const windblown = Boolean(options.drift?.height || options.scoop?.depth);
  for (const source of sources) {
    rasteriseFootprint(distance, source, options, windblown ? WIND_BAND : CONTACT_BAND);
  }
  if (windblown) {
    fillFootprint(distance, resolution);
  }
  const drift = options.drift?.height
    ? driftHeights(Uint8Array.from(distance, (cells) => (cells === 0 ? 1 : 0)), options, options.drift)
    : undefined;
  spreadDistance(distance, resolution);

  const cell = (2 * extent) / resolution;
  const data = new Float32Array(resolution * resolution * CHANNELS);
  for (let z = 0; z < resolution; z += 1) {
    for (let x = 0; x < resolution; x += 1) {
      const index = z * resolution + x;
      const metres = Math.min(distance[index] * cell, extent * 4);
      const border = Math.min(x, z, resolution - 1 - x, resolution - 1 - z);
      const fade = Math.min(1, border / EDGE_FADE_CELLS);
      const worldX = cellCentre(x, extent, resolution);
      const worldZ = cellCentre(z, extent, resolution);
      const offset = index * CHANNELS;
      data[offset] =
        groundAt(worldX, worldZ) +
        berm * Math.exp(-((metres / bermWidth) ** 2)) * fade +
        (drift === undefined ? 0 : drift[index] * fade) -
        scoopAt(metres, worldX, worldZ, options.scoop) * fade;
      let worn: ReturnType<NonNullable<typeof options.worn>> | undefined;
      if (options.worn !== undefined) {
        worn = options.worn(worldX, worldZ);
        data[offset] = besideTrail(data[offset], worn, trailSnow * (TRAIL_COVER + berm * Math.exp(-((metres / bermWidth) ** 2)) * 0.8));
      }
      data[offset + 1] = Math.exp(-metres / OCCLUSION_REACH) * fade;
      data[offset + 2] = apronWidth > 0 ? Math.max(0, 1 - metres / apronWidth) * fade : 0;
      // Nothing grows where feet go.
      data[offset + 3] = worn === undefined ? metres : Math.min(metres, Math.max(0, worn.edge));
    }
  }
  return { extent, resolution, data };
}

/** Floor height anywhere: baked near the stones, given by `beyond` farther out. */
export function groundHeightAt(
  field: GroundField, x: number, z: number, beyond: (x: number, z: number) => number
): number {
  const { extent, resolution, data } = field;
  const column = ((x + extent) / (2 * extent)) * resolution - 0.5;
  const row = ((z + extent) / (2 * extent)) * resolution - 0.5;
  if (column < 0 || row < 0 || column >= resolution - 1 || row >= resolution - 1) {
    return beyond(x, z);
  }
  const x0 = Math.floor(column);
  const z0 = Math.floor(row);
  const u = column - x0;
  const v = row - z0;
  const at = (dx: number, dz: number): number =>
    data[((z0 + dz) * resolution + x0 + dx) * CHANNELS];
  return (
    (at(0, 0) * (1 - u) + at(1, 0) * u) * (1 - v) + (at(0, 1) * (1 - u) + at(1, 1) * u) * v
  );
}
