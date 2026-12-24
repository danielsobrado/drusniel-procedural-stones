import type { StoneMeshData } from '../world/stones/StoneGeometry';
import type { Relief } from './FaceRelief';
import { fillOutline } from './Triangulation';

export type Vector = readonly [number, number, number];

const SCALARS = ['tones', 'wears', 'bounces', 'mosses', 'minerals', 'weatherings', 'cavities'] as const;
type Scalar = (typeof SCALARS)[number];
const NORMAL = 0;
const FIRST_SCALAR = 3;
const FRESH = FIRST_SCALAR + SCALARS.length;
const OCCLUSION = FRESH + 1;
const SCAN = OCCLUSION + 1;
const SCAN_WIDTH = 7;
const WELD = 1e5;
export const PAIR = 2 ** 26;
/** Crumbs below this share of a piece stay with the neighbour they lie against. */
const CRUMB = 0.008;
const REFINING_PASSES = 7;
/** Triangles that are enough to tell the outline of a lump. */
const SAMPLES = 400;

/** A closed part of the solid: triangles over the shared vertices. */
export interface Lump {
  readonly corners: number[];
  /** By triangle: 0 on the skin the solid came with, else the break it belongs to. */
  readonly tags: number[];
  readonly volume: number;
  readonly area: number;
  readonly center: Vector;
}

/** A surface that parts a lump: a plane with relief, over a right-handed frame u, v, normal. */
export interface Break {
  readonly u: Vector;
  readonly v: Vector;
  readonly normal: Vector;
  readonly offset: number;
  readonly relief: Relief;
  /** Distance between the vertices of the fresh face. */
  readonly spacing: number;
  readonly tag: number;
}

export interface Parting {
  readonly below: Lump[];
  readonly above: Lump[];
}

export const pairKey = (a: number, b: number): number => (a < b ? a * PAIR + b : b * PAIR + a);

function jitter(row: number, column: number, salt: number): number {
  let value = Math.imul(row, 374761393) ^ Math.imul(column, 668265263) ^ Math.imul(salt + 1, 1274126177);
  value = Math.imul(value ^ (value >>> 13), 1274126177);
  return ((value ^ (value >>> 16)) >>> 0) / 4294967296 - 0.5;
}

/** The vertices of a solid while it is being broken; lumps share them, so that neighbours fit exactly. */
export class Rubble {
  /** Three numbers a point. */
  readonly points: number[] = [];
  /** Point of each vertex; seams have several vertices at one point. */
  readonly pointOf: number[] = [];
  private readonly data: number[] = [];
  private readonly width: number;
  private levels = new Float64Array(0);
  private seen = new Int32Array(0);
  private round = 0;
  /** Points at the ends of edges being split, by pass. */
  private ends = new Int32Array(0);
  private mark = 0;
  private parents = new Int32Array(0);

  constructor(private readonly mesh: StoneMeshData, fresh?: Float32Array, occlusion?: Float32Array) {
    const scanned = mesh.scanGains !== undefined && mesh.scanColors !== undefined;
    this.width = scanned ? SCAN + SCAN_WIDTH : SCAN;
    const rows = new Map<number, number[]>();
    const count = mesh.positions.length / 3;
    for (let vertex = 0; vertex < count; vertex += 1) {
      const [x, y, z] = [mesh.positions[vertex * 3], mesh.positions[vertex * 3 + 1], mesh.positions[vertex * 3 + 2]];
      const key = Math.round(x * WELD) * PAIR + Math.round(y * WELD);
      const row = rows.get(key) ?? [];
      rows.set(key, row);
      let point = row.find((other) => Math.abs(this.points[other * 3 + 2] - z) < 1 / WELD);
      if (point === undefined) {
        point = this.points.length / 3;
        this.points.push(x, y, z);
        row.push(point);
      }
      this.pointOf.push(point);
      this.data.push(mesh.normals[vertex * 3], mesh.normals[vertex * 3 + 1], mesh.normals[vertex * 3 + 2]);
      for (const name of SCALARS) {
        this.data.push(mesh[name][vertex]);
      }
      this.data.push(fresh?.[vertex] ?? 0, occlusion?.[vertex] ?? 0);
      if (scanned) {
        for (const stream of [mesh.scanGains!, mesh.scanColors!]) {
          this.data.push(stream[vertex * 3], stream[vertex * 3 + 1], stream[vertex * 3 + 2]);
        }
        this.data.push(mesh.scanShares?.[vertex] ?? mesh.scanShare ?? 0);
      }
    }
  }

