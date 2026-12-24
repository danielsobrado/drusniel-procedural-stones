import * as THREE from 'three';
import {
  MATERIAL_CONFIG,
  TEXTURED_PARTS,
  type PartTextures,
  type RockMaterial,
  type TexturedPart,
  type TextureMap
} from '../config/materialConfig';
import { ROCK_TEXTURE_CONFIG } from '../config/rockTextureConfig';
import type { OwnImages, OwnSurface } from '../world/stones/StoneOwnTextureShader';
import type { StoneTextureSource } from './TextureSource';

/** Maps that hold colours to look at rather than numbers. */
const COLOR_MAPS: ReadonlySet<TextureMap> = new Set(['color', 'glow']);
const BYTE = 255;

/** Pixels from the bottom row up, four bytes each. */
interface Pixels {
  readonly data: Uint8ClampedArray | Uint8Array;
  readonly width: number;
  readonly height: number;
}

interface Drawable {
  readonly width: number;
  readonly height: number;
  readonly data?: ArrayLike<number>;
}

const drawableOf = (texture: THREE.Texture): Drawable | undefined => {
  const image = texture.image as (Drawable & { readonly naturalWidth?: number }) | null | undefined;
  return image && image.width > 0 && image.height > 0 ? image : undefined;
};

/** Images are drawn by a canvas; numbers already in memory are read as they are. */
function readPixels(texture: THREE.Texture, size: number): Pixels {
  const image = drawableOf(texture) as Drawable;
  if (image.data !== undefined) {
    const channels = image.data.length / (image.width * image.height);
    const data = Uint8Array.from({ length: image.width * image.height * 4 }, (_, at) => {
      const channel = at % 4;
      return channel < channels ? image.data![Math.floor(at / 4) * channels + channel] : channel === 3 ? BYTE : image.data![Math.floor(at / 4) * channels];
    });
    return { data, width: image.width, height: image.height };
  }
  if ((texture as THREE.CompressedTexture).isCompressedTexture) {
    throw new Error(`Texture "${texture.name}" is compressed. A material's own images must be plain ones, such as PNG, JPEG or WebP.`);
  }
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [size, size];
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (context === null) {
    throw new Error('No canvas is available to read the images of a material.');
  }
  if (texture.flipY) {
    context.setTransform(1, 0, 0, -1, 0, size);
  }
  context.imageSmoothingQuality = 'high';
  context.drawImage(image as unknown as CanvasImageSource, 0, 0, size, size);
  return { data: context.getImageData(0, 0, size, size).data, width: size, height: size };
}

/** Value of a channel, 0 to 255, at a place of another size. */
function sampler({ data, width, height }: Pixels, size: number): (x: number, y: number, channel: number) => number {
  if (width === size && height === size) {
    return (x, y, channel) => data[(y * size + x) * 4 + channel];
  }
  return (x, y, channel) => {
    const [u, v] = [((x + 0.5) / size) * width - 0.5, ((y + 0.5) / size) * height - 0.5];
    const [column, row] = [Math.floor(u), Math.floor(v)];
    const at = (dx: number, dy: number): number =>
      data[(((row + dy + height) % height) * width + ((column + dx + width) % width)) * 4 + channel];
    const [s, t] = [u - column, v - row];
    return (at(0, 0) * (1 - s) + at(1, 0) * s) * (1 - t) + (at(0, 1) * (1 - s) + at(1, 1) * s) * t;
  };
}

/** Linear light of every sRGB byte. */
const LINEAR = Float32Array.from({ length: BYTE + 1 }, (_, value) => new THREE.Color().setRGB(value / BYTE, 0, 0, THREE.SRGBColorSpace).r);
const powerOfTwo = (value: number): number => 2 ** Math.ceil(Math.log2(Math.max(1, value)));

function layers(name: string, size: number, depth: number, colorSpace: THREE.ColorSpace): THREE.DataArrayTexture {
  const texture = new THREE.DataArrayTexture(new Uint8Array(size * size * depth * 4), size, size, depth);
  texture.name = `material-${name}`;
  texture.format = THREE.RGBAFormat;
  texture.colorSpace = colorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = ROCK_TEXTURE_CONFIG.anisotropy;
  return texture;
}

/** Images of one part, as far as they are at hand. */
type Found = Partial<Record<TextureMap, THREE.Texture>>;

/** The images of a material side by side in few textures, filled in as they arrive. */
class PackedImages implements OwnImages {
  public readonly color: THREE.DataArrayTexture;
  public readonly relief: THREE.DataArrayTexture;
  public readonly light?: THREE.DataArrayTexture;
  public readonly means: THREE.Vector3[];
  public readonly aspects: number[];
  public readonly present: THREE.Vector4[];
  public users = 0;

  public constructor(
    public readonly parts: readonly TexturedPart[],
    private readonly found: readonly Found[]
  ) {
    const depth = parts.length;
    this.color = layers('color', 1, depth, THREE.SRGBColorSpace);
    this.relief = layers('relief', 1, depth, THREE.NoColorSpace);
    if (found.some(({ glow, metalness, arm }) => glow || metalness || arm)) {
      this.light = layers('light', 1, depth, THREE.SRGBColorSpace);
    }
    this.means = parts.map(() => new THREE.Vector3(0.5, 0.5, 0.5));
    this.aspects = parts.map(() => 1);
    this.present = parts.map(() => new THREE.Vector4());
    this.fill();
  }

