import { MATERIAL_CONFIG } from '../config/materialConfig';
import { fingerprintMesh, type StoneMeshData } from '../world/stones/StoneGeometry';
import { mixStoneUint32 } from '../world/stones/StoneRandom';
import { fieldNoise } from '../world/stones/formation/FieldNoise';
import type { Point, RockShard, Solid } from './MiningTypes';
import { Rubble, type Lump } from './Rubble';

/** Faces of a break that meet at less than this share a normal; wider folds stay crisp. */
const SMOOTH = Math.cos((24 * Math.PI) / 180);
const MOST_VERTICES = 65535;
const FRESH = { tone: 0.8, mineral: 0.62, weathering: 0.5, arris: 0.75, bare: -1 } as const;
const HULL_BANDS = [1, 5, 9, 9, 5, 1] as const;

const HULL_DIRECTIONS: readonly Point[] = HULL_BANDS.flatMap((count, band) => {
  const slope = (band / (HULL_BANDS.length - 1)) * Math.PI;
  return Array.from({ length: count }, (_, index): Point => {
    const turn = ((index + (band % 2) * 0.5) / count) * Math.PI * 2;
    return [Math.sin(slope) * Math.cos(turn), Math.cos(slope), Math.sin(slope) * Math.sin(turn)];
  });
});

/** Corners of a small convex hull: the furthest vertex in each of a few directions. */
function hullOf(positions: Float32Array): Float32Array {
  const corners = new Set<number>();
  for (const [x, y, z] of HULL_DIRECTIONS) {
    let furthest = 0;
    let most = -Infinity;
    for (let at = 0; at < positions.length; at += 3) {
      const reach = positions[at] * x + positions[at + 1] * y + positions[at + 2] * z;
      if (reach > most) {
        furthest = at;
        most = reach;
      }
    }
    corners.add(furthest);
  }
  return Float32Array.from([...corners].flatMap((at) => [positions[at], positions[at + 1], positions[at + 2]]));
}

interface Corner {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly vertex: number;
}

type Streams = Record<(typeof Rubble.scalars)[number], number[]>;

class ShardBuilder {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly fresh: number[] = [];
  readonly occlusion: number[] = [];
  readonly gains: number[] = [];
  readonly colors: number[] = [];
  readonly shares: number[] = [];
  readonly indices: number[] = [];
  readonly scalars = Object.fromEntries(Rubble.scalars.map((name) => [name, [] as number[]])) as Streams;

  constructor(private readonly rubble: Rubble) {}

  /** Copy a vertex as it is. */
  add(vertex: number): number {
    const { points, pointOf } = this.rubble;
    const { data, normal, scalars, fresh, scan } = this.rubble.read(vertex);
    const at = pointOf[vertex] * 3;
    this.positions.push(points[at], points[at + 1], points[at + 2]);
    this.normals.push(data[normal], data[normal + 1], data[normal + 2]);
    for (let index = 0; index < Rubble.scalars.length; index += 1) {
      this.scalars[Rubble.scalars[index]].push(data[scalars + index]);
    }
    this.fresh.push(data[fresh]);
    this.occlusion.push(data[fresh + 1]);
    if (scan >= 0) {
      this.gains.push(data[scan], data[scan + 1], data[scan + 2]);
      this.colors.push(data[scan + 3], data[scan + 4], data[scan + 5]);
      this.shares.push(data[scan + 6]);
    }
    return this.fresh.length - 1;
  }
}

