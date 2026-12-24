import type { CrackField } from './crackField';
import type { RockShard } from './MiningTypes';
import type { StoneMeshData } from '../world/stones/StoneGeometry';

/** How far below the skin a triangle is looked for, in metres. */
const BELOW = 0.004;

/** Along the edge between two corners, where it passes a height z: its y, or with `axis` 0 its x. */
function passes(p: Float32Array, from: number, to: number, z: number, axis: 0 | 1): number {
  // The same edge gives the same place from either side.
  const [one, two] = from < to ? [from, to] : [to, from];
  return p[one + axis] + ((p[two + axis] - p[one + axis]) * (z - p[one + 2])) / (p[two + 2] - p[one + 2]);
}

/** Whether a point lies in a closed mesh around its own centre: a line from there along x leaves it an odd number of times. */
function inside({ positions: p, indices }: StoneMeshData, x: number, y: number, z: number): boolean {
  let odd = false;
  for (let at = 0; at < indices.length; at += 3) {
    const a = indices[at] * 3;
    const b = indices[at + 1] * 3;
    const c = indices[at + 2] * 3;
    // Corners on the line count as above it, so that an edge belongs to one of its triangles.
    const [high, low, last] = [p[a + 2] >= z, p[b + 2] >= z, p[c + 2] >= z];
    if ((high === low && low === last) || (p[a] < x && p[b] < x && p[c] < x)) {
      continue;
    }
    // The corner that is alone on its side of z; the line can only cross between the two edges from there.
    const alone = low === last ? a : high === last ? b : c;
    const next = alone === a ? b : alone === b ? c : a;
    const other = alone === a ? c : alone === b ? a : b;
    const y1 = passes(p, alone, next, z, 1);
    const y2 = passes(p, alone, other, z, 1);
    if (y1 >= y !== y2 >= y) {
      const x1 = passes(p, alone, next, z, 0);
      const x2 = passes(p, alone, other, z, 0);
      if (x1 + ((x2 - x1) * (y - y1)) / (y2 - y1) > x) {
        odd = !odd;
      }
    }
  }
  return odd;
}

/**
 * A cracked rock without a piece that has come loose: its skin is gone, and
 * where it lay the broken faces look out of the hole.
 */
export function withoutPiece(field: CrackField, { mesh: piece, fresh, center }: RockShard): CrackField {
  const { mesh } = field;
  const { positions: p, normals: n, indices } = mesh;
  const reach = [0, 1, 2].map((axis) => {
    let [least, most] = [Infinity, -Infinity];
    for (let at = axis; at < piece.positions.length; at += 3) {
      least = Math.min(least, piece.positions[at]);
      most = Math.max(most, piece.positions[at]);
    }
    return [least - BELOW, most + BELOW] as const;
  });
  const kept: number[] = [];
  for (let at = 0; at < indices.length; at += 3) {
    const [a, b, c] = [indices[at], indices[at + 1], indices[at + 2]];
    const middle = (axis: number): number =>
      (p[a * 3 + axis] + p[b * 3 + axis] + p[c * 3 + axis] - (n[a * 3 + axis] + n[b * 3 + axis] + n[c * 3 + axis]) * BELOW) / 3 - center[axis];
    const near = (value: number, axis: number): boolean => value > reach[axis][0] && value < reach[axis][1];
    const x = middle(0);
    const y = middle(1);
    const z = middle(2);
    if (!(near(x, 0) && near(y, 1) && near(z, 2) && inside(piece, x, y, z))) {
      kept.push(a, b, c);
    }
  }
  const first = mesh.tones.length;
  const copies = new Map<number, number>();
  for (let at = 0; at < piece.indices.length; at += 3) {
    const corners = [piece.indices[at], piece.indices[at + 1], piece.indices[at + 2]];
    if (corners.every((corner) => fresh[corner] > 0.5)) {
      // Seen from the other side, so the corners go round the other way.
      for (const corner of [corners[0], corners[2], corners[1]]) {
        const copy = copies.get(corner) ?? first + copies.size;
        copies.set(corner, copy);
        kept.push(copy);
      }
    }
  }
  const sources = [...copies.keys()];
  const joined = (own: Float32Array, added: Float32Array | undefined, size: number, change = (value: number, _axis: number): number => value): Float32Array => {
    const values = new Float32Array(own.length + sources.length * size);
    values.set(own);
    sources.forEach((source, index) => {
      for (let axis = 0; axis < size; axis += 1) {
        values[own.length + index * size + axis] = change(added?.[source * size + axis] ?? 0, axis);
      }
    });
    return values;
  };
  const scalars = Object.fromEntries(
    (['tones', 'wears', 'bounces', 'mosses', 'minerals', 'weatherings', 'cavities'] as const).map((name) => [name, joined(mesh[name], piece[name], 1)])
  );
  const vertexCount = first + sources.length;
  return {
    ...field,
    mesh: {
      ...mesh,
      ...scalars,
      positions: joined(p, piece.positions, 3, (value, axis) => value + center[axis]),
      normals: joined(n, piece.normals, 3, (value) => -value),
      ...(mesh.scanGains && { scanGains: joined(mesh.scanGains, piece.scanGains, 3) }),
      ...(mesh.scanColors && { scanColors: joined(mesh.scanColors, piece.scanColors, 3) }),
      ...(mesh.scanShares && { scanShares: joined(mesh.scanShares, piece.scanShares, 1) }),
      indices: (vertexCount > 65535 ? Uint32Array.from(kept) : Uint16Array.from(kept)) as Uint16Array,
      metrics: { ...mesh.metrics, vertexCount, triangleCount: kept.length / 3 }
    },
    fresh: joined(field.fresh, fresh, 1),
    // It is dark in the hole.
    ...(field.occlusion && { occlusion: joined(field.occlusion, undefined, 1, () => 0.45) }),
    distance: joined(field.distance, undefined, 1, () => 1),
    arrival: joined(field.arrival, undefined, 1, () => 1)
  };
}
