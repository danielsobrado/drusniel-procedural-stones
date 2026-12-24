/** Weight of the constant and of the linear spherical harmonics. */
export const SH0 = 0.28209479177387814;
export const SH1 = 0.4886025119029199;

/** Numbers per splat in each array of a cloud. */
const WIDTHS = { position: 3, scale: 3, rotation: 4, opacity: 1, color: 3 } as const;
const SH1_WIDTH = 9;

/**
 * Gaussian splats in one space with y up. Colours are as shown on screen (sRGB), so a
 * cloud carries the light it was made in.
 */
export interface SplatCloud {
  readonly count: number;
  readonly position: Float32Array;
  /** Spread along the splat's own axes, in metres. */
  readonly scale: Float32Array;
  /** Unit quaternions, x y z w. */
  readonly rotation: Float32Array;
  /** 0 to 1. */
  readonly opacity: Float32Array;
  /** Colour seen on average from all sides. */
  readonly color: Float32Array;
  /** How the colour changes with the view: red, green, blue for each of the three linear harmonics. */
  readonly sh1: Float32Array | null;
}

export function createCloud(count: number, shiny = false): SplatCloud {
  return {
    count,
    position: new Float32Array(count * WIDTHS.position),
    scale: new Float32Array(count * WIDTHS.scale),
    rotation: new Float32Array(count * WIDTHS.rotation),
    opacity: new Float32Array(count),
    color: new Float32Array(count * WIDTHS.color),
    sh1: shiny ? new Float32Array(count * SH1_WIDTH) : null
  };
}

type Copy = (source: Float32Array, target: Float32Array, width: number) => void;

function copyAll(source: SplatCloud, target: SplatCloud, copy: Copy): void {
  for (const [name, width] of Object.entries(WIDTHS)) {
    copy(source[name as keyof typeof WIDTHS], target[name as keyof typeof WIDTHS], width);
  }
  if (source.sh1 !== null && target.sh1 !== null) {
    copy(source.sh1, target.sh1, SH1_WIDTH);
  }
}

/** The splats at these places, in this order. */
export function pickSplats(cloud: SplatCloud, places: ArrayLike<number>): SplatCloud {
  const picked = createCloud(places.length, cloud.sh1 !== null);
  copyAll(cloud, picked, (source, target, width) => {
    for (let index = 0; index < places.length; index += 1) {
      const from = places[index] * width;
      for (let part = 0; part < width; part += 1) {
        target[index * width + part] = source[from + part];
      }
    }
  });
  return picked;
}

/** Places of the splats whose centre passes a test. */
export function placesWhere(cloud: SplatCloud, test: (x: number, y: number, z: number, index: number) => boolean): Uint32Array {
  const places = new Uint32Array(cloud.count);
  let found = 0;
  for (let index = 0; index < cloud.count; index += 1) {
    if (test(cloud.position[index * 3], cloud.position[index * 3 + 1], cloud.position[index * 3 + 2], index)) {
      places[found] = index;
      found += 1;
    }
  }
  return places.slice(0, found);
}

export function joinClouds(clouds: readonly SplatCloud[]): SplatCloud {
  const count = clouds.reduce((sum, cloud) => sum + cloud.count, 0);
  const joined = createCloud(count, clouds.some(({ sh1 }) => sh1 !== null));
  let start = 0;
  for (const cloud of clouds) {
    copyAll(cloud, joined, (source, target, width) => target.set(source, start * width));
    start += cloud.count;
  }
  return joined;
}

/**
 * Half a turn about the x axis: from y up to the y down of most trained scans, or back.
 */
export function turnedOver(cloud: SplatCloud): SplatCloud {
  const turned = pickSplats(cloud, Uint32Array.from({ length: cloud.count }, (_, index) => index));
  const { position, rotation, sh1 } = turned;
  for (let index = 0; index < cloud.count; index += 1) {
    position[index * 3 + 1] *= -1;
    position[index * 3 + 2] *= -1;
    const at = index * 4;
    const [x, y, z, w] = rotation.subarray(at, at + 4);
    rotation.set([w, -z, y, -x], at);
    if (sh1 !== null) {
      for (let part = 0; part < 6; part += 1) {
        // The harmonics that follow y and z; the one that follows x stays.
        sh1[index * 9 + part] *= -1;
      }
    }
  }
  return turned;
}

export interface Bounds {
  readonly min: readonly [number, number, number];
  readonly max: readonly [number, number, number];
}

/** Box round the centres; `trim` leaves out that share of strays at every side. */
export function cloudBounds({ count, position }: SplatCloud, trim = 0): Bounds {
  const sides = [0, 1, 2].map((axis) => {
    const step = trim > 0 ? Math.max(1, Math.floor(count / 50_000)) : 1;
    if (trim === 0) {
      let [least, most] = [Infinity, -Infinity];
      for (let index = 0; index < count; index += 1) {
        const value = position[index * 3 + axis];
        least = Math.min(least, value);
        most = Math.max(most, value);
      }
      return [least, most];
    }
    const values = new Float32Array(Math.ceil(count / step));
    for (let index = 0; index < values.length; index += 1) {
      values[index] = position[index * step * 3 + axis];
    }
    values.sort();
    const cut = Math.floor((values.length - 1) * trim);
    return [values[cut], values[values.length - 1 - cut]];
  });
  const side = (end: number): [number, number, number] => [sides[0][end], sides[1][end], sides[2][end]];
  return { min: side(0), max: side(1) };
}

/**
 * A lighter cloud: the first splats, grown to close the gaps. Clouds made here are in an
 * order in which every beginning is spread evenly.
 */
export function thinnedCloud(cloud: SplatCloud, count: number): SplatCloud {
  if (count >= cloud.count) {
    return cloud;
  }
  const thin = pickSplats(cloud, Uint32Array.from({ length: count }, (_, index) => index));
  const growth = Math.sqrt(cloud.count / count);
  for (let at = 0; at < thin.scale.length; at += 1) {
    thin.scale[at] *= growth;
  }
  return thin;
}
