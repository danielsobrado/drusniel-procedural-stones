import * as THREE from 'three';
import type { CrackStreams } from '../../../mine/StageSolid';
import type { Solid } from '../../../mining/MiningTypes';
import { meshInPlace } from '../../../mining/ShardMesh';

/** Farther from a crack than anything drawn beside it. */
const FAR = 1;

/**
 * A solid or a piece of one for `createMinedNodeMaterial`, at its place in the whole rock: skin and veins are laid out
 * there, so they stay put while a piece tumbles. Draw a piece with its origin taken off in the matrix.
 */
export function createMinedGeometry(solid: Pick<Solid, 'mesh' | 'origin' | 'fresh'>, { cracks, ore = false }: { readonly cracks?: CrackStreams; readonly ore?: boolean } = {}): THREE.BufferGeometry {
  const mesh = meshInPlace(solid);
  const count = mesh.positions.length / 3;
  const colors = new Float32Array(count * 3);
  const mined = new Float32Array(count * 4);
  for (let vertex = 0; vertex < count; vertex += 1) {
    const fresh = solid.fresh?.[vertex] ?? 0;
    const shade = (0.55 + 0.5 * mesh.tones[vertex]) * (1 + 0.22 * mesh.wears[vertex]) * (1 - 0.7 * mesh.cavities[vertex]);
    for (let axis = 0; axis < 3; axis += 1) {
      colors[vertex * 3 + axis] = fresh > 0.5 ? shade : mesh.scanColors?.[vertex * 3 + axis] ?? 0.5;
    }
    mined.set([fresh, cracks?.distance[vertex] ?? FAR, cracks?.arrival[vertex] ?? 1, ore ? 1 : 0], vertex * 4);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(mesh.normals, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('mined', new THREE.BufferAttribute(mined, 4));
  geometry.setIndex(new THREE.BufferAttribute(mesh.indices, 1));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}
