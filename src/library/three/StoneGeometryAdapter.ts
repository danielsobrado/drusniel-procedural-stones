import * as THREE from 'three';
import type { PartMaterial } from '../rockScene';
import type { StoneSurfaceData } from '../../stones/StoneSurface';
import { measureBluff } from '../../world/stones/StoneBluff';
import type { StoneMeshData } from '../../world/stones/StoneGeometry';

function finalizeGeometry(
  geometry: THREE.BufferGeometry,
  indices: Uint16Array
): THREE.BufferGeometry {
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

/** Convert renderer-neutral raw stone mesh data into a Three.js BufferGeometry. */
export function createStoneGeometry(mesh: StoneMeshData): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(mesh.normals, 3));
  geometry.setAttribute('stoneTone', new THREE.BufferAttribute(mesh.tones, 1));
  geometry.setAttribute('stoneWear', new THREE.BufferAttribute(mesh.wears, 1));
  geometry.setAttribute('stoneBounce', new THREE.BufferAttribute(mesh.bounces, 1));
  geometry.setAttribute('stoneMoss', new THREE.BufferAttribute(mesh.mosses, 1));
  geometry.setAttribute('stoneMineral', new THREE.BufferAttribute(mesh.minerals, 1));
  geometry.setAttribute('stoneWeathering', new THREE.BufferAttribute(mesh.weatherings, 1));
  geometry.setAttribute('stoneCavity', new THREE.BufferAttribute(mesh.cavities, 1));
  return finalizeGeometry(geometry, mesh.indices);
}

/** Where each vertex of a body lies in the vein field: its origin, and 2 for rock or 3 for solid ore. */
export function veinAttribute({ origin, solid }: Pick<PartMaterial, 'origin' | 'solid'>, vertexCount: number): THREE.BufferAttribute {
  const place = [...origin, solid ? 3 : 2];
  return new THREE.BufferAttribute(Float32Array.from({ length: vertexCount * 4 }, (_, at) => place[at % 4]), 4);
}

/** Map a mesh and its surface data onto the geometry attributes the stone material reads. */
export function createStoneAssetGeometry(asset: {
  readonly mesh: StoneMeshData;
  readonly surface: StoneSurfaceData;
  readonly material?: PartMaterial;
  readonly fresh?: Float32Array;
  readonly occlusion?: Float32Array;
}): THREE.BufferGeometry {
  const { mesh, surface, material } = asset;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(mesh.normals, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(surface.colors, 3));
  geometry.setAttribute('stoneEdge', new THREE.BufferAttribute(mesh.wears, 1));
  geometry.setAttribute('stoneWet', new THREE.BufferAttribute(surface.wetness, 1));
  geometry.setAttribute('stoneBedding', new THREE.BufferAttribute(surface.bedding, 1));
  geometry.setAttribute('stoneWeathering', new THREE.BufferAttribute(surface.weathering, 1));
  geometry.setAttribute('stoneMoss', new THREE.BufferAttribute(surface.moss, 1));
  geometry.setAttribute('stoneBluff', new THREE.BufferAttribute(measureBluff(mesh.positions, mesh.normals, mesh.indices), 1));
  geometry.setAttribute('stoneLichen', new THREE.BufferAttribute(surface.lichen, 1));
  geometry.setAttribute('stoneGrowthSeed', new THREE.BufferAttribute(surface.growthSeed, 1));
  geometry.setAttribute(
    'stoneGrowthPosition',
    new THREE.BufferAttribute(surface.growthPosition, 3)
  );
  geometry.setAttribute('stoneMossColor', new THREE.BufferAttribute(surface.mossColor, 3));
  geometry.setAttribute('stoneLichenColor', new THREE.BufferAttribute(surface.lichenColor, 3));
  if (mesh.ice !== undefined) {
    geometry.setAttribute('ice', new THREE.BufferAttribute(mesh.ice, 2));
  }
  if (asset.fresh !== undefined) {
    geometry.setAttribute('fresh', new THREE.BufferAttribute(asset.fresh, 1));
  }
  if (asset.occlusion !== undefined) {
    geometry.setAttribute('stoneOcclusion', new THREE.BufferAttribute(asset.occlusion, 1));
  }
  if (material !== undefined) {
    geometry.setAttribute('vein', veinAttribute(material, mesh.positions.length / 3));
  }
  return finalizeGeometry(geometry, mesh.indices);
}
