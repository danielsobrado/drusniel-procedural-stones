import { MATERIAL_CONFIG } from '../../config/materialConfig';
import { fingerprintMesh, type StoneMeshData } from '../../world/stones/StoneGeometry';
import { fieldNoise } from '../../world/stones/formation/FieldNoise';
import type { CellTriangle, LatticeSolid } from './LatticeSolid';

const SCALARS = ['tones', 'wears', 'bounces', 'mosses', 'minerals', 'weatherings', 'cavities'] as const;
/** Fresh faces that meet at less than this share a normal, and so do weathered ones. */
const CRISP = Math.cos((26 * Math.PI) / 180);
const SMOOTH = Math.cos((42 * Math.PI) / 180);
const FRESH = { tone: 0.8, mineral: 0.62, weathering: 0.5, arris: 0.75, bare: -1 } as const;
const MOST_SHORT = 65535;

/** A surface with everything the stone material reads. */
export interface CellMesh {
  readonly mesh: StoneMeshData;
  /** By vertex: 0 on the weathered skin, 1 on a broken face. */
  readonly fresh: Float32Array;
  /** By vertex: how closed in the surface is. */
  readonly occlusion: Float32Array;
}

interface Group {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly vertex: number;
}

/** Parts of a surface that hang together, largest first. */
export function connected(triangles: readonly CellTriangle[]): CellTriangle[][] {
  const parent = new Map<number, number>();
  const rootOf = (id: number): number => {
    let root = id;
    while (parent.get(root) !== undefined && parent.get(root) !== root) {
      root = parent.get(root)!;
    }
    parent.set(id, root);
    return root;
  };
  for (const { cells: [a, b, c] } of triangles) {
    const root = rootOf(a);
    parent.set(rootOf(b), root);
    parent.set(rootOf(c), root);
  }
  const parts = new Map<number, CellTriangle[]>();
  for (const triangle of triangles) {
    const root = rootOf(triangle.cells[0]);
    const part = parts.get(root);
    if (part === undefined) {
      parts.set(root, [triangle]);
    } else {
      part.push(triangle);
    }
  }
  return [...parts.values()].sort((a, b) => b.length - a.length);
}

/**
 * Turn faces between cells into a mesh. Vertices of the untouched mesh are copied with
 * all they carry; new skin takes its look from the nearest of them, and broken faces
 * get that of clean raw rock.
 */
