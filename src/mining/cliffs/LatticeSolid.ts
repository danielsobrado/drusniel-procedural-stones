import { solveCorner, type SolidField } from '../../world/stones/formation/DualContour';
import type { MeshGrid } from '../../world/stones/formation/FormationMesh';
import type { StoneMeshData } from '../../world/stones/StoneGeometry';
import type { Point } from '../MiningTypes';
import { raise } from '../../world/raise';

/** A region to take out of a solid: negative inside, and nothing outside its box. */
export interface Cutter {
  readonly min: Point;
  readonly max: Point;
  distance(x: number, y: number, z: number): number;
}

/** A triangle between the vertices of three cells, facing out of the solid it bounds. */
export interface CellTriangle {
  readonly cells: readonly [number, number, number];
  readonly fresh: boolean;
  readonly facing: Point;
  /** Vertices of the untouched mesh, where the triangle is one of it. */
  readonly known?: readonly [number, number, number];
}

const BLOCK = 4;
const STEEPEST = 1.35;
const MARGIN = 0.02;
const PROBE = 0.06;
const TRUSTED_AGREEMENT = 0.8;
/** Half the diagonal of a cell, and how much steeper than a distance fields may be. */
const HALF_DIAGONAL = Math.sqrt(3) / 2;
const SLOPE = 1.6;
/** Cells this far from the skin, in cells, need no samples between their corners. */
const PLAIN = 1.6;
/** Bodies share the wall of a hole where they are about as deep, in cells. */
const SHARED = 1.5;

const AIR = 0;
const ROCK = 1;
const CUT = 2;
/** Cut as well, but the chunk belongs to a body in which the point lies deeper. */
const FOREIGN = 3;

const EDGES = [
  [0, 1, 0], [2, 3, 0], [4, 5, 0], [6, 7, 0],
  [0, 2, 1], [1, 3, 1], [4, 6, 1], [5, 7, 1],
  [0, 4, 2], [1, 5, 2], [2, 6, 2], [3, 7, 2]
] as const;

/** How deep a point lies in the other bodies of the formation; positive outside all of them. */
export type OtherRock = (x: number, y: number, z: number) => number;

class Pool {
  readonly slots = new Map<number, number>();
  field = new Float64Array(4096);
  solid = new Float64Array(4096);
  cut = new Float64Array(4096);
  age = new Int32Array(4096);
  cutAt = new Int32Array(4096);
  labelAt = new Int32Array(4096);
  label = new Uint8Array(4096);
  size = 0;

  add(key: number): number {
    if (this.size === this.age.length) {
      const grow = <T extends Float64Array | Int32Array | Uint8Array>(from: T): T => {
        const next = new (from.constructor as new (length: number) => T)(from.length * 2);
        next.set(from as never);
        return next;
      };
      [this.field, this.solid, this.cut] = [grow(this.field), grow(this.solid), grow(this.cut)];
      [this.age, this.cutAt, this.labelAt, this.label] = [grow(this.age), grow(this.cutAt), grow(this.labelAt), grow(this.label)];
    }
    this.slots.set(key, this.size);
    this.size += 1;
    return this.size - 1;
  }
}

/**
 * One body of a formation that chunks are taken out of. It stays on the lattice its
 * mesh was made on, so every vertex away from a cut keeps its place to the last bit.
 * Cells that a cut passes through are divided. Each cell has one vertex and each
 * crossed lattice edge one face, which the cliff and the chunk share: both are closed
 * wherever the body was, whatever the cut looks like.
 */
export class LatticeSolid {
  public readonly origin: Point;
  private readonly count: Point;
  private readonly fine: Point;
  private readonly cell: number;
  /** Ids of divided cells start here. */
  private readonly first: number;
  private readonly pool = new Pool();
  private readonly near = new Map<number, readonly unknown[]>();
  private readonly boxes: readonly (readonly [Point, Point])[];
  private readonly cutters: Cutter[] = [];
  private readonly divided = new Set<number>();
  private readonly dividedBlocks = new Set<number>();
  private readonly vertices = new Map<number, Point>();
  /** Faces made since the body was whole, by lattice edge. */
  private readonly made = new Map<number, readonly CellTriangle[]>();
  private triangles: { readonly head: Map<number, number>; readonly next: Int32Array; readonly vertexHead: Map<number, number>; readonly vertexNext: Int32Array } | undefined;
  /** 1 for every triangle of the mesh that still stands. */
  public readonly standing: Uint8Array;
  private run = 0;

