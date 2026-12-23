import * as THREE from 'three';
import { ROCK_TEXTURE_CONFIG } from '../config/rockTextureConfig';

export interface SurfaceMaps {
  readonly color: THREE.Texture;
  readonly normal: THREE.Texture;
  /** Occlusion, roughness and height. */
  readonly arm: THREE.Texture;
}

const loaded = new Map<string, SurfaceMaps>();

function loadMap(url: string, colorSpace: THREE.ColorSpace): THREE.Texture {
  const texture = new THREE.TextureLoader().load(url, undefined, undefined, () =>
    console.error(`Texture "${url}" could not be loaded.`)
  );
  texture.name = url;
  texture.colorSpace = colorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = ROCK_TEXTURE_CONFIG.anisotropy;
  return texture;
}

/** Shared for the lifetime of the page; materials borrow and never dispose them. */
export function surfaceMaps(directory: string, file: string): SurfaceMaps {
  const base = `${directory}/${file}`;
  let maps = loaded.get(base);
  if (maps === undefined) {
    maps = {
      color: loadMap(`${base}-color.webp`, THREE.SRGBColorSpace),
      normal: loadMap(`${base}-normal.webp`, THREE.NoColorSpace),
      arm: loadMap(`${base}-arm.webp`, THREE.NoColorSpace)
    };
    loaded.set(base, maps);
  }
  return maps;
}