/** Give a face made by breaking its facing, with crisp folds, and the look of clean raw rock. */
function addFreshFaces(builder: ShardBuilder, rubble: Rubble, { corners, tags }: Lump, seed: number, layers: number, origin: Point): void {
  const { points, pointOf } = rubble;
  const triangles = tags.flatMap((tag, index) => (tag > 0 ? [index * 3] : []));
  const groups = new Map<number, Corner[]>();
  const { positions, normals, scalars } = builder;
  /** How far the face around a point lies above or below it, and the length that was measured over. */
  const bend = { rise: [] as number[], reach: [] as number[] };
  const first = builder.fresh.length;
  const rim = new Set<number>();
  tags.forEach((tag, index) => {
    if (tag === 0) {
      for (let corner = 0; corner < 3; corner += 1) {
        rim.add(pointOf[corners[index * 3 + corner]]);
      }
    }
  });
  triangles.forEach((at) => {
    const a = pointOf[corners[at]] * 3;
    const b = pointOf[corners[at + 1]] * 3;
    const c = pointOf[corners[at + 2]] * 3;
    const ux = points[b] - points[a];
    const uy = points[b + 1] - points[a + 1];
    const uz = points[b + 2] - points[a + 2];
    const vx = points[c] - points[a];
    const vy = points[c + 1] - points[a + 1];
    const vz = points[c + 2] - points[a + 2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const area = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    nx /= area;
    ny /= area;
    nz /= area;
    for (let corner = 0; corner < 3; corner += 1) {
      const source = corners[at + corner];
      const point = pointOf[source];
      let found = groups.get(point);
      if (found === undefined) {
        found = [];
        groups.set(point, found);
      }
      let group = found.find((other) => other.x * nx + other.y * ny + other.z * nz > SMOOTH);
      if (group === undefined) {
        group = { x: nx, y: ny, z: nz, vertex: builder.add(source) };
        normals.fill(0, group.vertex * 3, group.vertex * 3 + 3);
        found.push(group);
        bend.rise.push(0);
        bend.reach.push(0);
      }
      normals[group.vertex * 3] += nx * area;
      normals[group.vertex * 3 + 1] += ny * area;
      normals[group.vertex * 3 + 2] += nz * area;
      builder.indices.push(group.vertex);
    }
  });
  for (const at of triangles) {
    for (let corner = 0; corner < 3; corner += 1) {
      const from = pointOf[corners[at + corner]];
      const to = pointOf[corners[at + ((corner + 1) % 3)]];
      const dx = points[to * 3] - points[from * 3];
      const dy = points[to * 3 + 1] - points[from * 3 + 1];
      const dz = points[to * 3 + 2] - points[from * 3 + 2];
      const length = Math.sqrt(dx * dx + dy * dy + dz * dz);
      for (const { x, y, z, vertex } of groups.get(from)!) {
        bend.rise[vertex - first] += x * dx + y * dy + z * dz;
        bend.reach[vertex - first] += length;
      }
    }
  }
  for (const [point, found] of groups) {
    const edge = rim.has(point) || found.length > 1;
    for (const { vertex } of found) {
      const at = vertex * 3;
      const length = Math.hypot(normals[at], normals[at + 1], normals[at + 2]) || 1;
      for (let axis = 0; axis < 3; axis += 1) {
        normals[at + axis] /= length;
      }
      const [x, y, z] = [positions[at] + origin[0], positions[at + 1] + origin[1], positions[at + 2] + origin[2]];
      const patch = fieldNoise(x * 3.1, y * 3.1 * layers, z * 3.1, seed);
      const speck = fieldNoise(x * 19, y * 19, z * 19, seed + 7);
      const hollow = Math.max(-1, Math.min(1, (bend.rise[vertex - first] / Math.max(bend.reach[vertex - first], 1e-9)) * 4));
      scalars.tones[vertex] = FRESH.tone + (patch - 0.5) * 0.16 + (speck - 0.5) * 0.14 - hollow * 0.12;
      scalars.minerals[vertex] = FRESH.mineral + (patch - 0.5) * 0.24;
      scalars.weatherings[vertex] = FRESH.weathering;
      scalars.cavities[vertex] = Math.max(0, hollow) * 0.45;
      scalars.wears[vertex] = edge ? FRESH.arris * (0.35 + 0.65 * speck) : Math.max(0, -hollow) * 0.4;
      scalars.bounces[vertex] = 0;
      scalars.mosses[vertex] = FRESH.bare;
    }
  }
}

interface ShardStreams {
  readonly mesh: StoneMeshData;
  readonly fresh: Float32Array;
  readonly occlusion?: Float32Array;
}

function meshOf(solid: Solid, builder: ShardBuilder, center: Point): ShardStreams {
  const vertexCount = builder.fresh.length;
  const positions = new Float32Array(builder.positions);
  for (let at = 0; at < positions.length; at += 1) {
    positions[at] = builder.positions[at] - center[at % 3];
  }
  const streams = Object.fromEntries(Rubble.scalars.map((name) => [name, new Float32Array(builder.scalars[name])])) as Record<(typeof Rubble.scalars)[number], Float32Array>;
  // Whole formations may exceed what 16 bits count; hosts take either width.
  const indices = (vertexCount > MOST_VERTICES ? new Uint32Array(builder.indices) : new Uint16Array(builder.indices)) as Uint16Array;
  const scanned = solid.mesh.scanGains !== undefined && solid.mesh.scanColors !== undefined;
  return {
    mesh: {
      ...solid.mesh,
      ...streams,
      positions,
      normals: new Float32Array(builder.normals),
      indices,
      ...(scanned && {
        scanGains: new Float32Array(builder.gains),
        scanColors: new Float32Array(builder.colors),
        scanShares: new Float32Array(builder.shares)
      }),
      // Measures of the whole rock stay, since stains, bands and moss are laid out by them.
      metrics: { ...solid.mesh.metrics, vertexCount, triangleCount: indices.length / 3, fingerprint: fingerprintMesh(positions, streams.tones) }
    },
    fresh: new Float32Array(builder.fresh),
    ...(solid.occlusion && { occlusion: new Float32Array(builder.occlusion) })
  };
}

/** Copy the skin among a set of triangles as it is; gives the vertex each copy was made of. */
function addSkin(builder: ShardBuilder, { corners, tags }: Pick<Lump, 'corners' | 'tags'>): number[] {
  const copies = new Map<number, number>();
  tags.forEach((tag, triangle) => {
    if (tag > 0) {
      return;
    }
    for (let corner = triangle * 3; corner < triangle * 3 + 3; corner += 1) {
      const source = corners[corner];
      let copy = copies.get(source);
      if (copy === undefined) {
        copy = builder.add(source);
        copies.set(source, copy);
      }
      builder.indices.push(copy);
    }
  });
  return [...copies.keys()];
}

/** A mesh of skin alone, in the space of its solid, with the vertices it was made of. */
export function skinMesh(solid: Solid, rubble: Rubble, skin: Pick<Lump, 'corners' | 'tags'>): ShardStreams & { readonly sources: readonly number[] } {
  const builder = new ShardBuilder(rubble);
  const sources = addSkin(builder, skin);
  return { ...meshOf(solid, builder, [0, 0, 0]), sources };
}

/** Turn a lump into a piece with a mesh of its own. */
export function finishShard(solid: Solid, rubble: Rubble, lump: Lump, id: string, index: number, touching: readonly number[]): RockShard {
  const { breaking, materials, styles } = MATERIAL_CONFIG;
  const material = materials[solid.material];
  const { center, volume } = lump;
  const builder = new ShardBuilder(rubble);
  addSkin(builder, lump);
  const origin = solid.origin ?? [0, 0, 0];
  addFreshFaces(builder, rubble, lump, solid.seed | 0, styles[material.breaks].layers, origin);

  const { mesh, fresh, occlusion } = meshOf(solid, builder, center);
  const generation = solid.generation + 1;
  return {
    id,
    mesh,
    material: solid.material,
    seed: mixStoneUint32((solid.seed ^ Math.imul(index + 1, 0x9e3779b1)) >>> 0),
    generation,
    origin: [origin[0] + center[0], origin[1] + center[1], origin[2] + center[2]],
    center,
    volume,
    mass: volume * material.density,
    fresh,
    ...(occlusion && { occlusion }),
    hull: hullOf(mesh.positions),
    touching,
    pickup: volume < breaking.smallest || generation >= breaking.generations
  };
}

/** A shard's mesh where it was in the whole rock, which keeps its textures and stains in register. */
export function meshInPlace({ mesh, origin = [0, 0, 0] }: Pick<Solid, 'mesh' | 'origin'>): StoneMeshData {
  return { ...mesh, positions: mesh.positions.map((value, at) => value + origin[at % 3]) };
}