  /** The solid as closed lumps, one for each body it is made of. */
  whole(): Lump[] {
    const corners: number[] = [];
    const { indices } = this.mesh;
    for (let at = 0; at < indices.length; at += 3) {
      this.addTriangle(corners, indices[at], indices[at + 1], indices[at + 2]);
    }
    this.close(corners);
    return this.separate(corners, new Array<number>(corners.length / 3).fill(0));
  }

  private addTriangle(corners: number[], a: number, b: number, c: number): boolean {
    const [p, q, r] = [this.pointOf[a], this.pointOf[b], this.pointOf[c]];
    if (p === q || q === r || r === p) {
      return false;
    }
    corners.push(a, b, c);
    return true;
  }

  addPoint(x: number, y: number, z: number): number {
    this.points.push(x, y, z);
    return this.points.length / 3 - 1;
  }

  /** A vertex like another at a point of its own, with its facing. */
  private addLike(source: number, point: number, normal: Vector): number {
    const from = source * this.width;
    this.pointOf.push(point);
    this.data.push(...normal);
    for (let at = FIRST_SCALAR; at < this.width; at += 1) {
      this.data.push(this.data[from + at]);
    }
    return this.pointOf.length - 1;
  }

  /** A vertex between two others. */
  private addBetween(a: number, b: number, share: number, point: number): number {
    const { data, width } = this;
    const [from, to, into] = [a * width, b * width, data.length];
    for (let at = 0; at < width; at += 1) {
      data.push(data[from + at] + (data[to + at] - data[from + at]) * share);
    }
    const length = Math.hypot(data[into], data[into + 1], data[into + 2]);
    if (length > 1e-6) {
      for (let axis = NORMAL; axis < 3; axis += 1) {
        data[into + axis] /= length;
      }
    } else {
      for (let axis = NORMAL; axis < 3; axis += 1) {
        data[into + axis] = data[from + axis];
      }
    }
    this.pointOf.push(point);
    return this.pointOf.length - 1;
  }

  /** Fill holes, such as the open foot of a rock that was built to stand on the ground. */
  private close(corners: number[]): void {
    const spare = new Map<number, number>();
    const vertexAt = new Map<number, number>();
    for (let at = 0; at < corners.length; at += 3) {
      for (let corner = 0; corner < 3; corner += 1) {
        const a = this.pointOf[corners[at + corner]];
        const b = this.pointOf[corners[at + ((corner + 1) % 3)]];
        const key = pairKey(a, b);
        spare.set(key, (spare.get(key) ?? 0) + (a < b ? 1 : -1));
      }
    }
    /** Edges the filling needs, by the point they start from. */
    const wanted = new Map<number, number[]>();
    for (const [key, excess] of spare) {
      if (excess !== 0) {
        const [low, high] = [Math.floor(key / PAIR), key % PAIR];
        const [from, to] = excess > 0 ? [high, low] : [low, high];
        for (let copy = 0; copy < Math.abs(excess); copy += 1) {
          wanted.set(from, [...(wanted.get(from) ?? []), to]);
        }
      }
    }
    if (wanted.size === 0) {
      return;
    }
    corners.forEach((vertex) => vertexAt.set(this.pointOf[vertex], vertex));
    for (const start of wanted.keys()) {
      while ((wanted.get(start)?.length ?? 0) > 0) {
        const path = [start];
        const places = new Map([[start, 0]]);
        for (;;) {
          const next = wanted.get(path[path.length - 1])?.pop();
          if (next === undefined) {
            break;
          }
          const known = places.get(next);
          if (known === undefined) {
            places.set(next, path.length);
            path.push(next);
            continue;
          }
          const loop = path.splice(known);
          loop.forEach((point) => places.delete(point));
          this.fillLoop(corners, loop, vertexAt);
          if (loop[0] === start && path.length === 0) {
            break;
          }
          places.set(next, path.length);
          path.push(next);
        }
      }
    }
  }

