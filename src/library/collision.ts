import { LAB_CONFIG } from '../config/labConfig';
import { analyseWalkability, type WalkabilityReport } from '../walk/Walkability';
import type { FormationChange } from '../mining/cliffs/MinedFormation';
import type { RockScene } from './rockScene';

export type { WalkabilityReport };

/** Triangles of a whole scene in one space, for a physics engine or a navigation mesh. */
export interface RockCollision {
  readonly positions: Float32Array;
  readonly indices: Uint32Array;
}

/** Merge a scene's parts with their places applied. A coarser level is usually enough. */
export function createRockCollision({ parts: own, massif }: Pick<RockScene, 'parts' | 'massif'>): RockCollision {
  const parts = massif === undefined ? own : [...own, massif];
  const positions = new Float32Array(parts.reduce((sum, { mesh }) => sum + mesh.positions.length, 0));
  const indices = new Uint32Array(parts.reduce((sum, { mesh }) => sum + mesh.indices.length, 0));
  let vertex = 0;
  let corner = 0;
  for (const { mesh, position, yaw, scale } of parts) {
    const [cos, sin] = [Math.cos(yaw) * scale, Math.sin(yaw) * scale];
    indices.set(
      Uint32Array.from(mesh.indices, (index) => index + vertex),
      corner
    );
    corner += mesh.indices.length;
    for (let offset = 0; offset < mesh.positions.length; offset += 3) {
      const [x, y, z] = [mesh.positions[offset], mesh.positions[offset + 1], mesh.positions[offset + 2]];
      const target = vertex * 3;
      positions[target] = position[0] + x * cos + z * sin;
      positions[target + 1] = position[1] + y * scale;
      positions[target + 2] = position[2] - x * sin + z * cos;
      vertex += 1;
    }
  }
  return { positions, indices };
}

/** A body whose triangles mining has changed: a part of the scene, or what is new on it. */
export interface ChangedCollision extends RockCollision {
  /** Stays the same from blow to blow; replace the body that had it before. */
  readonly id: string;
}

/**
 * Collision of what a bite has changed, and of nothing else. Start with a body for each part, named
 * `part:<index>`. With `reach`, in metres, only triangles that near to the change are given, for hosts
 * that keep the ground in tiles.
 */
export function createChangedCollision({ parts }: Pick<RockScene, 'parts'>, change: FormationChange, reach = Infinity): ChangedCollision[] {
  const near = (positions: Float32Array, indices: ArrayLike<number>): Uint32Array =>
    reach === Infinity
      ? Uint32Array.from(indices)
      : Uint32Array.from(
          Array.from({ length: indices.length / 3 }, (_, face) => [indices[face * 3], indices[face * 3 + 1], indices[face * 3 + 2]])
            .filter((corners) => [0, 1, 2].every((axis) => corners.some((vertex) => positions[vertex * 3 + axis] > change.min[axis] - reach) && corners.some((vertex) => positions[vertex * 3 + axis] < change.max[axis] + reach)))
            .flat()
        );
  return change.pieces.flatMap(({ piece, indices, patch }) => {
    const { mesh, position: [x, y, z] } = parts[piece];
    const placed = (positions: Float32Array): Float32Array => (x === 0 && y === 0 && z === 0 ? positions : positions.map((value, at) => value + [x, y, z][at % 3]));
    return [
      { id: `part:${piece}`, positions: placed(mesh.positions), indices: near(mesh.positions, indices) },
      ...(patch === undefined ? [] : [{ id: `part:${piece}:cut`, positions: placed(patch.mesh.positions), indices: near(patch.mesh.positions, patch.mesh.indices) }])
    ];
  });
}

/** How much of a scene a walker can stand on, and at which heights. */
export function analyseRockWalkability(
  scene: Pick<RockScene, 'parts'>,
  maxSlope: number = LAB_CONFIG.walk.maxSlope.default
): WalkabilityReport {
  return analyseWalkability(createRockCollision(scene), 1, maxSlope);
}