  public constructor(
    private readonly field: SolidField<unknown>,
    grid: MeshGrid,
    public readonly mesh: StoneMeshData,
    /** Into how many a cell is divided, along each side. */
    private readonly parts: number
  ) {
    const { bounds } = field;
    const cell = grid.cell;
    const pad = cell * 2;
    const origin = [bounds.min[0] - pad, Math.max(bounds.min[1] - pad, grid.floor), bounds.min[2] - pad] as const;
    this.cell = cell;
    this.origin = origin;
    this.count = origin.map((start, axis) => Math.max(1, Math.ceil((bounds.max[axis] + pad - start) / (cell * BLOCK))) * BLOCK) as unknown as Point;
    this.fine = this.count.map((count) => count * parts + 1) as unknown as Point;
    this.first = this.count[0] * this.count[1] * this.count[2];
    const reach = ((cell * BLOCK) / 2 * Math.sqrt(3) + cell) * STEEPEST + field.slack;
    this.boxes = field.parts.map((part) => field.boxOf(part, reach));
    this.standing = new Uint8Array(mesh.indices.length / 3).fill(1);
  }

  public get cellSize(): number {
    return this.cell;
  }

  /** Cutters that `before` leaves out, while several bodies are cut by one blow. */
  private kept: number | undefined;
  private took = false;

  public hold(): void {
    this.kept = this.cutters.length;
  }

  public release(): void {
    this.kept = undefined;
  }

  /** What `distance` was when the blow began. */
  public before(x: number, y: number, z: number): number {
    const { min, max } = this.field.bounds;
    const apart = Math.max(min[0] - x, x - max[0], min[1] - y, y - max[1], min[2] - z, z - max[2]);
    return apart > this.cell * 2 ? apart : this.without(this.rock(x, y, z), x, y, z, 0, this.kept);
  }

  public overlaps(min: Point, max: Point): boolean {
    const { bounds } = this.field;
    return [0, 1, 2].every((axis) => bounds.min[axis] < max[axis] && bounds.max[axis] > min[axis]);
  }

  /** Whether the last blow took anything from this body. */
  public get changed(): boolean {
    return this.took;
  }

  public get touched(): boolean {
    return this.cutters.length > 0;
  }

  // Values

  private partsNear(x: number, y: number, z: number): readonly unknown[] {
    const span = this.cell * BLOCK;
    const block = [x, y, z].map((value, axis) => Math.min(this.count[axis] / BLOCK - 1, Math.max(0, Math.floor((value - this.origin[axis]) / span + 1e-9))));
    const key = block[0] + (block[1] + block[2] * 4096) * 4096;
    let near = this.near.get(key);
    if (near === undefined) {
      const [px, py, pz] = block.map((value, axis) => this.origin[axis] + (value + 0.5) * span);
      near = this.field.parts.filter((_, index) => {
        const [low, high] = this.boxes[index];
        return px > low[0] && px < high[0] && py > low[1] && py < high[1] && pz > low[2] && pz < high[2];
      });
      this.near.set(key, near);
    }
    return near;
  }

  private rock(x: number, y: number, z: number): number {
    return this.field.surface(x, y, z, this.partsNear(x, y, z));
  }

  /** Signed distance to what is left of the body; outside its box a mere lower bound. */
  public distance(x: number, y: number, z: number): number {
    const { min, max } = this.field.bounds;
    const apart = Math.max(min[0] - x, x - max[0], min[1] - y, y - max[1], min[2] - z, z - max[2]);
    if (apart > this.cell * 2) {
      return apart;
    }
    return this.without(this.rock(x, y, z), x, y, z, 0);
  }

  /** The same before anything was taken out. */
  public whole(x: number, y: number, z: number): number {
    const { min, max } = this.field.bounds;
    const apart = Math.max(min[0] - x, x - max[0], min[1] - y, y - max[1], min[2] - z, z - max[2]);
    return apart > this.cell * 2 ? apart : this.rock(x, y, z);
  }

  private without(value: number, x: number, y: number, z: number, from: number, to = this.cutters.length): number {
    let left = value;
    for (let index = from; index < to; index += 1) {
      const { min, max } = this.cutters[index];
      if (x > min[0] && x < max[0] && y > min[1] && y < max[1] && z > min[2] && z < max[2]) {
        left = Math.max(left, -this.cutters[index].distance(x, y, z));
      }
    }
    return left;
  }