  private fillLoop(corners: number[], loop: readonly number[], vertexAt: ReadonlyMap<number, number>): void {
    if (loop.length < 3) {
      return;
    }
    const { points } = this;
    const at = (index: number, axis: number): number => points[loop[index % loop.length] * 3 + axis];
    const [normal, middle] = [[0, 0, 0], [0, 0, 0]];
    loop.forEach((_, index) => {
      for (let axis = 0; axis < 3; axis += 1) {
        const [s, t] = [(axis + 1) % 3, (axis + 2) % 3];
        normal[axis] += (at(index, s) - at(index + 1, s)) * (at(index, t) + at(index + 1, t));
        middle[axis] += at(index, axis) / loop.length;
      }
    });
    const length = Math.hypot(normal[0], normal[1], normal[2]);
    const facing: Vector = length > 1e-12 ? [normal[0] / length, normal[1] / length, normal[2] / length] : [0, -1, 0];
    const vertices = loop.map((point) => this.addLike(vertexAt.get(point)!, point, facing));
    if (loop.length === 3) {
      this.addTriangle(corners, vertices[0], vertices[1], vertices[2]);
      return;
    }
    const [u, v] = frameOf(facing);
    const flat = (axis: Vector): number[] => loop.map((_, index) => at(index, 0) * axis[0] + at(index, 1) * axis[1] + at(index, 2) * axis[2]);
    const filling = length > 1e-12 ? fillOutline(flat(u), flat(v), loop.flatMap((_, index) => [index, (index + 1) % loop.length])) : undefined;
    if (filling !== undefined && filling.length === (loop.length - 2) * 3) {
      for (let index = 0; index < filling.length; index += 3) {
        this.addTriangle(corners, vertices[filling[index]], vertices[filling[index + 1]], vertices[filling[index + 2]]);
      }
      return;
    }
    const hub = this.addLike(vertices[0], this.addPoint(middle[0], middle[1], middle[2]), facing);
    vertices.forEach((vertex, index) => this.addTriangle(corners, hub, vertex, vertices[(index + 1) % loop.length]));
  }

  /** Bodies of a set of triangles that hang together; inner shells stay with the largest. */
  private separate(corners: number[], tags: number[]): Lump[] {
    const { pointOf } = this;
    if (this.parents.length < this.points.length / 3) {
      this.parents = new Int32Array(this.points.length);
    }
    const parent = this.parents;
    for (const vertex of corners) {
      parent[pointOf[vertex]] = pointOf[vertex];
    }
    const root = (point: number): number => {
      let top = point;
      while (parent[top] !== top) {
        parent[top] = parent[parent[top]];
        top = parent[top];
      }
      return top;
    };
    for (let at = 0; at < corners.length; at += 3) {
      const a = root(pointOf[corners[at]]);
      parent[root(pointOf[corners[at + 1]])] = a;
      parent[root(pointOf[corners[at + 2]])] = a;
    }
    const whole = root(pointOf[corners[0]]);
    if (corners.every((vertex) => root(pointOf[vertex]) === whole)) {
      return [this.measured(corners, tags)];
    }
    const bodies = new Map<number, { corners: number[]; tags: number[] }>();
    for (let at = 0; at < corners.length; at += 3) {
      const key = root(this.pointOf[corners[at]]);
      let body = bodies.get(key);
      if (body === undefined) {
        body = { corners: [], tags: [] };
        bodies.set(key, body);
      }
      body.corners.push(corners[at], corners[at + 1], corners[at + 2]);
      body.tags.push(tags[at / 3]);
    }
    const lumps = [...bodies.values()].map((body) => this.measured(body.corners, body.tags)).sort((a, b) => b.volume - a.volume);
    const [largest, ...others] = lumps;
    const shells = others.filter(({ volume }) => volume < 0);
    const solids = others.filter(({ volume }) => volume >= 0);
    if (shells.length === 0) {
      return [largest, ...solids];
    }
    return [
      this.measured([largest, ...shells].flatMap((lump) => lump.corners), [largest, ...shells].flatMap((lump) => lump.tags)),
      ...solids
    ];
  }

