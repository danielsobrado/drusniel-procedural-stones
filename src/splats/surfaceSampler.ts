/** Triangles in one space; normals point out of the rock. */
export interface SplatSurface {
  readonly position: Float32Array;
  readonly normal: Float32Array;
  readonly index: Uint32Array;
}

export interface SurfaceSamples {
  readonly count: number;
  readonly position: Float32Array;
  readonly normal: Float32Array;
  /** Distance to neighbours that the density aims at, in metres. */
  readonly spacing: Float32Array;
  /** Triangle that each point lies on. */
  readonly triangle: Uint32Array;
}

export interface SamplerOptions {
  readonly count: number;
  /** How much denser sharply bent places are than flat ones; 0 spreads evenly. */
  readonly detail: number;
  /** Wanted density at a place relative to the rest, such as 0 where nobody can look. */
  readonly density?: (x: number, y: number, z: number) => number;
}

/** Candidates per wanted sample: more of them spread more evenly. */
const CANDIDATES = 3;
/** Share of the area that discs of this kind cover when no more fit in. */
const PACKING = 0.62;
/** Most that detail and place together may raise the density over the thinnest part. */
const DENSITY_RANGE = 8;
const LEAST_DENSITY = 0.02;
const GOLDEN = 0.6180339887498949;
/** The two numbers of the plane's most even sequence. */
const EVEN = [0.7548776662466927, 0.5698402909980532] as const;

function greatestDivisor(a: number, b: number): number {
  return b === 0 ? a : greatestDivisor(b, a % b);
}

/** A step through 0…count-1 that visits every place once and spreads each beginning evenly. */
export function evenStride(count: number): number {
  let stride = Math.max(1, Math.round(count * GOLDEN));
  while (greatestDivisor(stride, count) !== 1) {
    stride += 1;
  }
  return stride;
}

/** Points in a grid of cells, found by where they are. */
export class PointGrid {
  private readonly heads: Int32Array;
  private readonly next: Int32Array;
  private readonly mask: number;

  public constructor(private readonly points: Float32Array, private readonly cell: number, most = points.length / 3) {
    const size = 2 ** Math.ceil(Math.log2(Math.max(16, most)));
    this.heads = new Int32Array(size).fill(-1);
    this.next = new Int32Array(Math.max(1, most));
    this.mask = size - 1;
  }

  public add(index: number): void {
    const { points, cell } = this;
    const slot = this.slot(Math.floor(points[index * 3] / cell), Math.floor(points[index * 3 + 1] / cell), Math.floor(points[index * 3 + 2] / cell));
    this.next[index] = this.heads[slot];
    this.heads[slot] = index;
  }

  public addAll(): this {
    for (let index = 0; index < this.points.length / 3; index += 1) {
      this.add(index);
    }
    return this;
  }

  /**
   * Visit points within a reach of a place; a visitor that returns true ends the search.
   * Returns whether one did.
   */
  public near(x: number, y: number, z: number, reach: number, visit: (index: number, squared: number) => boolean | void): boolean {
    const { points, cell, heads, next } = this;
    const most = reach * reach;
    const [x0, y0, z0] = [Math.floor((x - reach) / cell), Math.floor((y - reach) / cell), Math.floor((z - reach) / cell)];
    const [x1, y1, z1] = [Math.floor((x + reach) / cell), Math.floor((y + reach) / cell), Math.floor((z + reach) / cell)];
    for (let cx = x0; cx <= x1; cx += 1) {
      for (let cy = y0; cy <= y1; cy += 1) {
        for (let cz = z0; cz <= z1; cz += 1) {
          for (let index = heads[this.slot(cx, cy, cz)]; index >= 0; index = next[index]) {
            const at = index * 3;
            const dx = points[at] - x;
            const dy = points[at + 1] - y;
            const dz = points[at + 2] - z;
            const squared = dx * dx + dy * dy + dz * dz;
            // Cells may share a slot, so a point is taken only in the cell that it is in.
            if (squared <= most && Math.floor(points[at] / cell) === cx && Math.floor(points[at + 1] / cell) === cy && Math.floor(points[at + 2] / cell) === cz && visit(index, squared) === true) {
              return true;
            }
          }
        }
      }
    }
    return false;
  }

