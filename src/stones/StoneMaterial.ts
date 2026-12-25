import * as THREE from 'three';
import type { RockTextureKey } from '../config/rockTextureConfig';
import { createLabWorldConfig, type WorldConfig } from '../world/WorldConfig';
import { applyStoneSurfaceShader, type StoneMaterial } from '../world/stones/StoneGrowthShader';
import { isPhysicalStyle } from '../world/stones/StoneLayerShader';
import { findStage } from './StoneGeneration';
import { materialOf } from '../mining/MaterialSettings';
import { wearOwnImages } from './OwnImages';
import { resolveSurfaceTexture } from './RockTextures';
import { resolveStoneLayers, type LayerContext } from './StoneLayerSettings';
import { stageParam, type StoneStage } from './StoneStages';
import { GRAIN_PATH, type StoneTextureSource } from './TextureSource';
import type { StoneSurfaceTexture } from '../world/stones/StoneTextureShader';

/** Preview distances keep detail alive across the whole lab viewport. */
const GRAIN_FADE = 90;
const GROWTH_FADE = 140;
const SURFACE_STAGES = new Set(['grain', 'texture', 'patina', 'moss-lichen', 'minerals', 'ice', 'dust', 'snow', 'fissures', 'paint']);

export interface StoneAppearance extends LayerContext {
  /** Clear ice seen from within, which has a shader of its own. */
  readonly cave?: { readonly rock: boolean; readonly shut: boolean };
  readonly stages: readonly StoneStage[];
  readonly textureKey: RockTextureKey;
}

/** Rocks with cracks cut into their mesh need none drawn on them. */
export function withoutDrawnCracks(stages: readonly StoneStage[]): readonly StoneStage[] {
  return stages.filter(({ kind }) => kind !== 'fissures');
}

/** Surface uniforms are baked at compile time, so this keys rebuilds. */
export function stoneMaterialSignature({
  stages,
  textureKey,
  style,
  bands,
  debugView,
  maxSlope,
  rich,
  sheets,
  material,
  cave,
  snowLight
}: StoneAppearance): string {
  const surface = stages.filter(({ kind, enabled }) => enabled && SURFACE_STAGES.has(kind));
  return JSON.stringify([surface, textureKey, style, bands, debugView, maxSlope, rich, sheets, material, ...(cave ? [cave] : []), ...(snowLight ? ['snow'] : [])]);
}

export function stoneShaderConfig(stages: readonly StoneStage[]): WorldConfig {
  const grain = findStage(stages, 'grain');
  const enabled = grain?.enabled ?? false;
  return createLabWorldConfig({
    stoneGrainStrength: enabled ? stageParam(grain, 'strength', 'grain') : 0,
    stoneGrainNormalStrength: enabled ? stageParam(grain, 'normalStrength', 'grain') : 0,
    stoneGrainSize: stageParam(grain, 'size', 'grain'),
    stoneGrowthDetailStrength: enabled ? stageParam(grain, 'growthDetail', 'grain') : 0,
    stoneGrainFadeDistance: GRAIN_FADE,
    stoneGrowthDetailFadeDistance: GROWTH_FADE
  });
}

/** Maps a material is made with; layers whose maps are absent stay plain. */
export interface StoneMaterialMaps {
  readonly grain?: THREE.Texture;
  readonly surface?: StoneSurfaceTexture;
  /** Where a rock material's own images come from. */
  readonly own?: StoneTextureSource;
}

/** Material for an appearance, with its maps taken from a texture source. */
export function createStoneMaterial(
  appearance: StoneAppearance,
  textures: StoneTextureSource
): StoneMaterial {
  const { stages, textureKey } = appearance;
  return createStoneMaterialWith(appearance, {
    grain: textures.texture(GRAIN_PATH),
    surface: resolveSurfaceTexture(stages, textureKey, textures),
    own: textures
  });
}

export function createStoneMaterialWith(
  appearance: StoneAppearance,
  { grain, surface, own }: StoneMaterialMaps
): StoneMaterial {
  const { stages, style, debugView } = appearance;
  const config = stoneShaderConfig(stages);
  const material = isPhysicalStyle(style)
    ? new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0 })
    : new THREE.MeshLambertMaterial({ vertexColors: true });
  material.name = 'stone-lab-detail-material';
  material.dithering = true;
  material.flatShading = style === 'lowpoly';
  material.toneMapped = debugView === 'none';
  material.fog = debugView === 'none';
  const needsGrain = config.stoneGrainStrength > 0 || config.stoneGrainNormalStrength > 0;
  const layers = resolveStoneLayers(stages, appearance);
  const worn = own && appearance.material && wearOwnImages(materialOf(appearance.material), own, material, appearance.rich !== true);
  applyStoneSurfaceShader(
    material,
    config,
    needsGrain ? grain : undefined,
    surface,
    worn && layers.ore ? { ...layers, ore: { ...layers.ore, own: worn } } : layers
  );
  return material;
}
