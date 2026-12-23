import type * as THREE from 'three';
import { createStoneAssetGeometry } from '../library/three/StoneGeometryAdapter';
import type { StoneMeshData } from '../world/stones/StoneGeometry';
import type { StoneBuildSettings } from './StoneGeneration';
import { buildStoneSurfaceData } from './StoneSurface';

export {
  applyStagesToRecipe,
  findStage,
  generateLabStoneMesh,
  generateStoneFormMesh,
  isClippedStone,
  resolveLabRecipe,
  resolveStageMeshOptions
} from './StoneGeneration';
export type { ClippedStoneSettings, StoneBuildSettings } from './StoneGeneration';

/** Assemble the Lab's renderable BufferGeometry from generated mesh data. */
export function buildStoneGeometry(
  mesh: StoneMeshData,
  settings: StoneBuildSettings
): THREE.BufferGeometry {
  return createStoneAssetGeometry({ mesh, surface: buildStoneSurfaceData(mesh, settings) });
}