  private measured(corners: number[], tags: number[]): Lump {
    const { points, pointOf } = this;
    const first = pointOf[corners[0]] * 3;
    const ox = points[first];
    const oy = points[first + 1];
    const oz = points[first + 2];
    let volume = 0;
    let area = 0;
    let x = 0;
    let y = 0;
    let z = 0;
    for (let at = 0; at < corners.length; at += 3) {
      const a = pointOf[corners[at]] * 3;
      const b = pointOf[corners[at + 1]] * 3;
      const c = pointOf[corners[at + 2]] * 3;
      const ax = points[a] - ox;
      const ay = points[a + 1] - oy;
      const az = points[a + 2] - oz;
      const bx = points[b] - ox;
      const by = points[b + 1] - oy;
      const bz = points[b + 2] - oz;
      const cx = points[c] - ox;
      const cy = points[c + 1] - oy;
      const cz = points[c + 2] - oz;
      const part = (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
      volume += part;
      const nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay);
      const ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
      const nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      area += Math.sqrt(nx * nx + ny * ny + nz * nz) / 2;
      x += (part * (ax + bx + cx)) / 4;
      y += (part * (ay + by + cy)) / 4;
      z += (part * (az + bz + cz)) / 4;
    }
    const inverse = Math.abs(volume) > 1e-15 ? 1 / volume : 0;
    return { corners, tags, volume, area, center: [ox + x * inverse, oy + y * inverse, oz + z * inverse] };
  }

  /** Least and greatest reach of a lump along a direction, to within a triangle. */
  extent({ corners }: Lump, [x, y, z]: Vector): readonly [number, number] {
    const { points, pointOf } = this;
    let least = Infinity;
    let most = -Infinity;
    // One corner a triangle meets nearly every point; all three meet each about six times.
    for (let corner = 0; corner < corners.length; corner += 3) {
      const at = pointOf[corners[corner]] * 3;
      const reach = points[at] * x + points[at + 1] * y + points[at + 2] * z;
      least = reach < least ? reach : least;
      most = reach > most ? reach : most;
    }
    return [least, most];
  }

  /** The end of a lump with the least surface beyond a share of its length, among both ends of some directions. */
  thinnestEnd({ corners }: Lump, directions: readonly Vector[], from: number): { readonly direction: Vector; readonly reach: number; readonly share: number } {
    const { points, pointOf } = this;
    const step = Math.max(1, Math.floor(corners.length / 3 / SAMPLES));
    const samples: number[] = [];
    let total = 0;
    for (let at = 0; at < corners.length; at += step * 3) {
      const a = pointOf[corners[at]] * 3;
      const b = pointOf[corners[at + 1]] * 3;
      const c = pointOf[corners[at + 2]] * 3;
      const ux = points[b] - points[a];
      const uy = points[b + 1] - points[a + 1];
      const uz = points[b + 2] - points[a + 2];
      const vx = points[c] - points[a];
      const vy = points[c + 1] - points[a + 1];
      const vz = points[c + 2] - points[a + 2];
      const nx = uy * vz - uz * vy;
      const ny = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      const area = Math.sqrt(nx * nx + ny * ny + nz * nz);
      total += area;
      samples.push(points[a], points[a + 1], points[a + 2], area);
    }
    let best = { direction: directions[0], reach: 0, share: Infinity };
    for (const direction of directions) {
      const [x, y, z] = direction;
      let least = Infinity;
      let most = -Infinity;
      for (let at = 0; at < samples.length; at += 4) {
        const reach = samples[at] * x + samples[at + 1] * y + samples[at + 2] * z;
        least = reach < least ? reach : least;
        most = reach > most ? reach : most;
      }
      const high = least + (most - least) * from;
      const low = most - (most - least) * from;
      let above = 0;
      let below = 0;
      for (let at = 0; at < samples.length; at += 4) {
        const reach = samples[at] * x + samples[at + 1] * y + samples[at + 2] * z;
        above += reach > high ? samples[at + 3] : 0;
        below += reach < low ? samples[at + 3] : 0;
      }
      if (above / total < best.share) {
        best = { direction, reach: high, share: above / total };
      }
      if (below / total < best.share) {
        best = { direction: [-x, -y, -z], reach: -low, share: below / total };
      }
    }
    return best;
  }

