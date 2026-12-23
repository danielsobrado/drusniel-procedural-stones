import type { Vector3 } from './ConvexCut';
import type { RockBody, SurfaceSample } from './RockBody';

type Triangle = readonly [number, number, number];

const MAXIMUM_VERTICES = 60000;
const CROSSING_STEPS = 5;
const ON_LINE = 1e-7;

/** A triangle mesh over a star-shaped body that can be refined and cut along lines. */
export class AdaptiveSurface {
  readonly samples: SurfaceSample[] = [];
  triangles: Triangle[] = [];

  constructor(private readonly body: RockBody, centre: Vector3, size: Vector3) {
    const golden = (1 + Math.sqrt(5)) / 2;
    const corners: Vector3[] = [
      [-1, golden, 0], [1, golden, 0], [-1, -golden, 0], [1, -golden, 0],
      [0, -1, golden], [0, 1, golden], [0, -1, -golden], [0, 1, -golden],
      [golden, 0, -1], [golden, 0, 1], [-golden, 0, -1], [-golden, 0, 1]
    ];
    for (const [x, y, z] of corners) {
      this.samples.push(
        body.project([centre[0] + x * size[0], centre[1] + y * size[1], centre[2] + z * size[2]])
      );
    }
    this.triangles = [
      [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
      [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
      [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
      [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]
    ];
  }

  private lengthBetween(a: number, b: number): number {
    const from = this.samples[a].point;
    const to = this.samples[b].point;
    return Math.hypot(from[0] - to[0], from[1] - to[1], from[2] - to[2]);
  }

  private insert(a: number, b: number, share: number): number {
    const from = this.samples[a].point;
    const to = this.samples[b].point;
    this.samples.push(
      this.body.project([
        from[0] + (to[0] - from[0]) * share,
        from[1] + (to[1] - from[1]) * share,
        from[2] + (to[2] - from[2]) * share
      ])
    );
    return this.samples.length - 1;
  }

  /** Halve every edge longer than wanted, together with the longest edge beside it. */
  refine(
    wantedLength: (from: SurfaceSample, to: SurfaceSample) => number,
    passes: number
  ): void {
    for (let pass = 0; pass < passes && this.samples.length < MAXIMUM_VERTICES / 3; pass += 1) {
      const middles = new Map<number, number>();
      const checked = new Map<number, boolean>();
      const isLong = (a: number, b: number): boolean => {
        const key = edgeKey(a, b);
        let long = checked.get(key);
        if (long === undefined) {
          long = this.lengthBetween(a, b) > wantedLength(this.samples[a], this.samples[b]);
          checked.set(key, long);
        }
        return long;
      };
      const marked = new Set<number>();
      for (const [a, b, c] of this.triangles) {
        for (const [from, to] of [[a, b], [b, c], [c, a]]) {
          if (isLong(from, to)) {
            marked.add(edgeKey(from, to));
          }
        }
      }
      if (marked.size === 0) {
        return;
      }
      let grown = true;
      while (grown) {
        grown = false;
        for (const [a, b, c] of this.triangles) {
          const keys = [edgeKey(a, b), edgeKey(b, c), edgeKey(c, a)];
          if (!keys.some((key) => marked.has(key))) {
            continue;
          }
          const lengths = [this.lengthBetween(a, b), this.lengthBetween(b, c), this.lengthBetween(c, a)];
          const longest = keys[lengths.indexOf(Math.max(...lengths))];
          if (!marked.has(longest)) {
            marked.add(longest);
            grown = true;
          }
        }
      }
      const middleOf = (a: number, b: number): number | undefined => {
        const key = edgeKey(a, b);
        if (!marked.has(key)) {
          return undefined;
        }
        let middle = middles.get(key);
        if (middle === undefined) {
          middle = this.insert(a, b, 0.5);
          middles.set(key, middle);
        }
        return middle;
      };
      this.triangles = this.triangles.flatMap((triangle) => this.divide(triangle, middleOf));
    }
  }

  private divide(
    [a, b, c]: Triangle,
    middleOf: (a: number, b: number) => number | undefined
  ): Triangle[] {
    const [ab, bc, ca] = [middleOf(a, b), middleOf(b, c), middleOf(c, a)];
    if (ab !== undefined && bc !== undefined && ca !== undefined) {
      return [[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]];
    }
    // Turn the triangle until its first edge is divided and its last one is whole.
    if (ab === undefined || ca !== undefined) {
      if (ab === undefined && bc === undefined && ca === undefined) {
        return [[a, b, c]];
      }
      return this.divide([b, c, a], middleOf);
    }
    if (bc === undefined) {
      return [[a, ab, c], [ab, b, c]];
    }
    const quad: Triangle[] =
      this.lengthBetween(a, bc) < this.lengthBetween(ab, c)
        ? [[a, ab, bc], [a, bc, c]]
        : [[a, ab, c], [ab, bc, c]];
    return [[ab, b, bc], ...quad];
  }

  /** Add vertices where a line crosses the mesh, wherever that line is active. */
  cut(line: (sample: SurfaceSample) => number, isActive: (sample: SurfaceSample) => boolean): void {
    const values: number[] = [];
    const active: boolean[] = [];
    const valueAt = (index: number): number => {
      if (values[index] === undefined) {
        const value = line(this.samples[index]);
        values[index] = Math.abs(value) < ON_LINE ? 0 : value;
        active[index] = isActive(this.samples[index]);
      }
      return values[index];
    };
    const crossings = new Map<number, number>();
    const crossingOf = (a: number, b: number): number | undefined => {
      if (valueAt(a) * valueAt(b) >= 0 || !(active[a] || active[b])) {
        return undefined;
      }
      const key = edgeKey(a, b);
      let crossing = crossings.get(key);
      if (crossing === undefined) {
        if (this.samples.length >= MAXIMUM_VERTICES) {
          return undefined;
        }
        const [low, high] = a < b ? [a, b] : [b, a];
        crossing = this.crossing(low, high, valueAt(low), valueAt(high), line);
        crossings.set(key, crossing);
        values[crossing] = 0;
        active[crossing] = true;
      }
      return crossing;
    };
    this.triangles = this.triangles.flatMap((triangle) => this.divide(triangle, crossingOf));
  }

  private crossing(
    a: number,
    b: number,
    valueA: number,
    valueB: number,
    line: (sample: SurfaceSample) => number
  ): number {
    const from = this.samples[a].point;
    const to = this.samples[b].point;
    let [low, high, lowValue, highValue] = [0, 1, valueA, valueB];
    let share = 0.5;
    let sample = this.samples[a];
    for (let step = 0; step < CROSSING_STEPS; step += 1) {
      share = low + ((high - low) * lowValue) / (lowValue - highValue);
      sample = this.body.project([
        from[0] + (to[0] - from[0]) * share,
        from[1] + (to[1] - from[1]) * share,
        from[2] + (to[2] - from[2]) * share
      ]);
      const value = line(sample);
      if (Math.abs(value) < 1e-5) {
        break;
      }
      if (value * lowValue > 0) {
        [low, lowValue] = [share, value];
      } else {
        [high, highValue] = [share, value];
      }
    }
    this.samples.push(sample);
    return this.samples.length - 1;
  }
}

function edgeKey(a: number, b: number): number {
  return a < b ? a * 1048576 + b : b * 1048576 + a;
}
