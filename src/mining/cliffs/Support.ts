import { CLIFF_CONFIG } from '../../config/cliffConfig';
import { fieldNoise } from '../../world/stones/formation/FieldNoise';
import type { Point } from '../MiningTypes';
import type { Cutter } from './LatticeSolid';
import { raise } from '../../world/raise';

/** A part of a formation that nothing holds up any more; plain JSON. */
export interface Fall {
  /** A point inside every loose part. */
  readonly seeds: readonly Point[];
  /** The slice it broke off at, if it hung on a neck: an axis and a place along it. */
  readonly neck?: { readonly axis: 0 | 1 | 2; readonly at: number; readonly point: Point };
}

const GRAVITY = 9.81;
/** Slender sections are weighed wherever they are, broad ones only beside a cut; in cells. */
const SLENDER = 26;
/** Samples along each side of a cell that a cut passes through. */
const SAMPLES = 2;
const SKIN = 0.16;
/** Steps out from a surface that tell how closed in it is, and the ways they go. */
const LOOK = 7;
const WAYS: readonly Point[] = Array.from({ length: 22 }, (_, index) => {
  const y = 1 - ((index + 0.5) / 22) * 2;
  const turn = index * Math.PI * (3 - Math.sqrt(5));
  const level = Math.sqrt(1 - y * y);
  return [Math.cos(turn) * level, y, Math.sin(turn) * level];
});

interface Section {
  readonly cells: readonly number[];
  readonly axis: 0 | 1 | 2;
  readonly slice: number;
}

interface Load {
  /** Pressure on the section in kilopascals. */
  readonly pressure: number;
  readonly borne: readonly number[];
}

/**
 * A formation as coarse cells, to tell what still stands. Nothing is judged by what it is
 * but by what has changed: a section fails if it bears too much and much more than it did.
 */
export class Support {
  public readonly cell: number;
  private readonly min: Point;
  private readonly count: Point;
  private readonly solid: Uint8Array;
  private readonly before: Uint8Array;
  /** Rock that the cells never joined to the ground; it is taken to be held. */
  private readonly held: Uint8Array;
  private readonly former = new Map<number, number>();

  public constructor(
    bounds: { readonly min: Point; readonly max: Point },
    private readonly distance: (x: number, y: number, z: number) => number,
    private readonly whole: (x: number, y: number, z: number) => number
  ) {
    const { cell, most } = CLIFF_CONFIG.support;
    const size = [0, 1, 2].map((axis) => bounds.max[axis] - (axis === 1 ? 0 : bounds.min[axis]));
    this.cell = Math.max(cell, Math.cbrt((size[0] * size[1] * size[2]) / most));
    this.min = [bounds.min[0], 0, bounds.min[2]];
    this.count = size.map((value) => Math.max(1, Math.ceil(value / this.cell))) as unknown as Point;
    const total = this.count[0] * this.count[1] * this.count[2];
    this.before = new Uint8Array(total);
    for (let index = 0; index < total; index += 1) {
      const [x, y, z] = this.centre(index);
      this.before[index] = whole(x, y, z) < 0 ? 1 : 0;
    }
    this.solid = Uint8Array.from(this.before);
    const reached = this.reach(this.before, undefined);
    this.held = Uint8Array.from(this.before, (value, index) => (value === 1 && reached[index] === 0 ? 1 : 0));
  }

  private place(index: number): Point {
    const [x, y] = this.count;
    return [index % x, Math.floor(index / x) % y, Math.floor(index / (x * y))];
  }

  private centre(index: number): Point {
    const at = this.place(index);
    return [0, 1, 2].map((axis) => this.min[axis] + (at[axis] + 0.5) * this.cell) as unknown as Point;
  }

  private strides(): Point {
    return [1, this.count[0], this.count[0] * this.count[1]];
  }