export function cellMesh(solid: LatticeSolid, triangles: readonly CellTriangle[], material: string, seed: number, baked?: Float32Array): CellMesh {
  const { mesh: source } = solid;
  const { materials, styles } = MATERIAL_CONFIG;
  const { layers } = styles[materials[material].breaks];
  const positions: number[] = [];
  const normals: number[] = [];
  /** Vertex of the untouched mesh that a vertex looks like; -1 for broken faces. */
  const looks: number[] = [];
  const known: number[] = [];
  const copies = new Map<number, number>();
  const groups = new Map<number, Group[]>();
  const broken = new Map<number, Group[]>();
  const indices: number[] = [];
  const [rise, reach] = [[] as number[], [] as number[]];

  const copy = (vertex: number): number => {
    let made = copies.get(vertex);
    if (made === undefined) {
      made = looks.length;
      copies.set(vertex, made);
      const at = vertex * 3;
      positions.push(source.positions[at], source.positions[at + 1], source.positions[at + 2]);
      normals.push(source.normals[at], source.normals[at + 1], source.normals[at + 2]);
      looks.push(vertex);
      known.push(1);
      rise.push(0);
      reach.push(0);
    }
    return made;
  };
  const alike = (vertices: readonly number[], [x, y, z]: readonly number[], [nx, ny, nz]: readonly number[], pull: number): number => {
    let [best, least] = [-1, Infinity];
    for (const vertex of vertices) {
      const at = vertex * 3;
      const turn = source.normals[at] * nx + source.normals[at + 1] * ny + source.normals[at + 2] * nz;
      const far = Math.hypot(source.positions[at] - x, source.positions[at + 1] - y, source.positions[at + 2] - z) + (1 - turn) * pull;
      if (far < least) {
        [best, least] = [vertex, far];
      }
    }
    return best;
  };
  const nearestLook = (id: number, at: readonly number[], facing: readonly number[]): number => {
    const whole = solid.wholeCell(id);
    const around: number[] = [];
    for (const cell of solid.cellsNear(whole)) {
      around.push(...solid.verticesIn(cell));
    }
    return alike(around, at, facing, solid.cellSize);
  };

  for (const { cells, fresh, facing, known: old } of triangles) {
    if (old !== undefined) {
      indices.push(copy(old[0]), copy(old[1]), copy(old[2]));
      continue;
    }
    const corners = cells.map((id) => solid.vertexOf(id));
    const [a, b, c] = corners;
    const [ux, uy, uz, vx, vy, vz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2], c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const area = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    const own = cells.map((id, corner) => {
      const at = corners[corner];
      if (!fresh && solid.isWhole(id)) {
        const vertex = alike(solid.verticesIn(id), at, facing, 1);
        if (vertex >= 0) {
          return copy(vertex);
        }
      }
      const table = fresh ? broken : groups;
      const found = table.get(id) ?? [];
      table.set(id, found);
      let group = found.find(({ x, y, z }) => x * facing[0] + y * facing[1] + z * facing[2] > (fresh ? CRISP : SMOOTH));
      if (group === undefined) {
        group = { x: facing[0], y: facing[1], z: facing[2], vertex: looks.length };
        found.push(group);
        positions.push(...at);
        normals.push(0, 0, 0);
        looks.push(fresh ? -1 : nearestLook(id, at, facing));
        known.push(0);
        rise.push(0);
        reach.push(0);
      }
      const { vertex } = group;
      for (let axis = 0; axis < 3; axis += 1) {
        normals[vertex * 3 + axis] += facing[axis] * (area + 1e-12);
      }
      if (fresh) {
        for (const step of [1, 2]) {
          const other = corners[(corner + step) % 3];
          const [dx, dy, dz] = [other[0] - at[0], other[1] - at[1], other[2] - at[2]];
          rise[vertex] += group.x * dx + group.y * dy + group.z * dz;
          reach[vertex] += Math.hypot(dx, dy, dz);
        }
      }
      return vertex;
    });
    indices.push(own[0], own[1], own[2]);
  }

  const count = looks.length;
  const streams = Object.fromEntries(SCALARS.map((name) => [name, new Float32Array(count)])) as Record<(typeof SCALARS)[number], Float32Array>;
  const gains = source.scanGains && new Float32Array(count * 3).fill(1);
  const colors = source.scanColors && new Float32Array(count * 3);
  const shares = source.scanShares && new Float32Array(count);
  const ice = source.ice && new Float32Array(count * 2);
  const rim = new Set<number>();
  for (const [id, found] of broken) {
    if (found.length > 1 || groups.has(id)) {
      found.forEach(({ vertex }) => rim.add(vertex));
    }
  }
  for (let vertex = 0; vertex < count; vertex += 1) {
    const at = vertex * 3;
    if (known[vertex] === 0) {
      const size = Math.hypot(normals[at], normals[at + 1], normals[at + 2]) || 1;
      for (let axis = 0; axis < 3; axis += 1) {
        normals[at + axis] /= size;
      }
    }
    const look = looks[vertex];
    if (look >= 0) {
      for (const name of SCALARS) {
        streams[name][vertex] = source[name][look];
      }
      for (let axis = 0; axis < 3; axis += 1) {
        if (gains) gains[at + axis] = source.scanGains![look * 3 + axis];
        if (colors) colors[at + axis] = source.scanColors![look * 3 + axis];
      }
      if (shares) shares[vertex] = source.scanShares![look];
      if (ice) ice.set([source.ice![look * 2], source.ice![look * 2 + 1]], vertex * 2);
      continue;
    }
    const [x, y, z] = [positions[at], positions[at + 1], positions[at + 2]];
    const patch = fieldNoise(x * 3.1, y * 3.1 * layers, z * 3.1, seed);
    const speck = fieldNoise(x * 19, y * 19, z * 19, seed + 7);
    const hollow = Math.max(-1, Math.min(1, (rise[vertex] / Math.max(reach[vertex], 1e-9)) * 4));
    streams.tones[vertex] = FRESH.tone + (patch - 0.5) * 0.16 + (speck - 0.5) * 0.14 - hollow * 0.12;
    streams.minerals[vertex] = FRESH.mineral + (patch - 0.5) * 0.24;
    streams.weatherings[vertex] = FRESH.weathering;
    streams.cavities[vertex] = Math.max(0, hollow) * 0.45;
    streams.wears[vertex] = rim.has(vertex) ? FRESH.arris * (0.35 + 0.65 * speck) : Math.max(0, -hollow) * 0.4;
    streams.mosses[vertex] = FRESH.bare;
    if (ice) ice.set([-hollow, 1 + Math.min(3, Math.max(0, -solid.whole(x, y, z)))], vertex * 2);
  }
  const placed = new Float32Array(positions);
  return {
    mesh: {
      ...source,
      ...streams,
      positions: placed,
      normals: new Float32Array(normals),
      indices: (count > MOST_SHORT ? new Uint32Array(indices) : new Uint16Array(indices)) as Uint16Array,
      ...(gains && { scanGains: gains }),
      ...(colors && { scanColors: colors }),
      ...(shares && { scanShares: shares }),
      ...(ice && { ice }),
      metrics: { ...source.metrics, vertexCount: count, triangleCount: indices.length / 3, fingerprint: fingerprintMesh(placed, streams.tones) }
    },
    fresh: Float32Array.from(looks, (look) => (look < 0 ? 1 : 0)),
    occlusion: Float32Array.from(looks, (look) => (look < 0 ? 0 : baked?.[look] ?? 0))
  };
}
