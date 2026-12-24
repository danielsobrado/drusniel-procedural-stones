import * as THREE from 'three';
import type { Obstacle, ObstacleShape } from '../../mining/BreakAnimator';

export interface NearbyOptions {
  /** Centre and radius of the room that matters, in metres. */
  readonly center: THREE.Vector3;
  readonly radius: number;
  /** Leave objects out, and what they hold. */
  readonly skip?: (object: THREE.Object3D) => boolean;
  readonly motion?: Obstacle['motion'];
  /** Material of an object, or nothing. */
  readonly material?: (object: THREE.Object3D) => string | undefined;
}

const shapes = new WeakMap<THREE.BufferGeometry, { readonly version: number; readonly shape: ObstacleShape }>();

/** One shape for each geometry, for as long as it stays as it is, so that physics can keep it. */
function shapeOf(geometry: THREE.BufferGeometry): ObstacleShape {
  const position = geometry.getAttribute('position') as THREE.BufferAttribute;
  const known = shapes.get(geometry);
  if (known?.version === position.version) {
    return known.shape;
  }
  const plain = position.itemSize === 3 && !position.normalized && !(position as unknown as { isInterleavedBufferAttribute?: boolean }).isInterleavedBufferAttribute;
  const positions = plain ? position.array : new Float32Array(position.count * 3);
  if (!plain) {
    for (let index = 0; index < position.count; index += 1) {
      (positions as Float32Array).set([position.getX(index), position.getY(index), position.getZ(index)], index * 3);
    }
  }
  const shape: ObstacleShape = { kind: 'mesh', positions, indices: geometry.getIndex()?.array };
  shapes.set(geometry, { version: position.version, shape });
  return shape;
}

/**
 * What broken rock can hit among three.js objects: every mesh near a place, and
 * every near instance of instanced meshes. Skinned meshes stand as they were modelled.
 */
export function obstaclesNear(objects: Iterable<THREE.Object3D>, { center, radius, skip, motion, material }: NearbyOptions): Obstacle[] {
  const found: Obstacle[] = [];
  const room = new THREE.Sphere(center, radius);
  const ball = new THREE.Sphere();
  const [position, rotation, scale, matrix] = [new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3(), new THREE.Matrix4()];
  const take = (mesh: THREE.Mesh, id: string, placed: THREE.Matrix4): void => {
    const { geometry } = mesh;
    if (geometry.boundingSphere === null) {
      geometry.computeBoundingSphere();
    }
    if (!room.intersectsSphere(ball.copy(geometry.boundingSphere!).applyMatrix4(placed))) {
      return;
    }
    placed.decompose(position, rotation, scale);
    const { x, y, z, w } = rotation;
    found.push({
      id, motion,
      shape: shapeOf(geometry),
      pose: { position: position.toArray(), rotation: [x, y, z, w] },
      scale: scale.toArray(),
      material: material?.(mesh)
    });
  };
  const visit = (object: THREE.Object3D): void => {
    if (!object.visible || skip?.(object)) {
      return;
    }
    if (object instanceof THREE.InstancedMesh) {
      for (let index = 0; index < object.count; index += 1) {
        object.getMatrixAt(index, matrix);
        take(object, `${object.uuid}:${index}`, matrix.premultiply(object.matrixWorld));
      }
    } else if (object instanceof THREE.Mesh && object.geometry.getAttribute('position') !== undefined) {
      take(object, object.uuid, object.matrixWorld);
    }
    object.children.forEach(visit);
  };
  for (const object of objects) {
    object.updateWorldMatrix(true, true);
    visit(object);
  }
  return found;
}
