import { SPLAT_CONFIG } from '../config/splatConfig';
import { createCloud, isGlb, isPly, readPly, readSplatGlb, readSpz, turnedOver, type SplatCloud } from '../splats';
import type { SplatFileChoice } from './SplatSettings';

const DATABASE = 'procedural-stone-lab.splats';
const STORE = 'files';
/** Files that hold y up; all others are taken for y down, as trained scans are. */
const UPRIGHT = /\.(spz|glb)$/i;

const settled = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('The files on this device cannot be read.'));
  });

async function open(): Promise<IDBDatabase | undefined> {
  try {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    return await settled(request);
  } catch {
    // Without a database a file lasts until the page is closed.
    return undefined;
  }
}

/** Formats that only the renderer can take apart. */
async function readWithRenderer(bytes: Uint8Array<ArrayBuffer>, fileName: string): Promise<SplatCloud> {
  const { ExtSplats } = await import('@sparkjsdev/spark');
  // Other tools call the zipped bundle by a name of its own.
  const splats = await new ExtSplats({ fileBytes: bytes.slice(), fileName: fileName.replace(/\.sog$/i, '.zip') }).initialized;
  const cloud = createCloud(splats.getNumSplats());
  splats.forEachSplat((index, center, scales, turn, opacity, color) => {
    center.toArray(cloud.position, index * 3);
    scales.toArray(cloud.scale, index * 3);
    turn.toArray(cloud.rotation, index * 4);
    cloud.opacity[index] = Math.min(1, opacity);
    color.toArray(cloud.color, index * 3);
  });
  splats.dispose();
  return UPRIGHT.test(fileName) ? cloud : turnedOver(cloud);
}

/** Read any splat file, y up. */
export async function readSplatFile(bytes: Uint8Array<ArrayBuffer>, fileName: string): Promise<SplatCloud> {
  if (isGlb(bytes)) {
    return readSplatGlb(bytes);
  }
  let cloud: SplatCloud;
  try {
    cloud = isPly(bytes) ? readPly(bytes) : await readSpz(bytes);
  } catch {
    cloud = await readWithRenderer(bytes, fileName).catch((error: unknown) => {
      console.error(error);
      throw new Error(`${fileName} is not a splat file that can be read.`);
    });
  }
  if (cloud.count === 0) {
    throw new Error(`${fileName} holds no splats.`);
  }
  return cloud;
}

/** Files of splats that people open. They stay on this device and are never sent anywhere. */
export class SplatFiles {
  private readonly database = open();
  /** The last one is kept in memory, for it is the one on stage. */
  private last: { readonly name: string; readonly cloud: SplatCloud } | null = null;

  public async add(file: File): Promise<{ readonly choice: SplatFileChoice; readonly kept: boolean }> {
    if (file.size > SPLAT_CONFIG.files.most) {
      throw new Error(`This file is larger than ${Math.round(SPLAT_CONFIG.files.most / 1e6)} MB. Make it smaller first, for example as SPZ.`);
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const cloud = await readSplatFile(bytes, file.name);
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    const name = `splats-${[...digest.subarray(0, 10)].map((byte) => byte.toString(16).padStart(2, '0')).join('')}`;
    this.last = { name, cloud };
    const store = (await this.database)?.transaction(STORE, 'readwrite').objectStore(STORE);
    let kept = store !== undefined;
    if (store !== undefined) {
      // One file at a time, since they are large.
      await settled(store.clear());
      await settled(store.put({ label: file.name, bytes }, name)).catch(() => {
        kept = false;
      });
    }
    return { choice: { name, label: file.name }, kept };
  }

  /** The splats of a file, or null when it is not on this device. */
  public async load({ name, label }: SplatFileChoice): Promise<SplatCloud | null> {
    if (this.last?.name === name) {
      return this.last.cloud;
    }
    const store = (await this.database)?.transaction(STORE).objectStore(STORE);
    const kept = store && (await settled(store.get(name) as IDBRequest<{ readonly label: string; readonly bytes: Uint8Array<ArrayBuffer> } | undefined>));
    if (kept === undefined) {
      return null;
    }
    const cloud = await readSplatFile(kept.bytes, kept.label || label);
    this.last = { name, cloud };
    return cloud;
  }
}
