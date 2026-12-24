import type * as THREE from 'three';
import { DRESSING_CONFIG, type QualityLevel, type QualityTier } from '../../config/dressingConfig';
import { isFacetedRockId } from '../../config/facetedRockConfig';
import { LAB_CONFIG } from '../../config/labConfig';
import { LIBRARY_CONFIG } from '../../config/libraryConfig';
import { LOOKS_CONFIG } from '../../config/looksConfig';
import { resolveSurfaceTexture, textureStrengths } from '../../stones/RockTextures';
import { findStage } from '../../stones/StoneGeneration';
import { createStoneMaterialWith, withoutDrawnCracks } from '../../stones/StoneMaterial';
import { resolveSheeting } from '../../stones/StoneLayerSettings';
import { GRAIN_PATH, type StoneTextureSource } from '../../stones/TextureSource';
import type { StoneMaterial } from '../../world/stones/StoneGrowthShader';
import { normalizeRockRecipe } from '../RockRecipe';
import { createGeneratedSurface, type GeneratedSurface } from './generatedSurface';

/** How much fine detail to draw. */
export type RockQuality = Exclude<QualityLevel, 'auto'>;

export interface RockMaterialOptions {
  /** Rock scans; surfaces made in code stand in for what it lacks. */
  readonly textures?: StoneTextureSource;
  readonly quality?: RockQuality;
  /** Uniforms of the ground the rock blends into. */
  readonly ground?: Readonly<Record<string, THREE.IUniform>>;
}

let sharedSurface: GeneratedSurface | undefined;

/** One small texture set serves every rock on the page. */
function generatedSurface(): GeneratedSurface {
  sharedSurface ??= createGeneratedSurface();
  return sharedSurface;
}

export function qualityTier(quality: RockQuality = LIBRARY_CONFIG.quality): QualityTier {
  return DRESSING_CONFIG.quality[quality];
}

/**
 * The material of a recipe's look with all its layers, for geometry from
 * `createRockGeometry`. It borrows its textures; dispose it separately.
 */
export function createRockMaterial(recipe: unknown, options: RockMaterialOptions = {}): StoneMaterial {
  const { archetype, model, look, stages, textureKey, formation, material } = normalizeRockRecipe(recipe);
  const { textures, quality, ground } = options;
  const texture = findStage(stages, 'texture');
  const scan = textures && resolveSurfaceTexture(stages, textureKey, textures);
  const standIn = !scan && texture?.enabled ? generatedSurface() : undefined;
  return createStoneMaterialWith(
    {
      stages: model === null && isFacetedRockId(archetype) ? withoutDrawnCracks(stages) : stages,
      textureKey,
      style: look,
      bands: LOOKS_CONFIG.toon.bands,
      debugView: 'none',
      maxSlope: LAB_CONFIG.walk.maxSlope.default,
      sheets: model === null ? resolveSheeting(archetype, formation) : undefined,
      rich: qualityTier(quality).rich,
      floor: ground,
      material
    },
    {
      grain: textures?.texture(GRAIN_PATH) ?? generatedSurface().arm,
      surface: scan ?? (texture && standIn && { ...standIn, contrast: 1, ...textureStrengths(texture) }),
      own: textures
    }
  );
}