  private place(x: number, y: number, z: number): Point {
    const step = this.cell / this.parts;
    return [this.origin[0] + x * step, this.origin[1] + y * step, this.origin[2] + z * step];
  }

  /** Slot of a lattice point, with the rock and what is left of it known. */
  private slot(x: number, y: number, z: number, plain?: number): number {
    const { pool, cutters } = this;
    const key = x + (y + z * this.fine[1]) * this.fine[0];
    let slot = pool.slots.get(key);
    if (slot === undefined) {
      const at = this.place(x, y, z);
      slot = pool.add(key);
      pool.field[slot] = plain ?? this.rock(at[0], at[1], at[2]);
      // The lowest layer stays, as the mesh is open there and a chunk is not.
      pool.solid[slot] = y === 0 ? pool.field[slot] : this.without(pool.field[slot], at[0], at[1], at[2], 0);
      pool.age[slot] = cutters.length;
    } else if (pool.age[slot] < cutters.length) {
      const at = this.place(x, y, z);
      pool.solid[slot] = y === 0 ? pool.solid[slot] : this.without(pool.solid[slot], at[0], at[1], at[2], pool.age[slot]);
      pool.age[slot] = cutters.length;
    }
    return slot;
  }

  private cutValue(slot: number, x: number, y: number, z: number, cutter: Cutter): number {
    const { pool } = this;
    if (pool.cutAt[slot] !== this.run) {
      const at = this.place(x, y, z);
      pool.cut[slot] = cutter.distance(at[0], at[1], at[2]);
      pool.cutAt[slot] = this.run;
    }
    return pool.cut[slot];
  }

  private labelOf(x: number, y: number, z: number, cutter: Cutter, others?: OtherRock, plain?: number): number {
    const { pool } = this;
    const slot = this.slot(x, y, z, plain);
    if (pool.labelAt[slot] !== this.run) {
      let label = AIR;
      if (pool.solid[slot] < 0) {
        label = ROCK;
        if (y > 0 && this.cutValue(slot, x, y, z, cutter) < 0) {
          const at = this.place(x, y, z);
          label = others !== undefined && others(at[0], at[1], at[2]) < pool.solid[slot] ? FOREIGN : CUT;
        }
      }
      pool.label[slot] = label;
      pool.labelAt[slot] = this.run;
    }
    return pool.label[slot];
  }

  // The untouched mesh

  private known(): NonNullable<LatticeSolid['triangles']> {
    if (this.triangles === undefined) {
      const { positions, indices } = this.mesh;
      const cells = new Float64Array(positions.length / 3);
      const [vertexHead, vertexNext] = [new Map<number, number>(), new Int32Array(cells.length).fill(-1)];
      for (let vertex = 0; vertex < cells.length; vertex += 1) {
        const cell = this.cellAt(positions[vertex * 3], positions[vertex * 3 + 1], positions[vertex * 3 + 2]);
        cells[vertex] = cell;
        vertexNext[vertex] = vertexHead.get(cell) ?? -1;
        vertexHead.set(cell, vertex);
      }
      const head = new Map<number, number>();
      const next = new Int32Array((indices.length / 3) * 4).fill(-1);
      for (let face = 0; face < indices.length; face += 3) {
        const { corner, axis } = this.edgeOf(cells[indices[face]], cells[indices[face + 1]], cells[indices[face + 2]]);
        this.around(corner, axis).forEach((cell, side) => {
          const node = (face / 3) * 4 + side;
          next[node] = head.get(cell) ?? -1;
          head.set(cell, node);
        });
      }
      this.triangles = { head, next, vertexHead, vertexNext };
    }
    return this.triangles;
  }

  private cellAt(x: number, y: number, z: number): number {
    const at = [x, y, z].map((value, axis) => Math.min(this.count[axis] - 1, Math.max(0, Math.floor((value - this.origin[axis]) / this.cell))));
    return at[0] + (at[1] + at[2] * this.count[1]) * this.count[0];
  }

  private whereIs(cell: number): Point {
    const [x, y] = this.count;
    const level = Math.floor(cell / x);
    return [cell - level * x, level % y, Math.floor(level / y)];
  }

  private cellOf(x: number, y: number, z: number): number {
    return x + (y + z * this.count[1]) * this.count[0];
  }

