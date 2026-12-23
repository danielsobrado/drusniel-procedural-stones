import * as THREE from 'three';
import { ROCK_TEXTURE_CONFIG } from '../config/rockTextureConfig';

/**
 * Where rock and ground maps come from. Paths look like
 * `textures/rocks/basalt-color.webp`; the ending `-color`, `-normal` or `-arm`
 * names the map. Return undefined for a map that is not at hand.
 */
export interface StoneTextureSource {
  texture(path: string): THREE.Texture | undefined;
}

export interface SurfaceMaps {
  readonly color: THREE.Texture;
  readonly normal: THREE.Texture;
  /** Occlusion, roughness and height. */
  readonly arm: THREE.Texture;
}

export const GRAIN_PATH = 'perlinnoise.webp';

/** Loads maps below a base URL, each one once, and owns them. */
export class UrlTextures implements StoneTextureSource {
  private readonly loaded = new Map<string, THREE.Texture>();
  private readonly pending = new Set<Promise<void>>();
  private readonly base: string;

  public constructor(baseUrl: string) {
    this.base = baseUrl.replace(/\/+$/, '');
  }

  public texture(path: string): THREE.Texture {
    let texture = this.loaded.get(path);
    if (texture === undefined) {
      texture = this.load(path);
      this.loaded.set(path, texture);
    }
    return texture;
  }

  /** Settles once every map asked for so far has arrived or failed. */
  public async ready(): Promise<void> {
    await Promise.all(this.pending);
  }

  public dispose(): void {
    for (const texture of this.loaded.values()) {
      texture.dispose();
    }
    this.loaded.clear();
  }

  private load(path: string): THREE.Texture {
    const url = `${this.base}/${path}`;
    let settle = (): void => undefined;
    const arrival = new Promise<void>((resolve) => {
      settle = resolve;
    });
    this.pending.add(arrival);
    void arrival.then(() => this.pending.delete(arrival));
    const texture = new THREE.TextureLoader().load(
      url,
      () => settle(),
      undefined,
      () => {
        console.error(`Texture "${url}" could not be loaded.`);
        settle();
      }
    );
    texture.name = url;
    texture.colorSpace = path.includes('-color.') ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    if (path !== GRAIN_PATH) {
      texture.anisotropy = ROCK_TEXTURE_CONFIG.anisotropy;
    }
    return texture;
  }
}

/** The three maps of a surface, or undefined when the source lacks one. */
export function surfaceMapsFrom(
  source: StoneTextureSource,
  directory: string,
  file: string
): SurfaceMaps | undefined {
  const at = (map: string): THREE.Texture | undefined =>
    source.texture(`${directory.replace(/^\.\//, '')}/${file}-${map}.webp`);
  const [color, normal, arm] = [at('color'), at('normal'), at('arm')];
  return color && normal && arm && { color, normal, arm };
}