  /** Height of a point over a break, worked out once a round. */
  private levelOf(point: number, { u, v, normal, offset, relief }: Break): number {
    if (this.seen[point] === this.round) {
      return this.levels[point];
    }
    const { points } = this;
    const x = points[point * 3];
    const y = points[point * 3 + 1];
    const z = points[point * 3 + 2];
    const height =
      x * normal[0] + y * normal[1] + z * normal[2] - offset - relief(x * u[0] + y * u[1] + z * u[2], x * v[0] + y * v[1] + z * v[2]);
    this.seen[point] = this.round;
    return (this.levels[point] = Math.abs(height) < 1e-9 ? 1e-9 : height);
  }

  private startRound(): void {
    const room = this.points.length / 3;
    this.round += 1;
    if (room * 2 > this.seen.length) {
      this.seen = new Int32Array(room * 3 + 4096);
      this.levels = new Float64Array(room * 3 + 4096);
      this.ends = new Int32Array(room * 3 + 4096);
      this.round = 1;
      this.mark = 0;
    }
  }

  /** Split long edges near a break, which leaves the shape alone and lets the crack follow the relief. */
  private refine({ corners, tags }: Lump, surface: Break): Pick<Lump, 'corners' | 'tags'> {
    const { points, pointOf } = this;
    const longest = (surface.spacing * 1.5) ** 2;
    const margin = surface.spacing * 0.2;
    let current = { corners, tags };
    for (let pass = 0; pass < REFINING_PASSES; pass += 1) {
      const middles = new Map<number, number>();
      const source = current.corners;
      const mark = (from: number, to: number): void => {
        const [p, q] = [from * 3, to * 3];
        const dx = points[p] - points[q];
        const dy = points[p + 1] - points[q + 1];
        const dz = points[p + 2] - points[q + 2];
        if (dx * dx + dy * dy + dz * dz > longest) {
          const key = pairKey(from, to);
          if (!middles.has(key)) {
            middles.set(key, this.addPoint((points[p] + points[q]) / 2, (points[p + 1] + points[q + 1]) / 2, (points[p + 2] + points[q + 2]) / 2));
          }
        }
      };
      for (let at = 0; at < source.length; at += 3) {
        const a = pointOf[source[at]];
        const b = pointOf[source[at + 1]];
        const c = pointOf[source[at + 2]];
        const p = this.levelOf(a, surface);
        const q = this.levelOf(b, surface);
        const r = this.levelOf(c, surface);
        if ((p > margin && q > margin && r > margin) || (p < -margin && q < -margin && r < -margin)) {
          continue;
        }
        mark(a, b);
        mark(b, c);
        mark(c, a);
      }
      if (middles.size === 0) {
        break;
      }
      this.growRound();
      current = this.splitEdges(current, middles);
    }
    return current;
  }

  /** Split edges at the given points, by pair of ends; triangles on both sides follow. */
  splitEdges({ corners, tags }: Pick<Lump, 'corners' | 'tags'>, middles: ReadonlyMap<number, number>): Pick<Lump, 'corners' | 'tags'> {
    const { pointOf } = this;
    this.mark += 1;
    for (const key of middles.keys()) {
      this.ends[Math.floor(key / PAIR)] = this.mark;
      this.ends[key % PAIR] = this.mark;
    }
    const halves = new Map<number, number>();
    const half = (a: number, b: number): number => {
      const [p, q] = [pointOf[a], pointOf[b]];
      if (this.ends[p] !== this.mark || this.ends[q] !== this.mark) {
        return -1;
      }
      const point = middles.get(pairKey(p, q));
      if (point === undefined) {
        return -1;
      }
      const key = pairKey(a, b);
      let vertex = halves.get(key);
      if (vertex === undefined) {
        vertex = this.addBetween(a, b, 0.5, point);
        halves.set(key, vertex);
      }
      return vertex;
    };
    const next = { corners: [] as number[], tags: [] as number[] };
    let tag = 0;
    const add = (a: number, b: number, c: number): void => {
      next.corners.push(a, b, c);
      next.tags.push(tag);
    };
    for (let at = 0; at < corners.length; at += 3) {
      tag = tags[at / 3];
      let a = corners[at];
      let b = corners[at + 1];
      let c = corners[at + 2];
      let ab = half(a, b);
      let bc = half(b, c);
      let ca = half(c, a);
      const split = (ab >= 0 ? 1 : 0) + (bc >= 0 ? 1 : 0) + (ca >= 0 ? 1 : 0);
      if (split === 0) {
        add(a, b, c);
      } else if (split === 3) {
        add(a, ab, ca);
        add(ab, b, bc);
        add(ca, bc, c);
        add(ab, bc, ca);
      } else {
        // Turn the triangle until its only split, or only whole, edge comes first.
        while (split === 1 ? ab < 0 : ab >= 0) {
          [a, b, c, ab, bc, ca] = [b, c, a, bc, ca, ab];
        }
        if (split === 1) {
          add(a, ab, c);
          add(ab, b, c);
        } else {
          add(ca, bc, c);
          add(a, b, bc);
          add(a, bc, ca);
        }
      }
    }
    return next;
  }

