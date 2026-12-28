import { EXPORT_CONFIG } from '../config/exportConfig';
import { packGlb, padded, parseGlb, type Gltf, type GltfMaterial } from './glb';
import type { KtxAnswer, KtxJob } from './ktxWorker';

const BASIS = 'KHR_texture_basisu';
/** Pictures that were packed last, as changing another option asks for them again. */
const KEPT = 8;

type Use = Pick<KtxJob, 'colour' | 'normal'>;

const packed = new Map<string, Promise<Uint8Array<ArrayBuffer>>>();
let worker: Worker | null = null;
let asked = 0;

function pack(job: Omit<KtxJob, 'id'>): Promise<Uint8Array<ArrayBuffer>> {
  worker ??= new Worker(new URL('./ktxWorker.ts', import.meta.url), { type: 'module' });
  const packing = worker;
  asked += 1;
  const id = asked;
  return new Promise((resolve, reject) => {
    const listeners = new AbortController();
    const { signal } = listeners;
    packing.addEventListener('message', ({ data }: MessageEvent<KtxAnswer>) => {
      if (data.id === id) {
        listeners.abort();
        if ('packed' in data) {
          resolve(data.packed);
        } else {
          reject(new Error(data.error));
        }
      }
    }, { signal });
    const failed = (): void => {
      listeners.abort();
      if (worker === packing) {
        worker = null;
      }
      reject(new Error('GPU textures could not be made on this device. Choose another texture format.'));
    };
    packing.addEventListener('error', failed, { signal });
    packing.addEventListener('messageerror', failed, { signal });
    try {
      packing.postMessage({ ...job, id } satisfies KtxJob);
    } catch (error) {
      listeners.abort();
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

async function pixelsOf(bytes: Uint8Array<ArrayBuffer>, type: string): Promise<Pick<KtxJob, 'data' | 'width' | 'height'>> {
  const image = await createImageBitmap(new Blob([bytes], { type }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  // Blocks are four texels wide.
  const [width, height] = [image.width, image.height].map((side) => Math.max(4, Math.round(side / 4) * 4));
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [width, height];
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(image, 0, 0, width, height);
  image.close();
  return { data: new Uint8Array(context.getImageData(0, 0, width, height).data.buffer), width, height };
}

function nameOf(bytes: Uint8Array, { colour, normal }: Use): string {
  let hash = 0x811c9dc5;
  for (const byte of bytes) {
    hash = Math.imul(hash ^ byte, 0x01000193);
  }
  return `${bytes.length}:${hash >>> 0}:${colour}:${normal}`;
}

function packedOnce(bytes: Uint8Array<ArrayBuffer>, type: string, use: Use): Promise<Uint8Array<ArrayBuffer>> {
  const name = nameOf(bytes, use);
  let result = packed.get(name);
  if (result === undefined) {
    result = pixelsOf(bytes, type).then((pixels) => pack({ ...pixels, ...use, ...EXPORT_CONFIG.ktx }));
    result.catch(() => packed.delete(name));
    packed.set(name, result);
    if (packed.size > KEPT) {
      packed.delete(packed.keys().next().value!);
    }
  }
  return result;
}

/** What each texture is read as, by the place of the texture. */
function usesOf({ materials = [] }: Gltf): Map<number, Use> {
  const uses = new Map<number, Use>();
  for (const { normalTexture, occlusionTexture, emissiveTexture, pbrMetallicRoughness = {} } of materials as readonly GltfMaterial[]) {
    const { baseColorTexture, metallicRoughnessTexture } = pbrMetallicRoughness;
    [baseColorTexture, emissiveTexture].forEach((info) => info && uses.set(info.index, { colour: true, normal: false }));
    [metallicRoughnessTexture, occlusionTexture].forEach((info) => info && uses.set(info.index, { colour: false, normal: false }));
    if (normalTexture !== undefined) {
      uses.set(normalTexture.index, { colour: false, normal: true });
    }
  }
  return uses;
}

/** Put pictures into the form that stays packed on the graphics card. */
export async function packTextures(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const { json, bin } = parseGlb(data);
  const { images = [], textures = [], bufferViews = [] } = json;
  if (images.length === 0) {
    return data;
  }
  const uses = usesOf(json);
  const parts: Uint8Array[] = [];
  let length = 0;
  const replaced = new Map<number, Uint8Array>();
  for (const [index, image] of images.entries()) {
    const texture = textures.findIndex(({ source }) => source === index);
    const { byteOffset = 0, byteLength } = bufferViews[image.bufferView!];
    const bytes = bin.slice(byteOffset, byteOffset + byteLength) as Uint8Array<ArrayBuffer>;
    replaced.set(image.bufferView!, await packedOnce(bytes, image.mimeType!, uses.get(texture) ?? { colour: true, normal: false }));
    image.mimeType = 'image/ktx2';
  }
  bufferViews.forEach((view, index) => {
    const { byteOffset = 0, byteLength } = view;
    const part = replaced.get(index) ?? bin.subarray(byteOffset, byteOffset + byteLength);
    view.byteOffset = length;
    view.byteLength = part.length;
    parts.push(part);
    length += padded(part.length);
  });
  textures.forEach((texture) => {
    texture.extensions = { ...texture.extensions, [BASIS]: { source: texture.source } };
    delete texture.source;
  });
  json.extensionsUsed = [...new Set([...(json.extensionsUsed ?? []), BASIS])];
  json.extensionsRequired = [...new Set([...(json.extensionsRequired ?? []), BASIS])];
  json.buffers = [{ byteLength: length }];
  const joined = new Uint8Array(length);
  let at = 0;
  for (const part of parts) {
    joined.set(part, at);
    at += padded(part.length);
  }
  return packGlb({ json, bin: joined });
}
