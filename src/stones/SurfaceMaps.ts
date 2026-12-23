import type * as THREE from 'three';
import { GRAIN_PATH, surfaceMapsFrom, UrlTextures, type SurfaceMaps } from './TextureSource';

/** The Lab's own maps: shared for the lifetime of the page, so materials only borrow them. */
export const LAB_TEXTURES = new UrlTextures('.');

export function surfaceMaps(directory: string, file: string): SurfaceMaps {
  return surfaceMapsFrom(LAB_TEXTURES, directory, file) as SurfaceMaps;
}

export function labGrainTexture(): THREE.Texture {
  return LAB_TEXTURES.texture(GRAIN_PATH);
}