  growRound(): void {
    if (this.points.length / 3 > this.seen.length) {
      const [seen, levels] = [this.seen, this.levels];
      this.seen = new Int32Array(this.points.length);
      this.levels = new Float64Array(this.points.length);
      this.ends = new Int32Array(this.points.length);
      this.seen.set(seen);
      this.levels.set(levels);
    }
  }

  /** Part a lump along a surface; undefined when that leaves nothing on a side or cannot be closed. */
  part(lump: Lump, surface: Break): Parting | undefined {
    this.startRound();
    const { points, pointOf } = this;
    const { corners, tags } = this.refine(lump, surface);
    const sides = [
      { corners: [] as number[], tags: [] as number[] },
      { corners: [] as number[], tags: [] as number[] }
    ] as const;
    const crossings = new Map<number, number>();
    const vertices = new Map<number, number>();
    const cross = (from: number, to: number): number => {
      const [a, b] = pointOf[from] < pointOf[to] ? [from, to] : [to, from];
      const [p, q] = [pointOf[a], pointOf[b]];
      const key = pairKey(p, q);
      const share = Math.min(0.998, Math.max(0.002, this.levels[p] / (this.levels[p] - this.levels[q])));
      let point = crossings.get(key);
      if (point === undefined) {
        const [x, y, z] = [0, 1, 2].map((axis) => points[p * 3 + axis] + (points[q * 3 + axis] - points[p * 3 + axis]) * share);
        point = this.addPoint(x, y, z);
        crossings.set(key, point);
      }
      const seam = pairKey(a, b);
      let vertex = vertices.get(seam);
      if (vertex === undefined) {
        vertex = this.addBetween(a, b, share, point);
        vertices.set(seam, vertex);
      }
      return vertex;
    };
    const outline: number[] = [];
    const like: number[] = [];
    const placeOf = new Map<number, number>();
    const place = (vertex: number): number => {
      const point = pointOf[vertex];
      let index = placeOf.get(point);
      if (index === undefined) {
        index = placeOf.size;
        placeOf.set(point, index);
        like.push(vertex);
      }
      return index;
    };
    for (let at = 0; at < corners.length; at += 3) {
      let a = corners[at];
      let b = corners[at + 1];
      let c = corners[at + 2];
      const tag = tags[at / 3];
      const overA = this.levelOf(pointOf[a], surface) > 0;
      const overB = this.levelOf(pointOf[b], surface) > 0;
      const overC = this.levelOf(pointOf[c], surface) > 0;
      const count = (overA ? 1 : 0) + (overB ? 1 : 0) + (overC ? 1 : 0);
      if (count === 0 || count === 3) {
        const side = sides[count === 0 ? 0 : 1];
        side.corners.push(a, b, c);
        side.tags.push(tag);
        continue;
      }
      // Turn the triangle until the corner that is alone on its side comes first.
      const alone = count === 1;
      if (overA !== alone) {
        [a, b, c] = overB === alone ? [b, c, a] : [c, a, b];
      }
      const [ab, ca] = [cross(a, b), cross(c, a)];
      const [own, rest] = count === 1 ? [sides[1], sides[0]] : [sides[0], sides[1]];
      own.corners.push(a, ab, ca);
      own.tags.push(tag);
      const reach = (from: number, to: number): number =>
        [0, 1, 2].reduce((sum, axis) => sum + (points[pointOf[from] * 3 + axis] - points[pointOf[to] * 3 + axis]) ** 2, 0);
      if (reach(ab, c) < reach(b, ca)) {
        rest.corners.push(ab, b, c, ab, c, ca);
      } else {
        rest.corners.push(ab, b, ca, b, c, ca);
      }
      rest.tags.push(tag, tag);
      // The face that closes the lower side runs against the skin it meets.
      const [p, q] = [place(ab), place(ca)];
      outline.push(...(count === 1 ? [p, q] : [q, p]));
    }
    if (outline.length < 6 || sides[0].corners.length === 0 || sides[1].corners.length === 0) {
      return undefined;
    }
    if (!this.cap(surface, outline, like, sides)) {
      return undefined;
    }
    const bodies = sides.map((side) => this.separate(side.corners, side.tags));
    const crumb = CRUMB * lump.volume;
    if (bodies.every((side) => side.every(({ volume }) => volume >= crumb))) {
      return { below: bodies[0], above: bodies[1] };
    }
    const [below, above] = [0, 1].map((side) =>
      this.absorb(
        bodies[side].filter(({ volume }) => volume >= crumb),
        bodies[1 - side].filter(({ volume }) => volume < crumb),
        surface.tag
      )
    );
    if (below.length === 0 || above.length === 0) {
      return undefined;
    }
    return { below, above };
  }