  private eachIn(min: Point, max: Point, visit: (index: number) => void): void {
    const from = min.map((value, axis) => Math.max(0, Math.floor((value - this.min[axis]) / this.cell)));
    const to = max.map((value, axis) => Math.min(this.count[axis] - 1, Math.floor((value - this.min[axis]) / this.cell)));
    const [, strideY, strideZ] = this.strides();
    for (let z = from[2]; z <= to[2]; z += 1) {
      for (let y = from[1]; y <= to[1]; y += 1) {
        for (let x = from[0]; x <= to[0]; x += 1) {
          visit(x + y * strideY + z * strideZ);
        }
      }
    }
  }

  /** Take note of what a cut has left. */
  public cut({ min, max }: Pick<Cutter, 'min' | 'max'>): void {
    this.eachIn(min, max, (index) => {
      if (this.solid[index] === 0) {
        return;
      }
      const [x, y, z] = this.centre(index);
      let [left, had] = [0, 0];
      for (let sample = 0; sample < raise(SAMPLES, 3); sample += 1) {
        const [dx, dy, dz] = [sample & 1, (sample >> 1) & 1, sample >> 2].map((side) => (side - 0.5) * 0.55 * this.cell);
        const was = this.whole(x + dx, y + dy, z + dz) < 0;
        had += was ? 1 : 0;
        left += was && this.distance(x + dx, y + dy, z + dz) < 0 ? 1 : 0;
      }
      // Rock that only grazes the cell is judged by what it has lost, not by how little it was.
      this.solid[index] = left * 2 > had || (had === 0 && this.distance(x, y, z) < 0) ? 1 : 0;
    });
  }

  /** Cells joined to the ground, without going through some of them. */
  private reach(solid: Uint8Array, without: ReadonlySet<number> | undefined, seeds?: readonly number[]): Uint8Array {
    const { count } = this;
    const [strideX, strideY, strideZ] = this.strides();
    const reached = new Uint8Array(solid.length);
    const waiting: number[] = [];
    const meet = (index: number): void => {
      if (solid[index] === 1 && reached[index] === 0 && without?.has(index) !== true) {
        reached[index] = 1;
        waiting.push(index);
      }
    };
    if (seeds !== undefined) {
      seeds.forEach(meet);
    } else {
      for (let z = 0; z < count[2]; z += 1) {
        for (let x = 0; x < count[0]; x += 1) {
          meet(x + z * strideZ);
        }
      }
    }
    for (let index = waiting.pop(); index !== undefined; index = waiting.pop()) {
      const x = index % count[0];
      const y = Math.floor(index / strideY) % count[1];
      const z = Math.floor(index / strideZ);
      if (x > 0) meet(index - strideX);
      if (x < count[0] - 1) meet(index + strideX);
      if (y > 0) meet(index - strideY);
      if (y < count[1] - 1) meet(index + strideY);
      if (z > 0) meet(index - strideZ);
      if (z < count[2] - 1) meet(index + strideZ);
    }
    return reached;
  }

  private loose(solid: Uint8Array, without: ReadonlySet<number> | undefined): number[] {
    const reached = this.reach(solid, without);
    const found: number[] = [];
    for (let index = 0; index < solid.length; index += 1) {
      if (solid[index] === 1 && reached[index] === 0 && this.held[index] === 0 && without?.has(index) !== true) {
        found.push(index);
      }
    }
    return found;
  }

  /** Connected parts of one slice through the formation. */
  private sections(solid: Uint8Array, axis: 0 | 1 | 2, slice: number): Section[] {
    const [u, v] = [(axis + 1) % 3, (axis + 2) % 3];
    const strides = this.strides();
    const { count } = this;
    const seen = new Set<number>();
    const sections: Section[] = [];
    for (let a = 0; a < count[u]; a += 1) {
      for (let b = 0; b < count[v]; b += 1) {
        const start = slice * strides[axis] + a * strides[u] + b * strides[v];
        if (solid[start] === 0 || seen.has(start)) {
          continue;
        }
        const cells = [start];
        seen.add(start);
        for (let at = 0; at < cells.length; at += 1) {
          const place = this.place(cells[at]);
          for (const [way, step] of [[u, -1], [u, 1], [v, -1], [v, 1]] as const) {
            const next = cells[at] + step * strides[way];
            const to = place[way] + step;
            if (to >= 0 && to < count[way] && solid[next] === 1 && !seen.has(next)) {
              seen.add(next);
              cells.push(next);
            }
          }
        }
        sections.push({ cells, axis, slice });
      }
    }
    return sections;
  }

