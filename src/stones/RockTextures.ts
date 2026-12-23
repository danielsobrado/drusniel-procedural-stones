import { ROCK_TEXTURE_CONFIG, type RockTextureKey } from '../config/rockTextureConfig';
import type { StoneSurfaceTexture } from '../world/stones/StoneTextureShader';
import { findStage } from './StoneGeneration';
import { stageParam, type StoneStage } from './StoneStages';
import { surfaceMapsFrom, type StoneTextureSource } from './TextureSource';

/** The scan the Texture stage asks for, or undefined while the stage is off or its maps are missing. */
export function resolveSurfaceTexture(
  stages: readonly StoneStage[],
  key: RockTextureKey,
  textures: StoneTextureSource
): StoneSurfaceTexture | undefined {
  const stage = findStage(stages, 'texture');
  if (stage === undefined || !stage.enabled) {
    return undefined;
  }
  const { file, meanLinear, contrast } = ROCK_TEXTURE_CONFIG.surfaces[key];
  const maps = surfaceMapsFrom(textures, ROCK_TEXTURE_CONFIG.directory, file);
  return (
    maps && {
      ...maps,
      meanLinear,
      contrast,
      ...textureStrengths(stage)
    }
  );
}

/** How strongly the Texture stage applies a surface. */
export function textureStrengths(
  stage: StoneStage
): Pick<StoneSurfaceTexture, 'strength' | 'tint' | 'normalStrength' | 'size' | 'detail'> {
  return {
    strength: stageParam(stage, 'strength', 'texture'),
    tint: stageParam(stage, 'tint', 'texture'),
    normalStrength: stageParam(stage, 'normalStrength', 'texture'),
    size: stageParam(stage, 'size', 'texture'),
    detail: stageParam(stage, 'detail', 'texture')
  };
}
