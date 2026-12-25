import { fingerprintMesh, type StoneMeshData } from '../../world/stones/StoneGeometry';
import type { Point } from '../MiningTypes';

const PLACE = 1e4;
const SCALARS = ['tones', 'wears', 'bounces', 'mosses', 'minerals', 'weatherings', 'cavities', 'scanShares'] as const;
const PAIRS = ['ice'] as const;
const VECTORS = ['positions', 'normals', 'scanGains', 'scanColors'] as const;

/** Stones that a mesh is made of: the triangles of each, and the box round it. */
export function bodiesOf({ positions, indices }: Pick<StoneMeshData, 'positions' | 'indices'>): { readonly indices: Uint32Array; readonly min: Point; readonly max: Point }[] {
  const places = new Map<string, number>();
  const parent = Int32Array.from({ length: positions.length / 3 }, (_, vertex) => {
    const key = `${Math.round(positions[vertex * 3] * PLACE)},${Math.round(positions[vertex * 3 + 1] * PLACE)},${Math.round(positions[vertex * 3 + 2] * PLACE)}`;
    const first = places.get(key);
    if (first === undefined) {
      places.set(key, vertex);
    }
    return first ?? vertex;
  });
  const rootOf = (vertex: number): number => {
    let root = vertex;
    while (parent[root] !== root) {
      parent[root] = parent[parent[root]];
      root = parent[root];
    }
    return root;
  };
  for (let at = 0; at < indices.length; at += 3) {
    parent[rootOf(indices[at + 1])] = rootOf(indices[at]);
    parent[rootOf(indices[at + 2])] = rootOf(indices[at]);
  }
  const lists = new Map<number, number[]>();
  for (let at = 0; at < indices.length; at += 3) {
    const root = rootOf(indices[at]);
    const list = lists.get(root) ?? [];
    lists.set(root, list);
    list.push(indices[at], indices[at + 1], indices[at + 2]);
  }
  return [...lists.values()].map((list) => {
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (const vertex of list) {
      for (let axis = 0; axis < 3; axis += 1) {
        min[axis] = Math.min(min[axis], positions[vertex * 3 + axis]);
        max[axis] = Math.max(max[axis], positions[vertex * 3 + axis]);
      }
    }
    return { indices: Uint32Array.from(list), min: min as unknown as Point, max: max as unknown as Point };
  });
}

/** Some triangles of a mesh as a mesh of their own. */
export function meshPart(mesh: StoneMeshData, indices: ArrayLike<number>): StoneMeshData {
  const copies = new Map<number, number>();
  const own = Array.from(indices, (vertex) => {
    const made = copies.get(vertex) ?? copies.size;
    copies.set(vertex, made);
    return made;
  });
  const from = [...copies.keys()];
  const streams: Record<string, Float32Array> = {};
  for (const [names, width] of [[SCALARS, 1], [VECTORS, 3], [PAIRS, 2]] as const) {
    for (const name of names) {
      const stream = mesh[name];
      if (stream !== undefined) {
        streams[name] = Float32Array.from({ length: from.length * width }, (_, at) => stream[from[Math.floor(at / width)] * width + (at % width)]);
      }
    }
  }
  return {
    ...mesh,
    ...streams,
    indices: (from.length > 65535 ? Uint32Array.from(own) : Uint16Array.from(own)) as Uint16Array,
    metrics: { ...mesh.metrics, vertexCount: from.length, triangleCount: own.length / 3, fingerprint: fingerprintMesh(streams.positions, streams.tones) }
  };
}