  /** Join crumbs to the bodies across the break they came from; the face between them goes. */
  private absorb(bodies: readonly Lump[], crumbs: readonly Lump[], tag: number): Lump[] {
    if (bodies.length === 0 || crumbs.length === 0) {
      return [...bodies];
    }
    const nameOf = (corners: readonly number[], at: number): string =>
      [0, 1, 2]
        .map((corner) => this.pointOf[corners[at + corner]])
        .sort((a, b) => a - b)
        .join();
    const gone = new Set<string>();
    const joined = { corners: [] as number[], tags: [] as number[] };
    const keep = ({ corners, tags }: Lump, skip: (triangle: number) => boolean): void =>
      tags.forEach((own, triangle) => {
        if (!skip(triangle)) {
          joined.corners.push(...corners.slice(triangle * 3, triangle * 3 + 3));
          joined.tags.push(own);
        }
      });
    for (const crumb of crumbs) {
      keep(crumb, (triangle) => {
        if (crumb.tags[triangle] !== tag) {
          return false;
        }
        gone.add(nameOf(crumb.corners, triangle * 3));
        return true;
      });
    }
    for (const body of bodies) {
      keep(body, (triangle) => body.tags[triangle] === tag && gone.has(nameOf(body.corners, triangle * 3)));
    }
    return this.separate(joined.corners, joined.tags);
  }

  /** Close both sides of a break with one face that they share. */
  private cap(surface: Break, outline: number[], like: readonly number[], sides: readonly [Pick<Lump, 'corners' | 'tags'>, Pick<Lump, 'corners' | 'tags'>]): boolean {
    const { points, pointOf } = this;
    const { u, v, normal, offset, relief, spacing, tag } = surface;
    const xs: number[] = [];
    const ys: number[] = [];
    for (const vertex of like) {
      const at = pointOf[vertex] * 3;
      xs.push(points[at] * u[0] + points[at + 1] * u[1] + points[at + 2] * u[2]);
      ys.push(points[at] * v[0] + points[at + 1] * v[1] + points[at + 2] * v[2]);
    }
    const rim = xs.length;
    scatter(xs, ys, outline, spacing, tag);
    const filling = fillOutline(xs, ys, outline);
    if (filling === undefined || filling.length === 0) {
      return false;
    }
    const inner = xs.slice(rim).map((x, index) => {
      const y = ys[rim + index];
      const height = offset + relief(x, y);
      return this.addPoint(x * u[0] + y * v[0] + height * normal[0], x * u[1] + y * v[1] + height * normal[1], x * u[2] + y * v[2] + height * normal[2]);
    });
    const { width, data } = this;
    const bare = (point: number, facing: Vector): number => {
      this.pointOf.push(point);
      data.push(...facing);
      for (let at = FIRST_SCALAR; at < width; at += 1) {
        data.push(at === FRESH || (at >= SCAN && at < SCAN + 3) ? 1 : 0);
      }
      return this.pointOf.length - 1;
    };
    const flipped: Vector = [-normal[0], -normal[1], -normal[2]];
    [normal, flipped].forEach((facing, side) => {
      const vertices = [...like.map((vertex) => bare(pointOf[vertex], facing)), ...inner.map((point) => bare(point, facing))];
      const { corners, tags } = sides[side];
      for (let at = 0; at < filling.length; at += 3) {
        const [a, b, c] = [vertices[filling[at]], vertices[filling[at + 1]], vertices[filling[at + 2]]];
        corners.push(a, ...(side === 0 ? [b, c] : [c, b]));
        tags.push(tag);
      }
    });
    return true;
  }

