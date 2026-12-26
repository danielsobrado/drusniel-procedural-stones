import * as THREE from 'three';
import type { RockPart, RockScene } from '../rockScene';
import { createStoneAssetGeometry } from './StoneGeometryAdapter';

/** Geometry of one part, with every attribute the rock material reads. */
export function createRockGeometry(part: RockPart): THREE.BufferGeometry {
  return createStoneAssetGeometry(part);
}

/** Name of the mesh of a mountainside. */
export const MASSIF_NAME = 'rock-massif';

/** A mesh per part, placed in the scene's own space. */
export function createRockMeshes(scene: RockScene, material: THREE.Material): THREE.Mesh[] {
  return [...scene.parts, ...(scene.massif ? [scene.massif] : [])].map((part) => {
    const mesh = new THREE.Mesh(createRockGeometry(part), material);
    const backdrop = part === scene.massif;
    mesh.name = backdrop ? MASSIF_NAME : `rock-${part.role ?? part.archetype}`;
    mesh.userData.place = part.place;
    mesh.userData.worn = part.worn;
    mesh.userData.home = part.home;
    mesh.userData.grid = part.grid;
    mesh.position.set(...part.position);
    mesh.rotation.y = part.yaw;
    mesh.scale.setScalar(part.scale);
    mesh.castShadow = !backdrop;
    mesh.receiveShadow = true;
    return mesh;
  });
}
