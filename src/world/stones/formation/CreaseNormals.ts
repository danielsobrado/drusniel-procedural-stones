import type { FacetNet } from './DualContour';

export interface CreasedMesh {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly indices: ArrayLike<number>;
  /** 0 on smooth surface, 1 where faces meet in a hard outward break. */
  readonly ridge: Float32Array;
  /** 0 on smooth surface, 1 where faces meet in a hard inward corner. */
  readonly crease: Float32Array;
}

interface NormalGroup {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly vertex: number;
}

/** Facings closer than this share a smooth normal; anything wider is a hard edge. */
const SMOOTH_COSINE = Math.cos((30 * Math.PI) / 180);
const BREAK_GAIN = 1.7;
/** Fewer triangles than this between hard edges are a splinter of the mesh rather than a face of the rock. */
const SPLINTER = 5;

/** Turn splinters towards the faces round them, so that no triangle stands out alone. */
function calmSplinters({ indices, facings }: FacetNet, smoothCosine: number): readonly number[] {
  const faces = indices.length / 3;
  const across = new Map<number, number>();
  const beside: (readonly [number, number])[] = [];
  for (let corner = 0; corner < indices.length; corner += 1) {
    const [from, to] = [indices[corner], indices[corner % 3 === 2 ? corner - 2 : corner + 1]];
    const edge = Math.min(from, to) * 2 ** 26 + Math.max(from, to);
    const other = across.get(edge);
    const face = Math.floor(corner / 3);
    if (other === undefined) {
      across.set(edge, face);
    } else {
      beside.push([other, face]);
    }
  }
  const parent = Int32Array.from({ length: faces }, (_, face) => face);
  const rootOf = (face: number): number => {
    let root = face;
    while (parent[root] !== root) {
      parent[root] = parent[parent[root]];
      root = parent[root];
    }
    return root;
  };
  for (const [a, b] of beside) {
    if (facings[a * 3] * facings[b * 3] + facings[a * 3 + 1] * facings[b * 3 + 1] + facings[a * 3 + 2] * facings[b * 3 + 2] > smoothCosine) {
      parent[rootOf(a)] = rootOf(b);
    }
  }
  const sizes = new Uint32Array(faces);
  for (let face = 0; face < faces; face += 1) {
    sizes[rootOf(face)] += 1;
  }
  const small = (face: number): boolean => sizes[rootOf(face)] < SPLINTER;
  const sums = new Float64Array(facings.length);
  for (const [a, b] of beside) {
    for (const [face, other] of [[a, b], [b, a]]) {
      if (small(face) && !small(other)) {
        for (let axis = 0; axis < 3; axis += 1) {
          sums[face * 3 + axis] += facings[other * 3 + axis];
        }
      }
    }
  }
  return facings.map((value, at) => {
    const face = Math.floor(at / 3) * 3;
    const length = Math.hypot(sums[face], sums[face + 1], sums[face + 2]);
    return length < 0.5 ? value : sums[at] / length;
  });
}

/** Give every vertex one normal per smooth group of the faces around it. */
export function splitCreases(net: FacetNet, smoothCosine = SMOOTH_COSINE): CreasedMesh {
  const { positions, indices } = net;
  const facings = calmSplinters(net, smoothCosine);
  const count = positions.length / 3;
  const groups: NormalGroup[][] = Array.from({ length: count }, () => []);
  const sums: number[] = [];
  const source: number[] = [];
  const split = new Array<number>(indices.length);
  /** How far neighbouring faces fall away from (negative) or rise above each vertex. */
  const bend = new Float32Array(count);
  for (let corner = 0; corner < indices.length; corner += 1) {
    const vertex = indices[corner];
    const face = Math.floor(corner / 3) * 3;
    const [nx, ny, nz] = [facings[face], facings[face + 1], facings[face + 2]];
    let group = groups[vertex].find(({ x, y, z }) => x * nx + y * ny + z * nz > smoothCosine);
    if (group === undefined) {
      group = { x: nx, y: ny, z: nz, vertex: source.length };
      groups[vertex].push(group);
      source.push(vertex);
      sums.push(0, 0, 0);
    }
    const at = group.vertex * 3;
    sums[at] += nx;
    sums[at + 1] += ny;
    sums[at + 2] += nz;
    split[corner] = group.vertex;
    // Seen from this face, the other faces' corners lie below at a ridge and above in a crease.
    for (const other of groups[vertex]) {
      if (other !== group) {
        const next = indices[face + ((corner + 1) % 3)] * 3;
        const from = vertex * 3;
        bend[vertex] +=
          other.x * (positions[next] - positions[from]) +
          other.y * (positions[next + 1] - positions[from + 1]) +
          other.z * (positions[next + 2] - positions[from + 2]);
      }
    }
  }

  const placed = new Float32Array(source.length * 3);
  const ridge = new Float32Array(source.length);
  const crease = new Float32Array(source.length);
  source.forEach((vertex, index) => {
    const at = index * 3;
    const length = Math.hypot(sums[at], sums[at + 1], sums[at + 2]) || 1;
    for (let axis = 0; axis < 3; axis += 1) {
      placed[at + axis] = positions[vertex * 3 + axis];
      sums[at + axis] /= length;
    }
    let least = 1;
    for (const a of groups[vertex]) {
      for (const b of groups[vertex]) {
        least = Math.min(least, a.x * b.x + a.y * b.y + a.z * b.z);
      }
    }
    const strength = Math.min(1, (1 - least) * BREAK_GAIN);
    (bend[vertex] <= 0 ? ridge : crease)[index] = strength;
  });
  return { positions: placed, normals: Float32Array.from(sums), indices: split, ridge, crease };
}