  /** Read a vertex; `scan` starts at the gains. */
  read(vertex: number): { readonly normal: number; readonly scalars: number; readonly fresh: number; readonly scan: number; readonly data: readonly number[] } {
    const base = vertex * this.width;
    return { normal: base, scalars: base + FIRST_SCALAR, fresh: base + FRESH, scan: this.width > SCAN ? base + SCAN : -1, data: this.data };
  }

  static readonly scalars: readonly Scalar[] = SCALARS;
}

/** Two directions that make a right-handed frame with a normal; the second is as upright as it can be. */
export function frameOf([x, y, z]: Vector): readonly [Vector, Vector] {
  const upright = Math.abs(y) < 0.999;
  const [vx, vy, vz] = upright ? [-y * x, 1 - y * y, -y * z] : [1 - x * x, -x * y, -x * z];
  const length = Math.sqrt(vx * vx + vy * vy + vz * vz);
  const v: Vector = [vx / length, vy / length, vz / length];
  return [[v[1] * z - v[2] * y, v[2] * x - v[0] * z, v[0] * y - v[1] * x], v];
}

/** Spread points over the inside of an outline, clear of its edge. */
function scatter(xs: number[], ys: number[], outline: readonly number[], spacing: number, salt: number): void {
  let [left, right, bottom, top] = [Infinity, -Infinity, Infinity, -Infinity];
  for (let index = 0; index < xs.length; index += 1) {
    left = Math.min(left, xs[index]);
    right = Math.max(right, xs[index]);
    bottom = Math.min(bottom, ys[index]);
    top = Math.max(top, ys[index]);
  }
  const lift = spacing * 0.866;
  const [columns, rows] = [Math.ceil((right - left) / spacing) + 2, Math.ceil((top - bottom) / lift) + 1];
  const taken = new Uint8Array(columns * rows);
  const crossings: number[][] = Array.from({ length: rows }, () => []);
  const clear = spacing * 0.55;
  const rowAt = (y: number): number => (y - bottom) / lift;
  const startOf = (row: number): number => left + (row % 2) * spacing * 0.5;
  for (let at = 0; at < outline.length; at += 2) {
    const [ax, ay, bx, by] = [xs[outline[at]], ys[outline[at]], xs[outline[at + 1]], ys[outline[at + 1]]];
    const [low, high] = [Math.min(ay, by), Math.max(ay, by)];
    const [dx, dy] = [bx - ax, by - ay];
    const square = dx * dx + dy * dy || 1;
    for (let row = Math.max(0, Math.ceil(rowAt(low - clear))); row <= Math.min(rows - 1, Math.floor(rowAt(high + clear))); row += 1) {
      const y = bottom + row * lift;
      if (y >= low && y < high) {
        crossings[row].push(ax + (dx * (y - ay)) / dy);
      }
      const from = Math.max(0, Math.ceil((Math.min(ax, bx) - clear - startOf(row)) / spacing));
      const to = Math.min(columns - 1, Math.floor((Math.max(ax, bx) + clear - startOf(row)) / spacing));
      for (let column = from; column <= to; column += 1) {
        const x = startOf(row) + column * spacing;
        const share = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / square));
        if ((x - ax - dx * share) ** 2 + (y - ay - dy * share) ** 2 < clear * clear) {
          taken[row * columns + column] = 1;
        }
      }
    }
  }
  for (let row = 0; row < rows; row += 1) {
    const spans = crossings[row].sort((a, b) => a - b);
    for (let span = 0; span + 1 < spans.length; span += 2) {
      const from = Math.max(0, Math.ceil((spans[span] - startOf(row)) / spacing));
      for (let column = from; column < columns; column += 1) {
        const x = startOf(row) + column * spacing;
        if (x >= spans[span + 1]) {
          break;
        }
        if (taken[row * columns + column] === 0) {
          xs.push(x + jitter(row, column, salt) * spacing * 0.6);
          ys.push(bottom + row * lift + jitter(column, row, salt + 977) * spacing * 0.6);
        }
      }
    }
  }
}
