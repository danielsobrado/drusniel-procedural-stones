import * as THREE from 'three';
import type { RockTextureKey } from '../config/rockTextureConfig';
import { createLabWorldConfig, type WorldConfig } from '../world/WorldConfig';
import { applyStoneSurfaceShader, type StoneMaterial } from '../world/stones/StoneGrowthShader';
import { isPhysicalStyle } from '../world/stones/StoneLayerShader';
import { findStage } from './StoneGeneration';
import { resolveSurfaceTexture } from './RockTextures';
import { resolveStoneLayers, type LayerContext } from './StoneLayerSettings';
import { stageParam, type StoneStage } from './StoneStages';

/** Preview distances keep detail alive across the whole lab viewport. */
const GRAIN_FADE = 90;
const GROWTH_FADE = 140;
const SURFACE_STAGES = new Set(['grain', 'texture', 'patina', 'moss-lichen', 'minerals', 'dust', 'snow', 'fissures', 'paint']);

export interface StoneAppearance extends LayerContext {
  readonly stages: readonly StoneStage[];
  readonly textureKey: RockTextureKey;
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
  sheets
}: StoneAppearance): string {
  const surface = stages.filter(({ kind, enabled }) => enabled && SURFACE_STAGES.has(kind));
  return JSON.stringify([surface, textureKey, style, bands, debugView, maxSlope, rich, sheets]);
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

let sharedGrainTexture: THREE.Texture | null = null;

export function labGrainTexture(): THREE.Texture {
  if (sharedGrainTexture === null) {
    const texture = new THREE.TextureLoader().load('./perlinnoise.webp');
    texture.name = 'stone-lab-grain';
    texture.colorSpace = THREE.NoColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    sharedGrainTexture = texture;
  }
  return sharedGrainTexture;
}

export function createStoneMaterial(appearance: StoneAppearance): StoneMaterial {
  const { stages, textureKey, style, debugView } = appearance;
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
  applyStoneSurfaceShader(
    material,
    config,
    needsGrain ? labGrainTexture() : undefined,
    resolveSurfaceTexture(stages, textureKey),
    resolveStoneLayers(stages, appearance)
  );
  return material;
}