  /** The lattice edge that three cells lie around. */
  private edgeOf(a: number, b: number, c: number): { readonly corner: Point; readonly axis: number } {
    const [p, q, r] = [this.whereIs(a), this.whereIs(b), this.whereIs(c)];
    const corner = [0, 1, 2].map((axis) => Math.max(p[axis], q[axis], r[axis])) as unknown as Point;
    const axis = [0, 1, 2].findIndex((way) => p[way] === q[way] && q[way] === r[way]);
    return { corner, axis: Math.max(0, axis) };
  }

  /** The four cells round a lattice edge that starts at a corner. */
  private around([x, y, z]: Point, axis: number): number[] {
    const [u, v] = [(axis + 1) % 3, (axis + 2) % 3];
    return [[0, 0], [1, 0], [1, 1], [0, 1]].map(([du, dv]) => {
      const at = [x, y, z];
      at[u] -= du;
      at[v] -= dv;
      return this.cellOf(at[0], at[1], at[2]);
    });
  }

  /** Vertices of the untouched mesh in a cell. */
  public verticesIn(cell: number): number[] {
    const { vertexHead, vertexNext } = this.known();
    const found: number[] = [];
    for (let vertex = vertexHead.get(cell) ?? -1; vertex >= 0; vertex = vertexNext[vertex]) {
      found.push(vertex);
    }
    return found;
  }

  /** The undivided cell that an id lies in. */
  public wholeCell(id: number): number {
    if (id < this.first) {
      return id;
    }
    const [x, y] = this.fine;
    const at = id - this.first;
    const level = Math.floor(at / x);
    const { parts } = this;
    return this.cellOf(Math.floor((at - level * x) / parts), Math.floor((level % y) / parts), Math.floor(Math.floor(level / y) / parts));
  }

  /** Whether an id is that of a cell as the mesh had it. */
  public isWhole(id: number): boolean {
    return id < this.first;
  }

  /** Neighbours of an undivided cell, itself first. */
  public *cellsNear(cell: number): Iterable<number> {
    yield cell;
    const [x, y, z] = this.whereIs(cell);
    for (let index = 0; index < 27; index += 1) {
      const at = [x + (index % 3) - 1, y + (Math.floor(index / 3) % 3) - 1, z + Math.floor(index / 9) - 1];
      if (index !== 13 && at.every((value, axis) => value >= 0 && value < this.count[axis])) {
        yield this.cellOf(at[0], at[1], at[2]);
      }
    }
  }

  public vertexOf(id: number): Point {
    return this.vertices.get(id)!;
  }

  /** Every face made since the body was whole, but for those that are gone again. */
  public *madeFaces(): Iterable<CellTriangle> {
    for (const faces of this.made.values()) {
      yield* faces;
    }
  }

  // Cutting