  private slot(x: number, y: number, z: number): number {
    return (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & this.mask;
  }
}

/**
 * The same surface with no edge longer than this, so that what is asked of a triangle's
 * middle holds for all of it, and the triangle that each part comes from. Corners between triangles need not meet, as points are only sampled.
 */
export function splitSurface({ position, normal, index }: SplatSurface, longest: number): SplatSurface & { readonly parent: Uint32Array } {
  const parent: number[] = [];
  const points = Array.from(position);
  const normals = Array.from(normal);
  const faces: number[] = [];
  const middles = new Map<number, number>();
  const room = 2 ** 26;
  const between = (a: number, b: number): number => {
    const key = Math.min(a, b) * room + Math.max(a, b);
    let middle = middles.get(key);
    if (middle === undefined) {
      middle = points.length / 3;
      middles.set(key, middle);
      const way = [0, 1, 2].map((axis) => normals[a * 3 + axis] + normals[b * 3 + axis]);
      const length = Math.hypot(...way) || 1;
      for (let axis = 0; axis < 3; axis += 1) {
        points.push((points[a * 3 + axis] + points[b * 3 + axis]) / 2);
        normals.push(way[axis] / length);
      }
    }
    return middle;
  };
  const span = (a: number, b: number): number => Math.hypot(points[a * 3] - points[b * 3], points[a * 3 + 1] - points[b * 3 + 1], points[a * 3 + 2] - points[b * 3 + 2]);
  const waiting: number[] = [];
  for (let at = 0; at < index.length; at += 3) {
    waiting.push(index[at], index[at + 1], index[at + 2]);
    while (waiting.length > 0) {
      const [c, b, a] = [waiting.pop() as number, waiting.pop() as number, waiting.pop() as number];
      const [ab, bc, ca] = [span(a, b), span(b, c), span(c, a)];
      if (Math.max(ab, bc, ca) <= longest) {
        faces.push(a, b, c);
        parent.push(at / 3);
      } else if (ab >= bc && ab >= ca) {
        const m = between(a, b);
        waiting.push(a, m, c, m, b, c);
      } else if (bc >= ca) {
        const m = between(b, c);
        waiting.push(b, m, a, m, c, a);
      } else {
        const m = between(c, a);
        waiting.push(c, m, b, m, a, b);
      }
    }
  }
  return { position: Float32Array.from(points), normal: Float32Array.from(normals), index: Uint32Array.from(faces), parent: Uint32Array.from(parent) };
}

interface Weighed {
  /** Running sum of the weights up to and with each triangle. */
  readonly sums: Float64Array;
  /** Density of each triangle relative to the others. */
  readonly density: Float32Array;
}

function weigh({ position, normal, index }: SplatSurface, { detail, density, count }: SamplerOptions): Weighed {
  const triangles = index.length / 3;
  const sums = new Float64Array(triangles);
  const densities = new Float32Array(triangles);
  const areas = new Float32Array(triangles);
  const bends = new Float32Array(triangles);
  let area = 0;
  for (let triangle = 0; triangle < triangles; triangle += 1) {
    const [a, b, c] = [index[triangle * 3] * 3, index[triangle * 3 + 1] * 3, index[triangle * 3 + 2] * 3];
    const side = (from: number, to: number, axis: number): number => position[to + axis] - position[from + axis];
    const [ux, uy, uz] = [side(a, b, 0), side(a, b, 1), side(a, b, 2)];
    const [vx, vy, vz] = [side(a, c, 0), side(a, c, 1), side(a, c, 2)];
    areas[triangle] = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
    area += areas[triangle];
    const turn = (from: number, to: number, length: number): number =>
      length > 0 ? Math.hypot(normal[to] - normal[from], normal[to + 1] - normal[from + 1], normal[to + 2] - normal[from + 2]) / length : 0;
    bends[triangle] = Math.max(turn(a, b, Math.hypot(ux, uy, uz)), turn(a, c, Math.hypot(vx, vy, vz)), turn(b, c, Math.hypot(vx - ux, vy - uy, vz - uz)));
  }
  const spacing = Math.sqrt(area / Math.max(1, count));
  let sum = 0;
  for (let triangle = 0; triangle < triangles; triangle += 1) {
    const middle = (axis: number): number =>
      (position[index[triangle * 3] * 3 + axis] + position[index[triangle * 3 + 1] * 3 + axis] + position[index[triangle * 3 + 2] * 3 + axis]) / 3;
    const bent = Math.min(1, bends[triangle] * spacing * 1.5);
    const wanted = density?.(middle(0), middle(1), middle(2)) ?? 1;
    densities[triangle] = wanted <= 0 ? 0 : Math.max(LEAST_DENSITY, wanted) * (1 + detail * bent * bent);
    sum += areas[triangle] * densities[triangle];
    sums[triangle] = sum;
  }
  return { sums, density: densities };
}

/**
 * Spread points over a surface so that none stand close together and none are missing.
 * The same surface and options give the same points; every beginning of the list is
 * itself spread evenly.
 */
export function sampleSurface(surface: SplatSurface, options: SamplerOptions, onProgress?: (share: number) => void): SurfaceSamples {
  const { position, normal, index } = surface;
  const { count } = options;
  const { sums, density } = weigh(surface, options);
  const whole = sums.at(-1) ?? 0;
  if (whole <= 0 || count <= 0) {
    return { count: 0, position: new Float32Array(), normal: new Float32Array(), spacing: new Float32Array(), triangle: new Uint32Array() };
  }
  const perUnit = count / whole;
  const candidates = Math.ceil(count * CANDIDATES);
  const points = new Float32Array(candidates * 3);
  const owner = new Uint32Array(candidates);
  const corners = new Float32Array(candidates * 2);
  let triangle = 0;
  let last = -1;
  let inside = 0;
  let thinnest = Infinity;
  let densest = 0;
  for (let candidate = 0; candidate < candidates; candidate += 1) {
    const target = ((candidate + 0.5) / candidates) * whole;
    while (sums[triangle] < target && triangle < sums.length - 1) {
      triangle += 1;
    }
    inside = triangle === last ? inside + 1 : 0;
    last = triangle;
    // Neighbouring triangles start their sequences at different places.
    const start = triangle * GOLDEN;
    let u = (start + 0.5 + inside * EVEN[0]) % 1;
    let v = (start * GOLDEN + 0.5 + inside * EVEN[1]) % 1;
    if (u + v > 1) {
      [u, v] = [1 - u, 1 - v];
    }
    corners[candidate * 2] = u;
    corners[candidate * 2 + 1] = v;
    owner[candidate] = triangle;
    const [a, b, c] = [index[triangle * 3] * 3, index[triangle * 3 + 1] * 3, index[triangle * 3 + 2] * 3];
    for (let axis = 0; axis < 3; axis += 1) {
      points[candidate * 3 + axis] = position[a + axis] * (1 - u - v) + position[b + axis] * u + position[c + axis] * v;
    }
    thinnest = Math.min(thinnest, density[triangle]);
    densest = Math.max(densest, density[triangle]);
  }
  onProgress?.(0.3);
  const spacingOf = (candidate: number): number => 1 / Math.sqrt(perUnit * density[owner[candidate]]);
  const grid = new PointGrid(points, 1 / Math.sqrt(perUnit * Math.max(thinnest, densest / DENSITY_RANGE)), candidates);
  const taken = new Uint8Array(candidates);
  const chosen = new Uint32Array(count);
  const stride = evenStride(candidates);
  let found = 0;
  // Room for everyone first; then the gaps are filled until the wanted number is there.
  for (const reach of [1, 0.82, 0.66, 0.45, 0]) {
    let place = 0;
    for (let turn = 0; turn < candidates && found < count; turn += 1) {
      place = (place + stride) % candidates;
      if (taken[place] === 1) {
        continue;
      }
      const room = spacingOf(place) * Math.sqrt(PACKING * 1.1547) * reach;
      const at = place * 3;
      if (reach === 0 || !grid.near(points[at], points[at + 1], points[at + 2], room, () => true)) {
        taken[place] = 1;
        chosen[found] = place;
        found += 1;
        grid.add(place);
      }
      if (turn % 65536 === 0) {
        onProgress?.(0.3 + 0.65 * Math.min(1, found / count));
      }
    }
  }
  const samples: SurfaceSamples = { count: found, position: new Float32Array(found * 3), normal: new Float32Array(found * 3), spacing: new Float32Array(found), triangle: new Uint32Array(found) };
  for (let sample = 0; sample < found; sample += 1) {
    const candidate = chosen[sample];
    const [u, v] = [corners[candidate * 2], corners[candidate * 2 + 1]];
    const from = owner[candidate] * 3;
    const [a, b, c] = [index[from] * 3, index[from + 1] * 3, index[from + 2] * 3];
    let length = 0;
    for (let axis = 0; axis < 3; axis += 1) {
      samples.position[sample * 3 + axis] = points[candidate * 3 + axis];
      const value = normal[a + axis] * (1 - u - v) + normal[b + axis] * u + normal[c + axis] * v;
      samples.normal[sample * 3 + axis] = value;
      length += value * value;
    }
    length = Math.sqrt(length) || 1;
    for (let axis = 0; axis < 3; axis += 1) {
      samples.normal[sample * 3 + axis] /= length;
    }
    samples.spacing[sample] = spacingOf(candidate);
    samples.triangle[sample] = owner[candidate];
  }
  onProgress?.(1);
  return samples;
}
