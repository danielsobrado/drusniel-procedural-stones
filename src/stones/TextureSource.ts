import * as THREE from 'three';
import { ROCK_TEXTURE_CONFIG } from '../config/rockTextureConfig';

/**
 * Where rock and ground maps come from. Paths look like
 * `textures/rocks/basalt-color.webp`; the ending `-color`, `-normal` or `-arm`
 * names the map. Return undefined for a map that is not at hand.
 */
export interface StoneTextureSource {
  /** `use` tells maps of colour from maps of numbers where the path does not. */
  texture(path: string, use?: TextureUse): THREE.Texture | undefined;
  /** Settles once every map asked for so far has arrived or failed. Needed for images that load later. */
  ready?(): Promise<void>;
}

export type TextureUse = 'color' | 'data';

export interface SurfaceMaps {
  readonly color: THREE.Texture;
  readonly normal: THREE.Texture;
  /** Occlusion, roughness and height. */
  readonly arm: THREE.Texture;
}

export const GRAIN_PATH = 'perlinnoise.webp';

/** Paths that need no base: another host, data, a blob or the root of this one. */
const WHOLE_ADDRESS = /^([a-z][a-z\d+.-]*:|\/)/i;

/** Loads maps below a base URL, each one once, and owns them. */
export class UrlTextures implements StoneTextureSource {
  private readonly loaded = new Map<string, THREE.Texture>();
  private readonly pending = new Set<Promise<void>>();
  private readonly base: string;

  public constructor(baseUrl: string) {
    this.base = baseUrl.replace(/\/+$/, '');
  }

  public texture(path: string, use: TextureUse = path.includes('-color.') ? 'color' : 'data'): THREE.Texture {
    let texture = this.loaded.get(path);
    if (texture === undefined) {
      texture = this.load(path, use);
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

  private load(path: string, use: TextureUse): THREE.Texture {
    const url = WHOLE_ADDRESS.test(path) ? path : `${this.base}/${path}`;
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
    texture.colorSpace = use === 'color' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    if (path !== GRAIN_PATH) {
      texture.anisotropy = ROCK_TEXTURE_CONFIG.anisotropy;
    }
    return texture;
  }
}

/** Textures by the names a material gives its images: ready ones, or addresses to load. `rest` supplies everything else. */
export class NamedTextures implements StoneTextureSource {
  private readonly loader = new UrlTextures('.');

  public constructor(
    private readonly named: Readonly<Record<string, THREE.Texture | string>>,
    private readonly rest?: StoneTextureSource
  ) {}

  public texture(path: string, use?: TextureUse): THREE.Texture | undefined {
    const found = Object.hasOwn(this.named, path) ? this.named[path] : undefined;
    return found === undefined ? this.rest?.texture(path, use) : typeof found === 'string' ? this.loader.texture(found, use) : found;
  }

  public async ready(): Promise<void> {
    await Promise.all([this.loader.ready(), this.rest?.ready?.()]);
  }

  /** Free what this loaded; textures handed in stay with their owner. */
  public dispose(): void {
    this.loader.dispose();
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
