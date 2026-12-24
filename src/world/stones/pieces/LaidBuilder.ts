import type { LaidMesh } from './PieceTypes';
import type { PieceShape } from './PieceShape';

const MOST_VERTICES = 65535;

/** A piece moved into place: its own vertices, and the triangles kept of it. */
export interface LaidPiece {
  readonly shape: PieceShape;
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  /** Shade per vertex where neighbouring rock rises over it. */
  readonly seams?: Float32Array;
  readonly indices: readonly number[];
}

/** Join laid pieces into as few meshes as 16-bit indices allow. */
export function joinPieces(pieces: readonly LaidPiece[]): LaidMesh[] {
  const batches: LaidPiece[][] = [];
  let room = 0;
  for (const piece of pieces) {
    const used = new Set(piece.indices).size;
    if (used === 0) {
      continue;
    }
    if (used > room) {
      batches.push([]);
      room = MOST_VERTICES;
    }
    batches[batches.length - 1].push(piece);
    room -= used;
  }
  return batches.map(join);
}

function join(pieces: readonly LaidPiece[]): LaidMesh {
  const maps = pieces.map(({ indices }) => [...new Set(indices)]);
  const count = maps.reduce((sum, { length }) => sum + length, 0);
  const mesh = {
    positions: new Float32Array(count * 3),
    normals: new Float32Array(count * 3),
    colors: new Float32Array(count * 3),
    gains: new Float32Array(count * 3),
    ridge: new Float32Array(count),
    crease: new Float32Array(count),
    indices: new Uint16Array(pieces.reduce((sum, { indices }) => sum + indices.length, 0))
  };
  let next = 0;
  let corner = 0;
  pieces.forEach(({ shape, positions, normals, seams, indices }, item) => {
    const target = new Uint16Array(positions.length / 3);
    for (const vertex of maps[item]) {
      target[vertex] = next;
      for (let axis = 0; axis < 3; axis += 1) {
        const [from, to] = [vertex * 3 + axis, next * 3 + axis];
        mesh.positions[to] = positions[from];
        mesh.normals[to] = normals[from];
        mesh.colors[to] = shape.colors[from];
        mesh.gains[to] = shape.colors[from] / Math.max(shape.mean[axis], 1e-3);
      }
      const seam = seams?.[vertex] ?? 0;
      mesh.ridge[next] = shape.ridge[vertex] * (1 - seam);
      mesh.crease[next] = Math.max(shape.crease[vertex], seam);
      next += 1;
    }
    for (const vertex of indices) {
      mesh.indices[corner] = target[vertex];
      corner += 1;
    }
  });
  return mesh;
}
