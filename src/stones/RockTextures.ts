import { ROCK_TEXTURE_CONFIG, type RockTextureKey } from '../config/rockTextureConfig';
import type { StoneSurfaceTexture } from '../world/stones/StoneTextureShader';
import { findStage } from './StoneGeneration';
import { stageParam, type StoneStage } from './StoneStages';
import { surfaceMaps } from './SurfaceMaps';

/** The scan the Texture stage asks for, or undefined while the stage is off. */
export function resolveSurfaceTexture(
  stages: readonly StoneStage[],
  key: RockTextureKey
): StoneSurfaceTexture | undefined {
  const stage = findStage(stages, 'texture');
  if (stage === undefined || !stage.enabled) {
    return undefined;
  }
  const { file, meanLinear, contrast } = ROCK_TEXTURE_CONFIG.surfaces[key];
  return {
    ...surfaceMaps(ROCK_TEXTURE_CONFIG.directory, file),
    meanLinear,
    contrast,
    strength: stageParam(stage, 'strength', 'texture'),
    tint: stageParam(stage, 'tint', 'texture'),
    normalStrength: stageParam(stage, 'normalStrength', 'texture'),
    size: stageParam(stage, 'size', 'texture'),
    detail: stageParam(stage, 'detail', 'texture')
  };
}
