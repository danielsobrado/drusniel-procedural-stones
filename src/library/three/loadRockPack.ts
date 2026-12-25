import * as THREE from 'three';
import { PACK_ATTRIBUTES, type PackInfo, type PackLevelInfo } from '../../pack/packFormat';
import { readRockPack, unpackTriangles, type PackedMesh } from '../../pack/readPack';
import type { RockCollision } from '../collision';

/** One geometry of a level and its place in the rock. */
export interface PackPart {
  readonly geometry: THREE.BufferGeometry;
  readonly matrix: THREE.Matrix4;
}

export interface PackLevel extends PackLevelInfo {
  readonly parts: readonly PackPart[];
}

/** A rock that was built ahead of time. Its geometry can be shared by any number of objects. */
export interface RockPack {
  readonly info: PackInfo;
  readonly levels: readonly PackLevel[];
  readonly collision: RockCollision;
  /** Ground that can be stood on, for a navigation mesh to start from. */
  readonly walkable?: RockCollision;
  dispose(): void;
}

/** What tells a shader that a body bears no ore. */
const NO_VEIN = [0, 0, 0, 1] as const;

/** One value for all vertices and copies. */
function constant(values: readonly number[]): THREE.InstancedBufferAttribute {
  return new THREE.InstancedBufferAttribute(Float32Array.from(values), values.length, false, 2 ** 30);
}

function toPart({ attributes, indices, size, matrix, tint }: PackedMesh): PackPart {
  const geometry = new THREE.BufferGeometry();
  for (const [name, { array, width, stride, normalized }] of Object.entries(attributes)) {
    geometry.setAttribute(
      PACK_ATTRIBUTES[name as keyof typeof PACK_ATTRIBUTES],
      width === stride
        ? new THREE.BufferAttribute(array, width, normalized)
        : new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(array, stride), width, 0, normalized)
    );
  }
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  const place = new THREE.Matrix4().fromArray(matrix);
  const { moss, lichen, vein, origin } = tint!;
  const step = place.getMaxScaleOnAxis();
  geometry.setAttribute('stoneMossTint', constant(moss));
  geometry.setAttribute('stoneLichenTint', constant(lichen));
  geometry.setAttribute('stoneOrigin', constant(origin));
  if (vein !== undefined) {
    const [x, y, z, kind] = vein;
    geometry.setAttribute('vein', constant([x + origin[0] * step, y + origin[1] * step, z + origin[2] * step, kind]));
  }
  geometry.boundingBox = new THREE.Box3(new THREE.Vector3(), new THREE.Vector3().fromArray(size));
  geometry.boundingSphere = geometry.boundingBox.getBoundingSphere(new THREE.Sphere());
  geometry.userData = { mossTint: new THREE.Color(...moss), lichenTint: new THREE.Color(...lichen), origin: new THREE.Vector4(...origin, step), vein: new THREE.Vector4(...(vein ?? NO_VEIN)) };
  return { geometry, matrix: place };
}

/** Load a pack from an address, or from bytes at hand. */
export async function loadRockPack(source: string | URL | Uint8Array): Promise<RockPack> {
  let data = source as Uint8Array;
  if (!(source instanceof Uint8Array)) {
    const response = await fetch(source);
    if (!response.ok) {
      throw new Error(`The rock pack "${source}" could not be loaded (${response.status}).`);
    }
    data = new Uint8Array(await response.arrayBuffer());
  }
  const { info, levels, collision, walkable } = await readRockPack(data);
  const built = levels.map((meshes, index) => ({ ...info.levels[index], parts: meshes.map(toPart) }));
  return {
    info,
    levels: built,
    collision: unpackTriangles(collision),
    walkable: walkable && unpackTriangles(walkable),
    dispose: () => built.forEach(({ parts }) => parts.forEach(({ geometry }) => geometry.dispose()))
  };
}
