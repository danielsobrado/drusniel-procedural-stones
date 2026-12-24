import type { CrackField } from './crackField';
import type { RockShard } from './MiningTypes';
import type { StoneMeshData } from '../world/stones/StoneGeometry';

/** How far below the skin a triangle is looked for, in metres. */
const BELOW = 0.004;

/** Whether a point lies in a closed mesh around its own centre, by the turns of its surface seen from there. */
function inside({ positions: p, indices }: StoneMeshData, x: number, y: number, z: number): boolean {
  let turns = 0;
  for (let at = 0; at < indices.length; at += 3) {
    const [a, b, c] = [indices[at] * 3, indices[at + 1] * 3, indices[at + 2] * 3];
    const [ax, ay, az] = [p[a] - x, p[a + 1] - y, p[a + 2] - z];
    const [bx, by, bz] = [p[b] - x, p[b + 1] - y, p[b + 2] - z];
    const [cx, cy, cz] = [p[c] - x, p[c + 1] - y, p[c + 2] - z];
    const [la, lb, lc] = [Math.hypot(ax, ay, az), Math.hypot(bx, by, bz), Math.hypot(cx, cy, cz)];
    const volume = ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
    const spread = la * lb * lc + (ax * bx + ay * by + az * bz) * lc + (bx * cx + by * cy + bz * cz) * la + (cx * ax + cy * ay + cz * az) * lb;
    turns += Math.atan2(volume, spread);
  }
  return Math.abs(turns) > Math.PI;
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
    const corners = [indices[at], indices[at + 1], indices[at + 2]];
    const [x, y, z] = [0, 1, 2].map(
      (axis) => corners.reduce((sum, corner) => sum + p[corner * 3 + axis] - n[corner * 3 + axis] * BELOW, 0) / 3 - center[axis]
    );
    const near = [x, y, z].every((value, axis) => value > reach[axis][0] && value < reach[axis][1]);
    if (!near || !inside(piece, x, y, z)) {
      kept.push(...corners);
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
