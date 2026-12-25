import { SETTLEMENT_CONFIG, type HomeMaterial, type Masonry } from '../config/settlementConfig';
import { sampleBlocks, type BlockSample } from '../world/stones/formation/BlockRelief';
import { splitCreases, type CreasedMesh } from '../world/stones/formation/CreaseNormals';
import { meshField, type FacetNet, type SolidField } from '../world/stones/formation/DualContour';
import { fieldNoise } from '../world/stones/formation/FieldNoise';
import type { StoneRandom } from '../world/stones/StoneRandom';

export type Vector = readonly [number, number, number];
export type Distance = (x: number, y: number, z: number) => number;

/** Triangles of a home with a colour per vertex. */
export interface HomeMesh extends CreasedMesh {
  readonly colours: Float32Array;
  /** 1 where snow lies, 0 elsewhere. */
  readonly snowy: Float32Array;
}

const SMOOTH = Math.cos((38 * Math.PI) / 180);
/** Rock and earth walls keep softer corners than sawn wood. */
const SOFT = Math.cos((50 * Math.PI) / 180);
const FAR = 1e3;

function minus(a: Vector, b: Vector): Vector {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function cross(a: Vector, b: Vector): Vector {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function unit(a: Vector): Vector {
  const length = Math.hypot(...a) || 1;
  return [a[0] / length, a[1] / length, a[2] / length];
}

/** Distance to a box with rounded edges. */
export function roundBox(x: number, y: number, z: number, half: Vector, round: number): number {
  const [dx, dy, dz] = [Math.abs(x) - half[0] + round, Math.abs(y) - half[1] + round, Math.abs(z) - half[2] + round];
  return Math.hypot(Math.max(0, dx), Math.max(0, dy), Math.max(0, dz)) + Math.min(0, Math.max(dx, dy, dz)) - round;
}

/** Puts a home together from walls, beams, boards and sheets, around the origin with its door towards +z. */
export class HomeBuilder {
  private readonly parts: { readonly mesh: CreasedMesh; readonly material: HomeMaterial; readonly shade: number }[] = [];
  private net: { positions: number[]; indices: number[]; facings: number[] } = { positions: [], indices: [], facings: [] };

  /** `detail` scales the mesh density; below about a third, small things are left out. */
  public constructor(public readonly random: StoneRandom, public readonly detail: number, private readonly seed: number, private readonly aged = 0) {}

  public get fine(): boolean {
    return this.detail >= 0.3;
  }

  private triangle(a: number, b: number, c: number): void {
    const { positions, indices, facings } = this.net;
    const at = (index: number): Vector => [positions[index * 3], positions[index * 3 + 1], positions[index * 3 + 2]];
    const facing = unit(cross(minus(at(b), at(a)), minus(at(c), at(a))));
    indices.push(a, b, c);
    facings.push(...facing);
  }

  private point([x, y, z]: Vector): number {
    this.net.positions.push(x, y, z);
    return this.net.positions.length / 3 - 1;
  }

  private close(material: HomeMaterial, smooth = SMOOTH, shade = 1): void {
    if (this.net.indices.length > 0) {
      this.parts.push({ mesh: splitCreases(this.net, smooth), material, shade });
    }
    this.net = { positions: [], indices: [], facings: [] };
  }

  /** A pole or log between two points, a little crooked, with paler sawn ends. */
  public log(from: Vector, to: Vector, radius: number, material: HomeMaterial = 'log', taper = 0.9, sides = 7): void {
    const along = unit(minus(to, from));
    const across = unit(cross(along, Math.abs(along[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
    const up = cross(across, along);
    const count = this.fine ? sides : 5;
    const rings = this.fine ? 3 : 2;
    const { random } = this;
    const turn = random.range(0, Math.PI);
    const wear = Array.from({ length: count }, () => random.range(0.86, 1.08));
    const bow = radius * 0.35;
    const ringOf = Array.from({ length: rings }, (_, ring): number[] => {
      const share = ring / (rings - 1);
      const size = radius * (1 + (taper - 1) * share);
      const [swayX, swayY] = share > 0 && share < 1 ? [random.signed(bow), random.signed(bow)] : [0, 0];
      return wear.map((worn, side) => {
        const angle = turn + (side / count) * Math.PI * 2;
        const [u, v] = [Math.cos(angle) * size * worn + swayX, Math.sin(angle) * size * worn + swayY];
        return this.point([0, 1, 2].map((axis) => from[axis] + (to[axis] - from[axis]) * share + across[axis] * u + up[axis] * v) as unknown as Vector);
      });
    });
    for (let ring = 0; ring + 1 < rings; ring += 1) {
      for (let side = 0; side < count; side += 1) {
        const next = (side + 1) % count;
        const [a, b, c, d] = [ringOf[ring][side], ringOf[ring][next], ringOf[ring + 1][next], ringOf[ring + 1][side]];
        this.triangle(a, c, b);
        this.triangle(a, d, c);
      }
    }
    this.close(material, SMOOTH, random.range(0.82, 1.15));
    const capped = (centre: Vector, flip: boolean, points: readonly Vector[]): void => {
      const middle = this.point(centre);
      const rim = points.map((point) => this.point(point));
      rim.forEach((_, side) => {
        const [a, b] = [rim[side], rim[(side + 1) % rim.length]];
        this.triangle(middle, flip ? a : b, flip ? b : a);
      });
    };
    const rim = (share: number): Vector[] =>
      wear.map((worn, side) => {
        const angle = turn + (side / count) * Math.PI * 2;
        const size = radius * (1 + (taper - 1) * share) * worn;
        return [0, 1, 2].map(
          (axis) => from[axis] + (to[axis] - from[axis]) * share + across[axis] * Math.cos(angle) * size + up[axis] * Math.sin(angle) * size
        ) as unknown as Vector;
      });
    capped(from, true, rim(0));
    capped(to, false, rim(1));
    this.close(material === 'log' ? 'end' : material, SMOOTH, random.range(0.8, 1.1));
  }

  /** A board given by its middle and its half sizes along three directions; corners are never quite square. */
  public board(middle: Vector, half: readonly [Vector, Vector, Vector], material: HomeMaterial, uneven = 0.012): void {
    const { random } = this;
    const corners = Array.from({ length: 8 }, (_, corner) => {
      const signs = [corner & 1 ? 1 : -1, corner & 2 ? 1 : -1, corner & 4 ? 1 : -1];
      return this.point(
        [0, 1, 2].map(
          (axis) => middle[axis] + half[0][axis] * signs[0] + half[1][axis] * signs[1] + half[2][axis] * signs[2] + random.signed(uneven)
        ) as unknown as Vector
      );
    });
    const flipped = this.handed(half);
    for (const [a, b, c, d] of [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]]) {
      const [p, q, r, s] = flipped ? [a, d, c, b] : [a, b, c, d];
      this.triangle(corners[p], corners[q], corners[r]);
      this.triangle(corners[p], corners[r], corners[s]);
    }
    this.close(material, SMOOTH, random.range(0.75, 1.2));
  }

  private handed([a, b, c]: readonly [Vector, Vector, Vector]): boolean {
    const [x, y, z] = cross(a, b);
    return x * c[0] + y * c[1] + z * c[2] < 0;
  }

  /** An upright or lying box of wood along the axes. */
  public box(middle: Vector, [x, y, z]: Vector, material: HomeMaterial, uneven = 0.012): void {
    this.board(middle, [[x, 0, 0], [0, y, 0], [0, 0, z]], material, uneven);
  }

  /** A sheet with a thickness over a grid; `at` gives its upper side for shares of its length and width. */
  public sheet(at: (u: number, v: number) => Vector, columns: number, rows: number, thickness: number, material: HomeMaterial): void {
    const share = this.fine ? 1 : 0.5;
    const [wide, deep] = [Math.max(2, Math.round(columns * share)), Math.max(2, Math.round(rows * share))];
    const layer = (drop: number): number[] =>
      Array.from({ length: (wide + 1) * (deep + 1) }, (_, index) => {
        const [x, y, z] = at((index % (wide + 1)) / wide, Math.floor(index / (wide + 1)) / deep);
        return this.point([x, y - drop, z]);
      });
    const [top, under] = [layer(0), layer(thickness)];
    const [p, q, r] = [0, wide, (wide + 1) * deep].map((index) => at((index % (wide + 1)) / wide, Math.floor(index / (wide + 1)) / deep));
    const up = cross(minus(q, p), minus(r, p))[1] > 0;
    const quad = (a: number, b: number, c: number, d: number, flip: boolean): void => {
      const [first, second, third, fourth] = flip ? [a, d, c, b] : [a, b, c, d];
      this.triangle(first, second, third);
      this.triangle(first, third, fourth);
    };
    for (let row = 0; row < deep; row += 1) {
      for (let column = 0; column < wide; column += 1) {
        const a = column + row * (wide + 1);
        const [b, d] = [a + 1, a + wide + 1];
        quad(top[a], top[b], top[d + 1], top[d], !up);
        quad(under[a], under[b], under[d + 1], under[d], up);
      }
    }
    for (let column = 0; column < wide; column += 1) {
      const end = deep * (wide + 1);
      quad(top[column], top[column + 1], under[column + 1], under[column], up);
      quad(top[end + column], top[end + column + 1], under[end + column + 1], under[end + column], !up);
    }
    for (let row = 0; row < deep; row += 1) {
      const [a, b] = [row * (wide + 1), (row + 1) * (wide + 1)];
      quad(top[a], top[b], under[b], under[a], !up);
      quad(top[a + wide], top[b + wide], under[b + wide], under[a + wide], up);
    }
    this.close(material, SOFT, this.random.range(0.92, 1.08));
  }

  /** A turned vessel from radii at heights. */
  public vessel([x, y, z]: Vector, profile: readonly (readonly [number, number])[], material: HomeMaterial): void {
    const count = this.fine ? 10 : 6;
    const rings = profile.map(([radius, height]) =>
      Array.from({ length: count }, (_, side) => {
        const angle = (side / count) * Math.PI * 2;
        return this.point([x + Math.cos(angle) * radius, y + height, z + Math.sin(angle) * radius]);
      })
    );
    for (let ring = 0; ring + 1 < rings.length; ring += 1) {
      for (let side = 0; side < count; side += 1) {
        const next = (side + 1) % count;
        const [a, b, c, d] = [rings[ring][side], rings[ring][next], rings[ring + 1][next], rings[ring + 1][side]];
        this.triangle(a, c, b);
        this.triangle(a, d, c);
      }
    }
    this.close(material, SOFT, this.random.range(0.8, 1.1));
  }

  /** Walls of stone or earth, given as a plain solid and broken into courses. */
  public masonry(solid: Distance, low: Vector, high: Vector, form: Masonry, material: HomeMaterial): void {
    const { seed } = this;
    const { block, breaks, joint: open, warp } = form;
    const sample: BlockSample = { depth: 0, joint: 0, seam: 0 };
    const surface = (x: number, y: number, z: number): number => {
      const plain = solid(x, y, z);
      if (plain > 0.8 || plain < -0.8) {
        return plain;
      }
      sampleBlocks(x / block[0], y / block[1], z / block[0], seed, sample);
      const gap = sample.joint < 0.14 ? open * (1 - sample.joint / 0.14) : 0;
      const wander = (fieldNoise(x / 1.1, y / 1.1, z / 1.1, seed + 3) - 0.5) * 2 * warp + (fieldNoise(x / 0.33, y / 0.33, z / 0.33, seed + 5) - 0.5) * warp * 0.5;
      return plain + sample.depth * breaks + gap + wander;
    };
    const field: SolidField<number> = {
      parts: [0],
      bounds: { min: low, max: high },
      slack: breaks * 2 + open + warp * 1.3,
      boxOf: () => [[-FAR, -FAR, -FAR], [FAR, FAR, FAR]],
      shape: solid,
      surface
    };
    const net: FacetNet = meshField(field, form.cell / Math.max(0.2, Math.sqrt(this.detail)), low[1]);
    this.parts.push({ mesh: splitCreases(net, SOFT), material, shade: 1 });
  }

  /** Everything as one mesh, turned and set down at a place. */
  public finish([x, y, z]: Vector, yaw: number, size: number): HomeMesh {
    const { colours, aged: weathered } = SETTLEMENT_CONFIG.homes;
    const count = this.parts.reduce((sum, { mesh }) => sum + mesh.positions.length / 3, 0);
    const [positions, normals, tints] = [new Float32Array(count * 3), new Float32Array(count * 3), new Float32Array(count * 3)];
    const [ridge, crease, snowy] = [new Float32Array(count), new Float32Array(count), new Float32Array(count)];
    const indices: number[] = [];
    const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)];
    let first = 0;
    for (const [index, { mesh, material, shade }] of this.parts.entries()) {
      const uneven = 1 - weathered.uneven * fieldNoise(index * 1.7, 0.5, 0.5, this.seed + 31);
      const silver = weathered.of.includes(material) ? this.aged * uneven : 0;
      const colour = colours[material].map((channel, axis) => channel + (weathered.colour[axis] - channel) * silver);
      const vertices = mesh.positions.length / 3;
      for (let vertex = 0; vertex < vertices; vertex += 1) {
        const [from, to] = [vertex * 3, (first + vertex) * 3];
        const [px, py, pz] = [mesh.positions[from], mesh.positions[from + 1], mesh.positions[from + 2]];
        const [nx, ny, nz] = [mesh.normals[from], mesh.normals[from + 1], mesh.normals[from + 2]];
        positions.set([x + (px * cos + pz * sin) * size, y + py * size, z + (pz * cos - px * sin) * size], to);
        normals.set([nx * cos + nz * sin, ny, nz * cos - nx * sin], to);
        const patch = fieldNoise(px / 0.5, py / 0.5, pz / 0.5, this.seed + 17) - 0.5;
        // Rain and dirt darken the foot of a wall; edges are rubbed pale.
        const foot = 0.72 + 0.28 * Math.min(1, Math.max(0, py / 0.7));
        const light = shade * (1 + patch * 0.45) * (material === 'snow' ? 1 : foot) * (1 + mesh.ridge[vertex] * 0.35) * (1 - mesh.crease[vertex] * 0.35);
        tints.set(colour.map((channel) => Math.min(0.95, channel * light)), to);
      }
      snowy.fill(material === 'snow' ? 1 : 0, first, first + vertices);
      ridge.set(mesh.ridge, first);
      crease.set(mesh.crease, first);
      for (let corner = 0; corner < mesh.indices.length; corner += 1) {
        indices.push(mesh.indices[corner] + first);
      }
      first += vertices;
    }
    return { positions, normals, indices, ridge, crease, snowy, colours: tints };
  }
}