  /** Take a region out; gives the surface of what came out, closed, in the parts that belong to this body. */
  public take(cutter: Cutter, others?: OtherRock): CellTriangle[] {
    this.run += 1;
    this.took = false;
    const { count, cell, parts, divided } = this;
    const low = cutter.min.map((value, axis) => Math.max(0, Math.floor((value - this.origin[axis]) / cell) - 1));
    const high = cutter.max.map((value, axis) => Math.min(count[axis] - 1, Math.floor((value - this.origin[axis]) / cell) + 1));
    if (low.some((value, axis) => value > high[axis])) {
      return [];
    }
    const { head, next } = this.known();
    /** Cells the cut touches, and blocks that lie wholly inside chunk or rock. */
    const met = new Set<number>();
    const plain = new Set<number>();
    const half = cell * HALF_DIAGONAL;
    const centreOf = (at: Point): Point => [0, 1, 2].map((axis) => this.origin[axis] + (at[axis] + 0.5) * cell) as unknown as Point;
    const label = (x: number, y: number, z: number, value?: number): number => this.labelOf(x, y, z, cutter, others, value);
    const blockOf = (at: Point): number => Math.floor(at[0] / BLOCK) + (Math.floor(at[1] / BLOCK) + Math.floor(at[2] / BLOCK) * 4096) * 4096;

    const somePoint = (at: Point, visit: (x: number, y: number, z: number) => boolean): boolean => {
      for (let z = 0; z <= parts; z += 1) {
        for (let y = 0; y <= parts; y += 1) {
          for (let x = 0; x <= parts; x += 1) {
            if (visit(at[0] * parts + x, at[1] * parts + y, at[2] * parts + z)) {
              return true;
            }
          }
        }
      }
      return false;
    };
    const corners = (at: Point): number[] =>
      Array.from({ length: 8 }, (_, corner) => label((at[0] + (corner & 1)) * parts, (at[1] + ((corner >> 1) & 1)) * parts, (at[2] + (corner >> 2)) * parts));

    /** Look at one cell; `sure` divides it wherever its rock is cut at all. */
    const meet = (at: Point, sure: boolean): void => {
      const id = this.cellOf(at[0], at[1], at[2]);
      if (met.has(id)) {
        return;
      }
      const [x, y, z] = centreOf(at);
      const depth = cutter.distance(x, y, z);
      if (!sure && depth > half * SLOPE) {
        return;
      }
      if (depth < -half * SLOPE && !divided.has(id)) {
        if (corners(at).some((value) => value > ROCK) || head.has(id)) {
          met.add(id);
        }
        return;
      }
      const own = corners(at);
      // Deep in the rock or far out of it, a corner tells as much as the middle.
      const corner = this.pool.field[this.slot(at[0] * parts, at[1] * parts, at[2] * parts)];
      const skin = Math.abs(corner) > cell * (PLAIN + SLOPE) ? corner : this.rock(x, y, z);
      const far = Math.abs(skin) > cell * PLAIN && own.every((value) => value === AIR) === skin > 0;
      if (far && skin > 0 && !divided.has(id)) {
        return;
      }
      const filler = far ? skin : undefined;
      // Every point is looked at, so that all of them take the filler where the cell is plain.
      if (somePoint(at, (px, py, pz) => label(px, py, pz, filler) > ROCK)) {
        divided.add(id);
        this.dividedBlocks.add(blockOf(at));
        met.add(id);
      }
    };

    const reach = half * BLOCK * SLOPE;
    for (let bz = Math.floor(low[2] / BLOCK); bz <= Math.floor(high[2] / BLOCK); bz += 1) {
      for (let by = Math.floor(low[1] / BLOCK); by <= Math.floor(high[1] / BLOCK); by += 1) {
        for (let bx = Math.floor(low[0] / BLOCK); bx <= Math.floor(high[0] / BLOCK); bx += 1) {
          const start: Point = [bx * BLOCK, by * BLOCK, bz * BLOCK];
          const [x, y, z] = [0, 1, 2].map((axis) => this.origin[axis] + (start[axis] + BLOCK / 2) * cell);
          const depth = cutter.distance(x, y, z);
          if (depth > reach) {
            continue;
          }
          const key = blockOf(start);
          if (!this.dividedBlocks.has(key)) {
            const skin = this.rock(x, y, z);
            if (skin > reach) {
              continue;
            }
            if (depth < -reach && skin < -reach && this.distance(x, y, z) < -reach) {
              const apart = others === undefined ? Infinity : Math.abs(others(x, y, z) - skin);
              if (apart > reach * 2) {
                plain.add(key);
                continue;
              }
            }
          }
          for (let index = 0; index < raise(BLOCK, 3); index += 1) {
            const at: Point = [start[0] + (index & 3), start[1] + ((index >> 2) & 3), start[2] + (index >> 4)];
            if (at.every((value, axis) => value >= low[axis] && value <= high[axis])) {
              meet(at, false);
            }
          }
        }
      }
    }
    // A cell that shares a cut point with one of these is touched as well.
    const neighbours = (at: Point): Point[] =>
      Array.from({ length: 27 }, (_, index): Point => [at[0] + (index % 3) - 1, at[1] + (Math.floor(index / 3) % 3) - 1, at[2] + Math.floor(index / 9) - 1])
        .filter((other, index) => index !== 13 && other.every((value, axis) => value >= 0 && value < count[axis]));
    for (const id of met) {
      const at = this.whereIs(id);
      const step = divided.has(id) ? 1 : parts;
      for (const other of neighbours(at)) {
        const next = this.cellOf(other[0], other[1], other[2]);
        if (met.has(next) || plain.has(blockOf(other))) {
          continue;
        }
        const range = [0, 1, 2].map((axis) => {
          const from = Math.max(at[axis], other[axis]) * parts;
          return [from, from + (at[axis] === other[axis] ? parts : 0)];
        });
        let shared = false;
        for (let z = range[2][0]; z <= range[2][1] && !shared; z += step) {
          for (let y = range[1][0]; y <= range[1][1] && !shared; y += step) {
            for (let x = range[0][0]; x <= range[0][1] && !shared; x += step) {
              shared = label(x, y, z) > ROCK;
            }
          }
        }
        if (shared) {
          meet(other, true);
        } else if (divided.has(next) && !divided.has(id)) {
          met.add(next);
        }
      }
    }
    if (met.size === 0) {
      return [];
    }
    this.took = true;

    // Vertices of divided cells follow from the labels as they are now.
    const crossings: number[] = [];
    const crossed = new Map<number, number>();
    const chunk: CellTriangle[] = [];
    const cross = (key: number, x: number, y: number, z: number, axis: number, length: number, a: number, b: number): number => {
      const found = crossed.get(key);
      if (found !== undefined) {
        return found;
      }
      const end = [x, y, z];
      end[axis] += length;
      const [from, to] = [this.slot(x, y, z), this.slot(end[0], end[1], end[2])];
      const { pool } = this;
      const start = this.place(x, y, z);
      const span = (length * cell) / parts;
      let share: number;
      let value: (px: number, py: number, pz: number) => number;
      if (a === AIR || b === AIR) {
        const [s, t] = [pool.solid[from], pool.solid[to]];
        share = s / (s - t);
        const near = this.partsNear(start[0], start[1], start[2]);
        const open = a === AIR ? from : to;
        value = pool.field[open] >= 0
          ? (px, py, pz) => this.field.surface(px, py, pz, near)
          : (px, py, pz) => this.without(-1e3, px, py, pz, 0);
      } else if (a === ROCK || b === ROCK) {
        const [s, t] = [this.cutValue(from, x, y, z, cutter), this.cutValue(to, end[0], end[1], end[2], cutter)];
        share = s / (s - t);
        value = (px, py, pz) => cutter.distance(px, py, pz);
      } else {
        share = 0.5;
        value = (px, py, pz) => this.rock(px, py, pz) - others!(px, py, pz);
        const [s, t] = [value(...start), value(...this.place(end[0], end[1], end[2]))];
        share = s * t < 0 ? s / (s - t) : 0.5;
      }
      const at: [number, number, number] = [...start];
      at[axis] += Math.min(1, Math.max(0, Number.isFinite(share) ? share : 0.5)) * span;
      const step = (cell / parts) * (parts === 1 ? PROBE : PROBE * 2);
      const p = value(at[0] + step, at[1] - step, at[2] - step);
      const q = value(at[0] - step, at[1] - step, at[2] + step);
      const r = value(at[0] - step, at[1] + step, at[2] - step);
      const t = value(at[0] + step, at[1] + step, at[2] + step);
      const [nx, ny, nz] = [p - q - r + t, -p - q + r + t, -p + q - r + t];
      const size = Math.hypot(nx, ny, nz) || 1;
      const index = crossings.length;
      crossings.push(at[0], at[1], at[2], nx / size, ny / size, nz / size);
      crossed.set(key, index);
      return index;
    };
    const edgeKey = (x: number, y: number, z: number, axis: number, whole: boolean): number =>
      ((x + (y + z * this.fine[1]) * this.fine[0]) * 3 + axis) * 2 + (whole && parts > 1 ? 1 : 0);

    const settle = (at: Point, length: number, id: number): void => {
      const found: number[] = [];
      const labels = Array.from({ length: 8 }, (_, corner) => label(at[0] + (corner & 1) * length, at[1] + ((corner >> 1) & 1) * length, at[2] + (corner >> 2) * length));
      for (const [from, to, axis] of EDGES) {
        if (labels[from] !== labels[to]) {
          const [x, y, z] = [at[0] + (from & 1) * length, at[1] + ((from >> 1) & 1) * length, at[2] + (from >> 2) * length];
          found.push(cross(edgeKey(x, y, z, axis, length > 1), x, y, z, axis, length, labels[from], labels[to]));
        }
      }
      if (found.length === 0 && length > 1) {
        // Only the finer points along its edges are crossed.
        const whole = [0, 1, 2].map((axis) => at[axis] / length) as unknown as Point;
        for (const [from, , axis] of EDGES) {
          const start = [at[0] + (from & 1) * length, at[1] + ((from >> 1) & 1) * length, at[2] + (from >> 2) * length];
          for (let step = 0; step < length; step += 1) {
            const [x, y, z] = start;
            const end = [x, y, z];
            end[axis] += 1;
            const [a, b] = [label(x, y, z), label(end[0], end[1], end[2])];
            if (a !== b) {
              found.push(cross(edgeKey(x, y, z, axis, false), x, y, z, axis, 1, a, b));
            }
            start[axis] += 1;
          }
        }
        if (found.length === 0) {
          this.vertices.set(id, centreOf(whole));
          return;
        }
      }
      const vertex: [number, number, number] = [0, 0, 0];
      solveCorner(crossings, found, vertex);
      const step = cell / parts;
      this.vertices.set(id, [0, 1, 2].map((axis) => {
        const from = this.origin[axis] + (at[axis] + MARGIN * length) * step;
        const to = this.origin[axis] + (at[axis] + (1 - MARGIN) * length) * step;
        return Math.min(to, Math.max(from, vertex[axis]));
      }) as unknown as Point);
    };

    const fresh = new Set<number>();
    /** Id of the smallest cell that holds a point between lattice points, with its vertex known. */
    const idAt = (x: number, y: number, z: number): number => {
      const at: Point = [Math.floor(x / parts), Math.floor(y / parts), Math.floor(z / parts)];
      const whole = this.cellOf(at[0], at[1], at[2]);
      if (!divided.has(whole)) {
        if (!this.vertices.has(whole)) {
          const [vertex] = this.verticesIn(whole);
          if (vertex === undefined) {
            settle([at[0] * parts, at[1] * parts, at[2] * parts], parts, whole);
          } else {
            const { positions } = this.mesh;
            this.vertices.set(whole, [positions[vertex * 3], positions[vertex * 3 + 1], positions[vertex * 3 + 2]]);
          }
        }
        return whole;
      }
      const id = this.first + x + (y + z * this.fine[1]) * this.fine[0];
      if (met.has(whole) ? !fresh.has(id) : !this.vertices.has(id)) {
        settle([x, y, z], 1, id);
        fresh.add(id);
      }
      return id;
    };

    // Faces of the untouched mesh either go with the chunk as they are, or are made again.
    const taken = new Map<number, number[]>();
    for (const id of met) {
      for (let node = head.get(id) ?? -1; node >= 0; node = next[node]) {
        const face = node >> 2;
        if (this.standing[face] === 0) {
          continue;
        }
        this.standing[face] = 0;
        const { indices, positions } = this.mesh;
        const cells = [0, 1, 2].map((corner) => {
          const at = indices[face * 3 + corner] * 3;
          return this.cellAt(positions[at], positions[at + 1], positions[at + 2]);
        });
        const { corner, axis } = this.edgeOf(cells[0], cells[1], cells[2]);
        if (this.around(corner, axis).some((other) => divided.has(other))) {
          continue;
        }
        const key = edgeKey(corner[0] * parts, corner[1] * parts, corner[2] * parts, axis, true);
        taken.set(key, [...(taken.get(key) ?? []), face]);
      }
    }

    const seen = new Set<number>();
    const face = (x: number, y: number, z: number, axis: number, length: number): void => {
      const key = edgeKey(x, y, z, axis, length > 1);
      if (seen.has(key)) {
        return;
      }
      seen.add(key);
      this.made.delete(key);
      const end = [x, y, z];
      end[axis] += length;
      const [a, b] = [label(x, y, z), label(end[0], end[1], end[2])];
      if (a === b || (a === AIR && b === FOREIGN) || (a === FOREIGN && b === AIR)) {
        return;
      }
      const [u, v] = [(axis + 1) % 3, (axis + 2) % 3];
      if ([x, y, z][u] === 0 || [x, y, z][v] === 0) {
        return;
      }
      const old = length === parts ? taken.get(key) : undefined;
      if (old?.length === 2 && (a === CUT || b === CUT)) {
        const { indices, normals } = this.mesh;
        for (const triangle of old) {
          const known = [indices[triangle * 3], indices[triangle * 3 + 1], indices[triangle * 3 + 2]] as const;
          const { positions } = this.mesh;
          const cells = known.map((vertex) => this.cellAt(positions[vertex * 3], positions[vertex * 3 + 1], positions[vertex * 3 + 2])) as unknown as [number, number, number];
          chunk.push({ cells, known, fresh: false, facing: [normals[known[0] * 3], normals[known[0] * 3 + 1], normals[known[0] * 3 + 2]] });
        }
        return;
      }
      const index = cross(key, x, y, z, axis, length, a, b);
      const ring = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([du, dv]) => {
        const at = [x, y, z];
        at[u] -= du;
        at[v] -= dv;
        return idAt(at[0], at[1], at[2]);
      });
      const rounded = ring.filter((id, side) => id !== ring[(side + 1) % 4]);
      if (rounded.length < 3) {
        return;
      }
      const { pool } = this;
      const open = a === AIR ? this.slot(x, y, z) : b === AIR ? this.slot(end[0], end[1], end[2]) : -1;
      const weathered = open >= 0 && pool.field[open] >= 0;
      // The gradient points out of the rock, or out of what is cut.
      const normal: Point = [crossings[index + 3], crossings[index + 4], crossings[index + 5]];
      const emit = (forward: boolean, sign: number): CellTriangle[] => this.faces(forward ? rounded : [...rounded].reverse(), [normal[0] * sign, normal[1] * sign, normal[2] * sign], !weathered);
      if (a === CUT || b === CUT) {
        chunk.push(...emit(a === CUT, 1));
      }
      if (a === ROCK || b === ROCK) {
        const other = a === ROCK ? b : a;
        if (other === FOREIGN) {
          const at = a === ROCK ? end : [x, y, z];
          const spot = this.place(at[0], at[1], at[2]);
          const slot = this.slot(at[0], at[1], at[2]);
          if (pool.solid[slot] - others!(...spot) > cell * SHARED) {
            return;
          }
        }
        this.made.set(key, emit(a === ROCK, other === AIR ? 1 : -1));
      }
    };

