import { SH0, SH1 } from './SplatCloud';

/** A picture of the scene with the distance of every pixel. */
export interface CapturedView {
  readonly width: number;
  readonly height: number;
  readonly eye: readonly [number, number, number];
  /** World to clip space, column by column. */
  readonly matrix: ArrayLike<number>;
  /** Pixels that one metre covers at a distance of one metre. */
  readonly focal: number;
  /** Red, green, blue and one more as shown on screen, bottom row first. */
  readonly color: Uint8Array;
  /** Metres along the view, bottom row first. */
  readonly depth: Float32Array;
}

export interface SurfacePoints {
  readonly count: number;
  readonly position: Float32Array;
  readonly normal: Float32Array;
  readonly spacing: Float32Array;
}

/** Flattest angle at which a surface still gives its colour, as a cosine. */
const LEAST_FACING = 0.12;
/** Finer than this many pixels to a splat gains nothing. */
const ENOUGH_PIXELS = 2;
/** Pull of the linear harmonics towards none, against noise and views from one side only. */
const RESTRAINT = 0.35;
const MOST_SHINE = 0.35;

export interface Visibility {
  /** Pixels to a splat's spacing, seen as from the front; 0 when out of sight. */
  readonly sharpness: number;
  readonly facing: number;
  readonly x: number;
  readonly y: number;
}

const HIDDEN: Visibility = { sharpness: 0, facing: 0, x: 0, y: 0 };

/** Where and how well a view sees a point of the surface. */
export function seenIn(view: CapturedView, points: SurfacePoints, index: number): Visibility {
  const at = index * 3;
  const [x, y, z] = [points.position[at], points.position[at + 1], points.position[at + 2]];
  const m = view.matrix;
  const w = m[3] * x + m[7] * y + m[11] * z + m[15];
  if (w <= 0) {
    return HIDDEN;
  }
  const px = ((m[0] * x + m[4] * y + m[8] * z + m[12]) / w / 2 + 0.5) * view.width - 0.5;
  const py = ((m[1] * x + m[5] * y + m[9] * z + m[13]) / w / 2 + 0.5) * view.height - 0.5;
  const column = Math.round(px);
  const row = Math.round(py);
  if (column < 1 || row < 1 || column > view.width - 2 || row > view.height - 2) {
    return HIDDEN;
  }
  const [dx, dy, dz] = [view.eye[0] - x, view.eye[1] - y, view.eye[2] - z];
  const distance = Math.hypot(dx, dy, dz);
  const facing = (dx * points.normal[at] + dy * points.normal[at + 1] + dz * points.normal[at + 2]) / distance;
  if (facing < LEAST_FACING) {
    return HIDDEN;
  }
  const pixel = w / view.focal;
  const slack = points.spacing[index] * 0.6 + (pixel * 1.5) / facing;
  const { depth, width } = view;
  const middle = row * width + column;
  if (Math.abs(depth[middle] - w) > slack) {
    return HIDDEN;
  }
  // Pixels at the edge of something nearer hold some of its colour.
  if (Math.min(depth[middle - 1], depth[middle + 1], depth[middle - width], depth[middle + width]) < w - slack * 2) {
    return HIDDEN;
  }
  return { sharpness: points.spacing[index] / pixel, facing, x: px, y: py };
}

/** Colours of splats, put together view by view. */
export class ColourGather {
  /** Weight, direction, its products, and colour alone and times direction. */
  private readonly sums: Float32Array;
  private readonly width: number;

  public constructor(
    private readonly points: SurfacePoints,
    private readonly shine: boolean,
    /** Views from about here count more, by this much; for clear rock, which looks different from every side. */
    private readonly favourite: { readonly eye: readonly [number, number, number]; readonly weight: number } | null = null
  ) {
    this.width = shine ? 22 : 4;
    this.sums = new Float32Array(points.count * this.width);
  }