  /** What a section alone holds up, and how hard that presses on it. */
  private load(solid: Uint8Array, { cells, axis }: Section, density: number): Load {
    const { cell } = this;
    const borne = this.loose(solid, new Set(cells));
    if (borne.length === 0) {
      return { pressure: 0, borne };
    }
    const middle = (list: readonly number[]): Point => {
      const sum = [0, 0, 0];
      for (const index of list) {
        this.centre(index).forEach((value, way) => {
          sum[way] += value / list.length;
        });
      }
      return sum as unknown as Point;
    };
    const [weight, foot] = [middle(borne), middle(cells)];
    const force = borne.length * raise(cell, 3) * density * GRAVITY;
    // Weight beside its foot bends the section about a level axis.
    const way = axis === 1 ? [weight[0] - foot[0], 0, weight[2] - foot[2]] : [0, 1, 0];
    const arm = axis === 1 ? Math.hypot(way[0], way[2]) : Math.abs(weight[axis] - foot[axis]);
    const size = Math.hypot(way[0], way[1], way[2]) || 1;
    let [stiffness, edge] = [0, 0];
    for (const index of cells) {
      const at = this.centre(index);
      const off = ((at[0] - foot[0]) * way[0] + (at[1] - foot[1]) * way[1] + (at[2] - foot[2]) * way[2]) / size;
      stiffness += (off * off + (cell * cell) / 12) * cell * cell;
      edge = Math.max(edge, Math.abs(off) + cell / 2);
    }
    return { pressure: (force / (cells.length * cell * cell) + (force * arm * edge) / stiffness) / 1000, borne };
  }

  /** Pressure on the section that was here before anything was taken out. */
  private formerly({ cells, axis, slice }: Section, density: number): number {
    const at = cells[cells.length >> 1];
    const key = at * 3 + axis;
    let pressure = this.former.get(key);
    if (pressure === undefined) {
      const section = this.sections(this.before, axis, slice).find((other) => other.cells.includes(at));
      pressure = section === undefined ? 0 : this.load(this.before, section, density).pressure;
      this.former.set(key, pressure);
    }
    return pressure;
  }

  /** What comes loose next, if anything; `cuts` are the boxes of everything taken out so far. */
  public next(cuts: readonly Pick<Cutter, 'min' | 'max'>[], density: number, hardness: number): Fall | undefined {
    const { strength, worse, crumb } = CLIFF_CONFIG.support;
    const loose = this.loose(this.solid, undefined);
    if (loose.length > crumb) {
      return { seeds: this.seedsOf(loose) };
    }
    for (const index of loose) {
      this.solid[index] = 0;
    }
    const limit = strength * hardness;
    const beside = (cells: readonly number[]): boolean => {
      const reach = this.cell * 1.5;
      return cells.some((index) => {
        const at = this.centre(index);
        return cuts.some(({ min, max }) => at.every((value, axis) => value > min[axis] - reach && value < max[axis] + reach));
      });
    };
    let worst: { readonly fall: Fall; readonly share: number } | undefined;
    for (const axis of [1, 0, 2] as const) {
      for (let slice = 0; slice < this.count[axis]; slice += 1) {
        for (const section of this.sections(this.solid, axis, slice)) {
          const near = beside(section.cells);
          if (!near && (axis !== 1 || section.cells.length > SLENDER)) {
            continue;
          }
          const { pressure, borne } = this.load(this.solid, section, density);
          const share = pressure / limit;
          if (share > 1 && share > (worst?.share ?? 0) && borne.length > crumb && pressure > worse * this.formerly(section, density)) {
            const at = this.centre(section.cells[0])[axis];
            worst = { share, fall: { seeds: this.seedsOf(borne), neck: { axis, at, point: this.centre(section.cells[0]) } } };
          }
        }
      }
    }
    return worst?.fall;
  }

