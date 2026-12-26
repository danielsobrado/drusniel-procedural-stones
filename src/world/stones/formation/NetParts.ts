import type { FacetNet } from './DualContour';

/** Share of a body's triangles below which a part is a splinter. */
const SPLINTER = 0.03;

/** Finds one vertex that stands for the whole connected part a vertex belongs to. */
export function partsOf({ positions, indices }: FacetNet): (vertex: number) => number {
  const parent = Int32Array.from({ length: positions.length / 3 }, (_, vertex) => vertex);
  const rootOf = (vertex: number): number => {
    let root = vertex;
    while (parent[root] !== root) {
      parent[root] = parent[parent[root]];
      root = parent[root];
    }
    return root;
  };
  for (let index = 0; index < indices.length; index += 1) {
    parent[rootOf(indices[index])] = rootOf(indices[index % 3 === 2 ? index - 2 : index + 1]);
  }
  return rootOf;
}

/** Keep the triangles that pass a test on their first index. */
export function withFaces({ positions, indices, facings }: FacetNet, keep: (face: number) => boolean): FacetNet {
  const kept: { indices: number[]; facings: number[] } = { indices: [], facings: [] };
  for (let face = 0; face < indices.length; face += 3) {
    if (keep(face)) {
      kept.indices.push(indices[face], indices[face + 1], indices[face + 2]);
      kept.facings.push(facings[face], facings[face + 1], facings[face + 2]);
    }
  }
  return { positions, ...kept };
}

/** Drop splinters that a trail has cut off a body whose masses need not reach the floor. */
export function withoutSplinters(net: FacetNet): FacetNet {
  const { positions, indices } = net;
  const rootOf = partsOf(net);
  const sizes = new Uint32Array(positions.length / 3);
  for (let face = 0; face < indices.length; face += 3) {
    sizes[rootOf(indices[face])] += 1;
  }
  return withFaces(net, (face) => sizes[rootOf(indices[face])] * 3 > indices.length * SPLINTER);
}