  public add(view: CapturedView): void {
    const { points, sums, width, shine } = this;
    const { color } = view;
    for (let index = 0; index < points.count; index += 1) {
      const { sharpness, facing, x, y } = seenIn(view, points, index);
      if (sharpness <= 0) {
        continue;
      }
      const left = Math.floor(x);
      const low = Math.floor(y);
      const [fx, fy] = [x - left, y - low];
      const corner = (low * view.width + left) * 4;
      const above = corner + view.width * 4;
      const shown = (channel: number): number =>
        ((color[corner + channel] * (1 - fx) + color[corner + 4 + channel] * fx) * (1 - fy) +
          (color[above + channel] * (1 - fx) + color[above + 4 + channel] * fx) * fy) / 255;
      const clear = Math.min(ENOUGH_PIXELS, sharpness);
      const weight = facing * clear * clear * clear * this.favour(index, view);
      const at = index * width;
      const [r, g, b] = [shown(0), shown(1), shown(2)];
      sums[at] += weight;
      sums[at + 1] += weight * r;
      sums[at + 2] += weight * g;
      sums[at + 3] += weight * b;
      if (shine) {
        const place = index * 3;
        const [dx, dy, dz] = [points.position[place] - view.eye[0], points.position[place + 1] - view.eye[1], points.position[place + 2] - view.eye[2]];
        const length = Math.hypot(dx, dy, dz);
        // The three linear harmonics of the way from the eye to the splat.
        const basis = [(-SH1 * dy) / length, (SH1 * dz) / length, (-SH1 * dx) / length];
        let next = at + 4;
        for (let row = 0; row < 3; row += 1) {
          sums[next] += weight * basis[row];
          sums[next + 1] += weight * basis[row] * r;
          sums[next + 2] += weight * basis[row] * g;
          sums[next + 3] += weight * basis[row] * b;
          next += 4;
        }
        for (let row = 0; row < 3; row += 1) {
          for (let column = row; column < 3; column += 1) {
            sums[next] += weight * basis[row] * basis[column];
            next += 1;
          }
        }
      }
    }
  }

  private favour(index: number, { eye }: CapturedView): number {
    if (this.favourite === null) {
      return 1;
    }
    const [liked, own] = [this.favourite.eye, eye].map((from) => {
      const way = from.map((value, axis) => value - this.points.position[index * 3 + axis]);
      const length = Math.hypot(...way) || 1;
      return way.map((value) => value / length);
    });
    return Math.exp(this.favourite.weight * (liked[0] * own[0] + liked[1] * own[1] + liked[2] * own[2] - 1));
  }

  /** Colours and shine; `seen` is 0 for splats that no view saw. */
  public finish(): { readonly color: Float32Array; readonly sh1: Float32Array | null; readonly seen: Uint8Array } {
    const { points, sums, width, shine } = this;
    const color = new Float32Array(points.count * 3);
    const sh1 = shine ? new Float32Array(points.count * 9) : null;
    const seen = new Uint8Array(points.count);
    for (let index = 0; index < points.count; index += 1) {
      const at = index * width;
      const weight = sums[at];
      if (weight <= 1e-6) {
        continue;
      }
      seen[index] = 1;
      const mean = [sums[at + 1] / weight, sums[at + 2] / weight, sums[at + 3] / weight];
      color.set(mean, index * 3);
      if (sh1 !== null) {
        const middle = [0, 1, 2].map((row) => sums[at + 4 + row * 4] / weight);
        const spread = (place: number, row: number, column: number): number => sums[at + 16 + place] / weight - middle[row] * middle[column];
        const pull = RESTRAINT * SH1 * SH1 * 0.33;
        const [a, b, c, d, e, f] = [spread(0, 0, 0) + pull, spread(1, 0, 1), spread(2, 0, 2), spread(3, 1, 1) + pull, spread(4, 1, 2), spread(5, 2, 2) + pull];
        const [aa, ab, ac] = [d * f - e * e, c * e - b * f, b * e - c * d];
        const determinant = a * aa + b * ab + c * ac;
        if (determinant > 1e-12) {
          const inverse = [[aa, ab, ac], [ab, a * f - c * c, b * c - a * e], [ac, b * c - a * e, a * d - b * b]];
          for (let channel = 0; channel < 3; channel += 1) {
            const right = [0, 1, 2].map((row) => sums[at + 5 + row * 4 + channel] / weight - middle[row] * mean[channel]);
            for (let row = 0; row < 3; row += 1) {
              const value = (inverse[row][0] * right[0] + inverse[row][1] * right[1] + inverse[row][2] * right[2]) / determinant;
              const kept = Math.max(-MOST_SHINE, Math.min(MOST_SHINE, value));
              sh1[index * 9 + row * 3 + channel] = kept;
              color[index * 3 + channel] -= kept * middle[row];
            }
          }
        }
      }
    }
    return { color, sh1, seen };
  }
}

/** Colour of a splat for a way of looking, from the eye towards it. */
export function colourSeen(color: ArrayLike<number>, sh1: ArrayLike<number>, [x, y, z]: readonly number[]): [number, number, number] {
  return [0, 1, 2].map((channel) => color[channel] - SH1 * y * sh1[channel] + SH1 * z * sh1[3 + channel] - SH1 * x * sh1[6 + channel]) as [number, number, number];
}

/** The same colour as the constant harmonic that files hold. */
export const constantOf = (value: number): number => (value - 0.5) / SH0;
