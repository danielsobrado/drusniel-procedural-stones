import * as THREE from 'three';
import { MINING_CONFIG } from '../config/miningConfig';

export type MineObstacle = keyof typeof MINING_CONFIG.obstacles;

/** What decides whether rock can be mined. */
export interface StageRock {
  /** Longest side in metres. */
  readonly breadth: number;
  readonly triangles: number;
  /** Whether it was meshed from a solid that chunks can be taken out of. */
  readonly solid: boolean;
}

/** Rock that is mined chunk by chunk, not broken whole. */
export function isCliffSized({ breadth, triangles }: Omit<StageRock, 'solid'>): boolean {
  const { size, triangles: most } = MINING_CONFIG.largest;
  return breadth > size || triangles > most;
}

/** How far a mesh reaches in the scene, and how fine it is. */
export function measureRock(mesh: THREE.Mesh, box = new THREE.Box3().setFromObject(mesh)): Omit<StageRock, 'solid'> {
  const size = box.getSize(new THREE.Vector3());
  const corners = mesh.geometry.getIndex()?.count ?? mesh.geometry.getAttribute('position').count;
  return { breadth: Math.max(size.x, size.y, size.z), triangles: corners / 3 };
}

/** The rocks among the meshes on stage; homes and trails are none. */
export function rocksOf(meshes: readonly THREE.Mesh[]): StageRock[] {
  return meshes
    .filter(({ userData }) => userData.home === undefined && userData.worn !== true)
    .map((mesh) => ({ ...measureRock(mesh), solid: mesh.userData.grid !== undefined && mesh.userData.grid.mantle === undefined }));
}

/** Why nothing on stage can be mined; undefined where something can. */
export function mineObstacle(rocks: readonly StageRock[], { formation, scanned }: { readonly formation: boolean; readonly scanned: boolean }): MineObstacle | undefined {
  if (rocks.length === 0 || rocks.some((rock) => !isCliffSized(rock)) || (formation && !scanned && rocks.some(({ solid }) => solid))) {
    return undefined;
  }
  return !formation ? 'large' : scanned ? 'scanned' : 'packed';
}