  private seedsOf(cells: readonly number[]): Point[] {
    const left = new Set(cells);
    const seeds: Point[] = [];
    const inside = new Uint8Array(this.solid.length);
    cells.forEach((index) => {
      inside[index] = 1;
    });
    for (const index of cells) {
      if (left.has(index)) {
        seeds.push(this.centre(index).map((value) => Math.round(value * 1e3) / 1e3) as unknown as Point);
        this.reach(inside, undefined, [index]).forEach((value, other) => {
          if (value === 1) {
            left.delete(other);
          }
        });
      }
    }
    return seeds;
  }

  private indexAt(point: Point): number {
    const at = point.map((value, axis) => Math.min(this.count[axis] - 1, Math.max(0, Math.floor((value - this.min[axis]) / this.cell))));
    const [, strideY, strideZ] = this.strides();
    return at[0] + at[1] * strideY + at[2] * strideZ;
  }

  /** The region that a fall takes out of the formation: all that is nearer to it than to what stays. */
  public regionOf(fall: Fall, seed: number): Cutter & { readonly cells: number } {
    const neck = fall.neck && this.sections(this.solid, fall.neck.axis, this.place(this.indexAt(fall.neck.point))[fall.neck.axis]).find(({ cells }) => cells.includes(this.indexAt(fall.neck!.point)));
    const falling = this.reach(this.solid, neck && new Set(neck.cells), fall.seeds.map((point) => this.indexAt(point)));
    const { count, cell } = this;
    const strides = this.strides();
    const low = [Infinity, Infinity, Infinity];
    const high = [-Infinity, -Infinity, -Infinity];
    let cells = 0;
    falling.forEach((value, index) => {
      if (value === 1) {
        cells += 1;
        this.place(index).forEach((at, axis) => {
          low[axis] = Math.min(low[axis], at);
          high[axis] = Math.max(high[axis], at);
        });
      }
    });
    const edge = 3;
    const size = [0, 1, 2].map((axis) => high[axis] - low[axis] + 1 + edge * 2);
    const total = size[0] * size[1] * size[2];
    /** 1 falls, 2 stays; open air goes with whatever is nearest. */
    const side = new Uint8Array(total);
    const steps = new Float32Array(total);
    const own = [1, size[0], size[0] * size[1]];
    let front: number[] = [];
    for (let index = 0; index < total; index += 1) {
      const at = [index % size[0], Math.floor(index / size[0]) % size[1], Math.floor(index / own[2])].map((value, axis) => value - edge + low[axis]);
      if (at.every((value, axis) => value >= 0 && value < count[axis])) {
        const from = at[0] * strides[0] + at[1] * strides[1] + at[2] * strides[2];
        side[index] = falling[from] === 1 ? 1 : this.solid[from] === 1 ? 2 : 0;
      } else if (at[1] < 0) {
        side[index] = 2;
      }
      if (side[index] > 0) {
        front.push(index);
      }
    }
    const eachNear = (index: number, visit: (other: number) => void): void => {
      const at = [index % size[0], Math.floor(index / size[0]) % size[1], Math.floor(index / own[2])];
      for (let axis = 0; axis < 3; axis += 1) {
        if (at[axis] > 0) visit(index - own[axis]);
        if (at[axis] < size[axis] - 1) visit(index + own[axis]);
      }
    };
    while (front.length > 0) {
      const next: number[] = [];
      for (const index of front) {
        eachNear(index, (other) => {
          if (side[other] === 0) {
            side[other] = side[index];
            next.push(other);
          }
        });
      }
      front = next;
    }
    // Steps to the nearest cell of the other side stand for the distance to the break.
    front = [];
    for (let index = 0; index < total; index += 1) {
      let border = false;
      eachNear(index, (other) => {
        border ||= side[other] !== side[index];
      });
      if (border) {
        steps[index] = 1;
        front.push(index);
      }
    }
    while (front.length > 0) {
      const next: number[] = [];
      for (const index of front) {
        eachNear(index, (other) => {
          if (steps[other] === 0) {
            steps[other] = steps[index] + 1;
            next.push(other);
          }
        });
      }
      front = next;
    }
    const values = Float32Array.from(steps, (value, index) => (side[index] === 1 ? -1 : 1) * ((value === 0 ? 99 : value) - 0.5) * cell);
    const start = [0, 1, 2].map((axis) => this.min[axis] + (low[axis] - edge + 0.5) * cell);
    const box = (sign: number): Point => [0, 1, 2].map((axis) => this.min[axis] + ((sign < 0 ? low[axis] : high[axis] + 1) + sign * 2) * cell) as unknown as Point;
    const distance = (x: number, y: number, z: number): number => {
      const at = [x, y, z].map((value, axis) => Math.min(size[axis] - 1.001, Math.max(0, (value - start[axis]) / cell)));
      const [ix, iy, iz] = at.map(Math.floor);
      const [fx, fy, fz] = [at[0] - ix, at[1] - iy, at[2] - iz];
      let value = 0;
      for (let corner = 0; corner < 8; corner += 1) {
        const [dx, dy, dz] = [corner & 1, (corner >> 1) & 1, corner >> 2];
        value += values[ix + dx + (iy + dy) * own[1] + (iz + dz) * own[2]] * (dx ? fx : 1 - fx) * (dy ? fy : 1 - fy) * (dz ? fz : 1 - fz);
      }
      if (Math.abs(value) > cell * 1.5) {
        return value;
      }
      const broad = fieldNoise(x * 1.3, y * 1.3, z * 1.3, seed + 5) - 0.5;
      const fine = Math.abs(fieldNoise(x * 4.1, y * 4.1, z * 4.1, seed + 9) - 0.5);
      return value + broad * 0.55 + fine * 0.3 - SKIN / 2;
    };
    return { min: box(-1), max: box(1), distance, cells };
  }