  public get waiting(): boolean {
    return this.found.some((maps) => Object.values(maps).some((texture) => drawableOf(texture) === undefined));
  }

  public fill(): void {
    const ready = this.found.map((maps) => Object.fromEntries(Object.entries(maps).filter(([, texture]) => drawableOf(texture) !== undefined)) as Found);
    const edges = ready.flatMap((maps) => Object.values(maps).map((texture) => Math.max(drawableOf(texture)!.width, drawableOf(texture)!.height)));
    const size = Math.min(MATERIAL_CONFIG.images.largest, powerOfTwo(Math.max(1, ...edges)));
    const stride = size * size * 4;
    const make = (): Uint8Array => new Uint8Array(stride * this.parts.length);
    const [color, relief, light] = [make(), make(), make()];
    ready.forEach((maps, layer) => {
      const read = (map: TextureMap): ReturnType<typeof sampler> | undefined => maps[map] && sampler(readPixels(maps[map], size), size);
      const [tone, normal, rough, metal, open, height, glow, arm] = (['color', 'normal', 'roughness', 'metalness', 'occlusion', 'height', 'glow', 'arm'] as const).map(read);
      const mean = new THREE.Vector3();
      for (let y = 0; y < size; y += 1) {
        for (let x = 0; x < size; x += 1) {
          const at = layer * stride + (y * size + x) * 4;
          for (let channel = 0; channel < 3; channel += 1) {
            color[at + channel] = tone?.(x, y, channel) ?? 128;
            light[at + channel] = glow?.(x, y, channel) ?? 0;
          }
          mean.x += LINEAR[color[at]];
          mean.y += LINEAR[color[at + 1]];
          mean.z += LINEAR[color[at + 2]];
          color[at + 3] = height?.(x, y, 0) ?? 128;
          relief[at] = normal?.(x, y, 0) ?? 128;
          relief[at + 1] = normal?.(x, y, 1) ?? 128;
          relief[at + 2] = rough?.(x, y, 0) ?? arm?.(x, y, 1) ?? 128;
          relief[at + 3] = open?.(x, y, 0) ?? arm?.(x, y, 0) ?? BYTE;
          light[at + 3] = metal?.(x, y, 0) ?? arm?.(x, y, 2) ?? 0;
        }
      }
      this.means[layer].copy(mean.divideScalar(size * size));
      const shape = maps.color ?? Object.values(maps)[0];
      const image = shape && drawableOf(shape);
      this.aspects[layer] = image ? image.width / image.height : 1;
      this.present[layer].set(tone ? 1 : 0, normal ? 1 : 0, rough ?? arm ? 1 : 0, metal ?? arm ? 1 : 0);
    });
    this.put(this.color, color, size);
    this.put(this.relief, relief, size);
    if (this.light) {
      this.put(this.light, light, size);
    }
  }

  public dispose(): void {
    [this.color, this.relief, this.light].forEach((texture) => texture?.dispose());
  }

  private put(texture: THREE.DataArrayTexture, data: Uint8Array, size: number): void {
    // Storage of another size has to be made anew.
    texture.dispose();
    texture.image = { data, width: size, height: size, depth: this.parts.length };
    texture.needsUpdate = true;
  }
}

/** Packed images by source, as every change of a slider asks for the same ones again. */
const packed = new WeakMap<StoneTextureSource, Map<string, PackedImages>>();

function packedImages(source: StoneTextureSource, textures: NonNullable<RockMaterial['textures']>): PackedImages | undefined {
  const worn = TEXTURED_PARTS.flatMap((part) => {
    const maps = Object.entries(textures[part]?.maps ?? {}).flatMap(([map, name]) => {
      const texture = source.texture(name, COLOR_MAPS.has(map as TextureMap) ? 'color' : 'data');
      return texture === undefined ? [] : [[map, texture] as const];
    });
    return maps.length === 0 ? [] : [[part, Object.fromEntries(maps) as Found] as const];
  });
  if (worn.length === 0) {
    return undefined;
  }
  const known = packed.get(source) ?? new Map<string, PackedImages>();
  packed.set(source, known);
  const key = JSON.stringify(worn.map(([part, maps]) => [part, Object.entries(maps).map(([map, texture]) => [map, texture.uuid])]));
  let images = known.get(key);
  if (images === undefined) {
    images = new PackedImages(worn.map(([part]) => part), worn.map(([, maps]) => maps));
    known.set(key, images);
    const made = images;
    if (made.waiting) {
      void source.ready?.().then(() => made.fill());
    }
  }
  for (const [name, other] of known) {
    if (other !== images && other.users === 0) {
      other.dispose();
      known.delete(name);
    }
  }
  return images;
}

/**
 * A material's own images, or nothing when it has none or none of them is at hand.
 * `material` keeps them until it is disposed.
 */
export function wearOwnImages(
  rock: Pick<RockMaterial, 'textures' | 'host'>,
  source: StoneTextureSource,
  material: THREE.Material,
  plain: boolean
): OwnSurface | undefined {
  const { textures, host } = rock;
  if (textures === undefined) {
    return undefined;
  }
  const { vein, ...rest } = textures;
  const settings: Readonly<Partial<Record<TexturedPart, PartTextures>>> = host === undefined ? rest : textures;
  const images = packedImages(source, settings);
  if (images === undefined) {
    return undefined;
  }
  images.users += 1;
  material.addEventListener('dispose', () => {
    images.users -= 1;
  });
  return { images, settings, plain };
}
