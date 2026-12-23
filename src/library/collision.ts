import { LAB_CONFIG } from '../config/labConfig';
import { analyseWalkability, type WalkabilityReport } from '../walk/Walkability';
import type { RockScene } from './rockScene';

export type { WalkabilityReport };

/** Triangles of a whole scene in one space, for a physics engine or a navigation mesh. */
export interface RockCollision {
  readonly positions: Float32Array;
  readonly indices: Uint32Array;
}

/** Merge a scene's parts with their places applied. A coarser level is usually enough. */
export function createRockCollision({ parts }: Pick<RockScene, 'parts'>): RockCollision {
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

/** How much of a scene a walker can stand on, and at which heights. */
export function analyseRockWalkability(
  scene: Pick<RockScene, 'parts'>,
  maxSlope: number = LAB_CONFIG.walk.maxSlope.default
): WalkabilityReport {
  return analyseWalkability(createRockCollision(scene), 1, maxSlope);
}