    for (const id of met) {
      const at = this.whereIs(id);
      const from: Point = [at[0] * parts, at[1] * parts, at[2] * parts];
      if (divided.has(id)) {
        for (let axis = 0; axis < 3; axis += 1) {
          const [u, v] = [(axis + 1) % 3, (axis + 2) % 3];
          for (let index = 0; index < parts * (parts + 1) ** 2; index += 1) {
            const spot = [...from];
            spot[axis] += index % parts;
            spot[u] += Math.floor(index / parts) % (parts + 1);
            spot[v] += Math.floor(index / parts / (parts + 1));
            face(spot[0], spot[1], spot[2], axis, 1);
          }
        }
        continue;
      }
      for (const [start, , axis] of EDGES) {
        const corner: Point = [at[0] + (start & 1), at[1] + ((start >> 1) & 1), at[2] + (start >> 2)];
        const spot = [corner[0] * parts, corner[1] * parts, corner[2] * parts];
        const [u, v] = [(axis + 1) % 3, (axis + 2) % 3];
        const inside = corner[u] > 0 && corner[v] > 0 && corner[u] < count[u] && corner[v] < count[v];
        if (parts > 1 && inside && this.around(corner, axis).some((other) => divided.has(other))) {
          for (let step = 0; step < parts; step += 1) {
            face(spot[0], spot[1], spot[2], axis, 1);
            spot[axis] += 1;
          }
        } else if (inside) {
          face(spot[0], spot[1], spot[2], axis, parts);
        }
      }
    }
    this.cutters.push(cutter);
    return chunk;
  }

  /** One or two triangles round a crossing, split where they follow the surface best. */
  private faces(ring: readonly number[], normal: Point, fresh: boolean): CellTriangle[] {
    const facingOf = (cells: readonly number[]): Point => {
      const [a, b, c] = cells.map((id) => this.vertices.get(id)!);
      const [ux, uy, uz, vx, vy, vz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2], c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
      const size = Math.hypot(nx, ny, nz) || 1;
      return [nx / size, ny / size, nz / size];
    };
    const agreement = (own: Point): number => own[0] * normal[0] + own[1] * normal[1] + own[2] * normal[2];
    const [a, b, c, d] = ring;
    const ways: readonly (readonly [number, number, number])[][] = d === undefined ? [[[a, b, c]]] : [[[a, b, c], [a, c, d]], [[b, c, d], [b, d, a]]];
    const [best] = ways
      .map((triangles) => {
        const facings = triangles.map(facingOf);
        return { triangles, facings, worst: Math.min(...facings.map(agreement)) };
      })
      .sort((p, q) => q.worst - p.worst);
    return best.triangles.map((cells, index) => {
      const own = best.facings[index];
      return { cells: cells as [number, number, number], fresh, facing: agreement(own) < TRUSTED_AGREEMENT ? own : normal };
    });
  }
}
