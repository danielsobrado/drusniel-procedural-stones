import * as THREE from 'three';
import { ROCK_TEXTURE_CONFIG, type RockTextureKey } from '../config/rockTextureConfig';
import type { StoneSurfaceTexture } from '../world/stones/StoneTextureShader';
import { findStage } from './StoneGeneration';
import { stageParam, type StoneStage } from './StoneStages';

interface RockTextureMaps {
  readonly color: THREE.Texture;
  readonly normal: THREE.Texture;
}

const loadedMaps = new Map<RockTextureKey, RockTextureMaps>();

function loadMap(file: string, colorSpace: THREE.ColorSpace): THREE.Texture {
  const texture = new THREE.TextureLoader().load(
    `${ROCK_TEXTURE_CONFIG.directory}/${file}`,
    undefined,
    undefined,
    () => console.error(`Rock texture "${file}" could not be loaded.`)
  );
  texture.name = file;
  texture.colorSpace = colorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = ROCK_TEXTURE_CONFIG.anisotropy;
  return texture;
}

/** Shared for the lifetime of the page; materials borrow and never dispose them. */
function rockTextureMaps(key: RockTextureKey): RockTextureMaps {
  let maps = loadedMaps.get(key);
  if (maps === undefined) {
    const surface = ROCK_TEXTURE_CONFIG.surfaces[key];
    maps = {
      color: loadMap(surface.color, THREE.SRGBColorSpace),
      normal: loadMap(surface.normal, THREE.NoColorSpace)
    };
    loadedMaps.set(key, maps);
  }
  return maps;
}

/** The scan the Texture stage asks for, or undefined while the stage is off. */
export function resolveSurfaceTexture(
  stages: readonly StoneStage[],
  key: RockTextureKey
): StoneSurfaceTexture | undefined {
  const stage = findStage(stages, 'texture');
  if (stage === undefined || !stage.enabled) {
    return undefined;
  }
  const { meanLinear, contrast } = ROCK_TEXTURE_CONFIG.surfaces[key];
  return {
    ...rockTextureMaps(key),
    meanLinear,
    contrast,
    strength: stageParam(stage, 'strength', 'texture'),
    tint: stageParam(stage, 'tint', 'texture'),
    normalStrength: stageParam(stage, 'normalStrength', 'texture'),
    size: stageParam(stage, 'size', 'texture')
  };
}
