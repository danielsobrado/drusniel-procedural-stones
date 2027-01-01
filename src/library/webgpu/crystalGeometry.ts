import { BufferAttribute, InstancedBufferGeometry, InstancedInterleavedBuffer, InterleavedBufferAttribute, Quaternion, Sphere, Vector3 } from 'three/webgpu';
import type { CrystalPart } from '../crystals';

const UP = new Vector3(0, 1, 0);
const STRIDE = 12;

/**
 * Geometry of one draw of crystals. All that differs between them lies in one buffer, which leaves a host room for
 * buffers of its own, such as light baked for each crystal: add those as instanced attributes in the order of
 * `part.crystals`.
 */
export function createCrystalGeometry({ form, crystals, forms }: CrystalPart): InstancedBufferGeometry {
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(form.positions, 3));
  geometry.setAttribute('normal', new BufferAttribute(form.normals, 3));
  const data = new Float32Array(crystals.length * STRIDE);
  const turn = new Quaternion();
  const roll = new Quaternion();
  crystals.forEach(({ at, along, length, girth, spin, own, lamp = 0 }, index) => {
    turn.setFromUnitVectors(UP, new Vector3(...along)).multiply(roll.setFromAxisAngle(UP, spin));
    data.set([...at, length, turn.x, turn.y, turn.z, turn.w, length * girth, (own * forms) % 1, lamp, 0], index * STRIDE);
  });
  const buffer = new InstancedInterleavedBuffer(data, STRIDE);
  ['crystalPlace', 'crystalTurn', 'crystalShape'].forEach((name, slot) => geometry.setAttribute(name, new InterleavedBufferAttribute(buffer, 4, slot * 4)));
  geometry.instanceCount = crystals.length;
  geometry.boundingSphere = sphereOf(crystals);
  return geometry;
}

function sphereOf(crystals: CrystalPart['crystals']): Sphere {
  const middles = crystals.map(({ at, along, length }) => new Vector3(...at).addScaledVector(new Vector3(...along), length / 2));
  const sphere = new Sphere().setFromPoints(middles);
  sphere.radius += Math.max(...crystals.map(({ length }) => length)) * 0.75;
  return sphere;
}
