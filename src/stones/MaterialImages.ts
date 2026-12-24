import * as THREE from 'three';
import { MATERIAL_CONFIG } from '../config/materialConfig';
import type { ExportTextures } from '../export/TexturedStoneExport';
import type { MaterialSettings } from '../mining/MaterialSettings';
import { LAB_TEXTURES } from './SurfaceMaps';
import type { StoneTextureSource, TextureUse } from './TextureSource';

const DATABASE = 'procedural-stone-lab.images';
const STORE = 'images';
/** Names of images kept here; anything else a material asks for is not fetched. */
const NAME = /^image-[0-9a-f]{20}$/;
const DATA_URL = /^data:image\/(png|jpeg|webp);base64,/;
const QUALITY = 0.92;
const KEEP_MS = 30 * 24 * 3600 * 1000;

interface Kept {
  readonly blob: Blob;
  readonly used: number;
}

const settled = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('The images on this device cannot be read.'));
  });

/**
 * Images that people give their materials. They stay on this device: in memory while in
 * use, and in the browser's database. Everything else comes from the Lab's own maps.
 */
export class MaterialImages implements StoneTextureSource {
  private readonly loaded = new Map<string, { readonly texture: THREE.Texture; readonly blob: Blob; readonly address: string }>();
  private readonly absent = new Set<string>();
  private readonly database = this.open();

  public texture(path: string, use?: TextureUse): THREE.Texture | undefined {
    const own = this.loaded.get(path)?.texture;
    // Only a material's own images are asked for by use; an address in a shared material is never followed.
    return own ?? (use === undefined ? LAB_TEXTURES.texture(path) : undefined);
  }

  public ready(): Promise<void> {
    return LAB_TEXTURES.ready();
  }

  /** Bring images from the database into memory. */
  public async load(names: readonly string[]): Promise<void> {
    await Promise.all(
      names
        .filter((name) => !this.loaded.has(name) && !this.absent.has(name))
        .map(async (name) => {
          const kept = NAME.test(name) ? await this.read(name) : undefined;
          if (kept === undefined) {
            this.absent.add(name);
          } else {
            await this.keep(name, kept.blob);
          }
        })
    );
  }

  /** Images that are not on this device; ask after `load`. */
  public missing(names: readonly string[]): string[] {
    return names.filter((name) => !this.loaded.has(name));
  }

  /** What an exported model wears outside: the images of the skin, or of the inside where the skin has none. */
  public exportOf(material: MaterialSettings | null): ExportTextures | undefined {
    const { skin, inside } = material?.own?.textures ?? {};
    const worn = skin ?? inside;
    const maps = Object.entries(worn?.maps ?? {}).flatMap(([map, name]) => {
      const image = this.loaded.get(name)?.texture.image as ImageBitmap | undefined;
      return image === undefined ? [] : [[map, image] as const];
    });
    return worn === undefined || maps.length === 0 ? undefined : { ...worn, images: Object.fromEntries(maps) };
  }

  /** Address of an image for the interface. */
  public address(name: string): string | undefined {
    return this.loaded.get(name)?.address;
  }

  /** Take in a picture: brought to a sensible size, stored here, and known by its content. */
  public async add(file: Blob): Promise<string> {
    const picture = await createImageBitmap(file).catch(() => {
      throw new Error('This file is not a picture that the browser can read.');
    });
    const share = Math.min(1, MATERIAL_CONFIG.images.largest / Math.max(picture.width, picture.height));
    let blob = file;
    if (share < 1 || !/^image\/(png|jpeg|webp)$/.test(file.type)) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(picture.width * share));
      canvas.height = Math.max(1, Math.round(picture.height * share));
      const context = canvas.getContext('2d') as CanvasRenderingContext2D;
      context.imageSmoothingQuality = 'high';
      context.drawImage(picture, 0, 0, canvas.width, canvas.height);
      blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((made) => (made === null ? reject(new Error('The picture could not be made smaller.')) : resolve(made)), 'image/webp', QUALITY);
      });
    }
    picture.close();
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));
    const name = `image-${[...digest.subarray(0, 10)].map((byte) => byte.toString(16).padStart(2, '0')).join('')}`;
    await this.keep(name, blob);
    await this.write(name, blob);
    return name;
  }

  /** Images as text, to embed in a file. */
  public async embed(names: readonly string[]): Promise<Record<string, string>> {
    await this.load(names);
    const found = names.flatMap((name) => {
      const entry = this.loaded.get(name);
      return entry === undefined ? [] : [[name, entry.blob] as const];
    });
    return Object.fromEntries(
      await Promise.all(
        found.map(async ([name, blob]) => {
          const bytes = new Uint8Array(await blob.arrayBuffer());
          let text = '';
          for (let at = 0; at < bytes.length; at += 0x8000) {
            text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
          }
          return [name, `data:${blob.type};base64,${btoa(text)}`] as const;
        })
      )
    );
  }

  /** Take in the images that a file has embedded. Returns new names for those that had others. */
  public async accept(images: unknown): Promise<Map<string, string>> {
    const names = new Map<string, string>();
    for (const [name, url] of Object.entries(typeof images === 'object' && images !== null ? images : {})) {
      if (typeof url === 'string' && DATA_URL.test(url)) {
        const [head, data] = url.split(',');
        const bytes = Uint8Array.from(atob(data), (character) => character.charCodeAt(0));
        names.set(name, await this.add(new Blob([bytes], { type: head.slice(5, head.indexOf(';')) })));
      }
    }
    return names;
  }

  /** Forget stored images that nothing in use names and that were last used long ago. */
  public async sweep(inUse: ReadonlySet<string>): Promise<void> {
    const store = (await this.database)?.transaction(STORE, 'readwrite').objectStore(STORE);
    if (store === undefined) {
      return;
    }
    const names = await settled(store.getAllKeys());
    const entries = await settled(store.getAll() as IDBRequest<Kept[]>);
    entries.forEach(({ used, blob }, index) => {
      const name = names[index] as string;
      if (inUse.has(name)) {
        store.put({ blob, used: Date.now() } satisfies Kept, name);
      } else if (Date.now() - used > KEEP_MS) {
        store.delete(name);
      }
    });
  }

  private async keep(name: string, blob: Blob): Promise<void> {
    if (this.loaded.has(name)) {
      return;
    }
    const texture = new THREE.Texture(await createImageBitmap(blob));
    texture.name = name;
    this.loaded.set(name, { texture, blob, address: URL.createObjectURL(blob) });
    this.absent.delete(name);
  }

  private async open(): Promise<IDBDatabase | undefined> {
    try {
      const request = indexedDB.open(DATABASE, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      return await settled(request);
    } catch {
      // Without a database images last until the page is closed.
      return undefined;
    }
  }

  private async read(name: string): Promise<Kept | undefined> {
    const store = (await this.database)?.transaction(STORE).objectStore(STORE);
    return store === undefined ? undefined : settled(store.get(name) as IDBRequest<Kept | undefined>).catch(() => undefined);
  }

  private async write(name: string, blob: Blob): Promise<void> {
    const store = (await this.database)?.transaction(STORE, 'readwrite').objectStore(STORE);
    if (store !== undefined) {
      await settled(store.put({ blob, used: Date.now() } satisfies Kept, name)).catch(() => {
        throw new Error('This device has no room left for the picture.');
      });
    }
  }
}

export const MATERIAL_IMAGES = new MaterialImages();
