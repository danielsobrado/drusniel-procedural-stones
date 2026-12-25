import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { EXPORT_CONFIG } from '../config/exportConfig';

/** Bare triangles of the rocks where they stand. */
export function solidOf(meshes: readonly THREE.Mesh[]): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];
  const corner = new THREE.Vector3();
  for (const stone of meshes) {
    const { geometry } = stone as THREE.Mesh<THREE.BufferGeometry>;
    const place = geometry.getAttribute('position');
    const first = positions.length / 3;
    stone.updateMatrix();
    for (let vertex = 0; vertex < place.count; vertex += 1) {
      corner.fromBufferAttribute(place, vertex).applyMatrix4(stone.matrix);
      positions.push(corner.x, corner.y, corner.z);
    }
    const index = geometry.getIndex();
    for (let at = 0; at < (index?.count ?? place.count); at += 1) {
      indices.push(first + (index?.getX(at) ?? at));
    }
  }
  return new THREE.BufferGeometry()
    .setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
    .setIndex(new THREE.BufferAttribute(Uint32Array.from(indices), 1));
}

/** Distance that all but the worst places of one shape keep to the surface of another. */
function strayed(from: THREE.BufferGeometry, to: MeshBVH): number {
  const { samples, share } = EXPORT_CONFIG.seen;
  const place = from.getAttribute('position');
  const step = Math.max(1, Math.floor(place.count / samples));
  const point = new THREE.Vector3();
  const away: number[] = [];
  for (let vertex = 0; vertex < place.count; vertex += step) {
    away.push(to.closestPointToPoint(point.fromBufferAttribute(place, vertex))?.distance ?? 0);
  }
  return away.sort((a, b) => a - b)[Math.floor((away.length - 1) * share)];
}

/** How far each level is off the first one, in metres; no level counts as better than the one before. */
export function levelErrors(levels: readonly { readonly meshes: readonly THREE.Mesh[] }[]): number[] {
  const [near, ...others] = levels.map(({ meshes }) => solidOf(meshes));
  // The tree sorts the triangles it is given, which are nobody else's.
  const tree = new MeshBVH(near);
  const errors = [0];
  for (const shape of others) {
    errors.push(Math.max(errors[errors.length - 1], strayed(shape, tree), strayed(near, new MeshBVH(shape))));
    shape.dispose();
  }
  near.dispose();
  return errors;
}

/** Metres from which nobody sees that a surface is off by so much. */
export function seenFrom(error: number): number {
  const { pixels, lines, view } = EXPORT_CONFIG.seen;
  return (error * lines) / (pixels * 2 * Math.tan((view * Math.PI) / 360));
}

/** Most that a level may move for a wanted change of the nearest one. */
export function toleranceAt(change: number, error: number): number {
  return change * (1 + error * EXPORT_CONFIG.farther);
}
