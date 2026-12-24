import * as THREE from 'three';
import type { RockPart, RockScene } from '../rockScene';
import { createStoneAssetGeometry } from './StoneGeometryAdapter';

/** Geometry of one part, with every attribute the rock material reads. */
export function createRockGeometry(part: RockPart): THREE.BufferGeometry {
  return createStoneAssetGeometry(part);
}

/** A mesh per part, placed in the scene's own space. */
export function createRockMeshes(scene: RockScene, material: THREE.Material): THREE.Mesh[] {
  return scene.parts.map((part) => {
    const mesh = new THREE.Mesh(createRockGeometry(part), material);
    mesh.name = `rock-${part.role ?? part.archetype}`;
    mesh.userData.place = part.place;
    mesh.userData.worn = part.worn;
    mesh.userData.home = part.home;
    mesh.userData.grid = part.grid;
    mesh.position.set(...part.position);
    mesh.rotation.y = part.yaw;
    mesh.scale.setScalar(part.scale);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  });
}