  /** Share of the open air in front of a surface that rock takes up, seen from a little way out. */
  public closedAt(x: number, y: number, z: number, nx: number, ny: number, nz: number): number {
    const { cell, count, min, solid } = this;
    let closed = 0;
    let whole = 0;
    for (const [dx, dy, dz] of WAYS) {
      const slant = dx * nx + dy * ny + dz * nz;
      if (slant < 0.15) {
        continue;
      }
      whole += slant;
      for (let step = 1; step <= LOOK; step += 1) {
        const reach = cell * (0.55 + step * 0.8);
        const ix = Math.floor((x + nx * cell * 0.5 + dx * reach - min[0]) / cell);
        const iy = Math.floor((y + ny * cell * 0.5 + dy * reach - min[1]) / cell);
        const iz = Math.floor((z + nz * cell * 0.5 + dz * reach - min[2]) / cell);
        if (iy < 0 || (ix >= 0 && iz >= 0 && ix < count[0] && iy < count[1] && iz < count[2] && solid[ix + (iy + iz * count[1]) * count[0]] === 1)) {
          closed += slant * (1 - ((step - 1) / LOOK) * 0.6);
          break;
        }
      }
    }
    return whole > 0 ? closed / whole : 0;
  }

  /** Rock that is left, in cubic metres. */
  public volumeLeft(): number {
    return this.solid.reduce((sum, value) => sum + value, 0) * raise(this.cell, 3);
  }
}
