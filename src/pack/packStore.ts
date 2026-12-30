import { PACK_CONFIG } from '../config/packConfig';
import { bakeRockPack } from './bakePack';
import { rockPackKey, type PackOptions } from './packKey';
import type { PackReply, PackRequest } from './packWorker';

/** Where baked packs are kept, by their keys. */
export interface PackStore {
  get(key: string): Promise<Uint8Array | undefined>;
  put(key: string, data: Uint8Array<ArrayBuffer>): Promise<void>;
}

/** Keeps packs in the browser from one visit to the next. */
export function browserPackStore(name: string = PACK_CONFIG.cache): PackStore {
  // The cache is looked up by address; nothing is asked of a server.
  const address = (key: string): string => `https://packs.invalid/${key}.glb`;
  return {
    get: async (key) => {
      const found = await (await caches.open(name)).match(address(key));
      return found && new Uint8Array(await found.arrayBuffer());
    },
    put: async (key, data) => (await caches.open(name)).put(address(key), new Response(data))
  };
}

export interface PackRequestOptions extends PackOptions {
  readonly store?: PackStore;
  /** A worker running `@drusniel/procedural-stone/pack-worker`; without one, the calling thread bakes. */
  readonly worker?: Worker;
  /** Stops the waiting. A bake that has begun runs to its end, and what it gives is still stored. */
  readonly signal?: AbortSignal;
}

let count = 0;

function bakeIn(worker: Worker, recipe: unknown, options: PackOptions): Promise<Uint8Array<ArrayBuffer>> {
  const id = (count += 1);
  return new Promise((resolve, reject) => {
    const settle = (finish: () => void): void => {
      worker.removeEventListener('message', answered);
      worker.removeEventListener('error', failed);
      worker.removeEventListener('messageerror', unreadable);
      finish();
    };
    const answered = ({ data }: MessageEvent<PackReply>): void => {
      if (data.id === id) {
        settle(() => ('pack' in data ? resolve(data.pack) : reject(new Error(data.error))));
      }
    };
    const failed = ({ message }: ErrorEvent): void => settle(() => reject(new Error(message || 'The pack worker failed.')));
    const unreadable = (): void => settle(() => reject(new Error('The answer of the pack worker could not be read.')));
    worker.addEventListener('message', answered);
    worker.addEventListener('error', failed);
    worker.addEventListener('messageerror', unreadable);
    try {
      worker.postMessage({ id, recipe, options } satisfies PackRequest);
    } catch (error) {
      settle(() => reject(error instanceof Error ? error : new Error(String(error))));
    }
  });
}

/** The promise's answer, or the signal's reason as soon as it is given. */
function unlessAborted<T>(promise: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (signal === undefined) {
    return promise;
  }
  return new Promise((resolve, reject) => {
    const stop = (): void => reject(signal.reason);
    signal.addEventListener('abort', stop, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
}

/** The pack of a recipe: from the store when it is there, or else baked and stored. */
export async function requestRockPack(recipe: unknown, { store, worker, signal, ...options }: PackRequestOptions = {}): Promise<Uint8Array> {
  signal?.throwIfAborted();
  const key = await rockPackKey(recipe, options);
  // A store that fails must not keep a rock from being drawn.
  const kept = await store?.get(key).catch(() => undefined);
  signal?.throwIfAborted();
  if (kept !== undefined) {
    return kept;
  }
  const baking = async (): Promise<Uint8Array> => {
    const pack = worker === undefined ? await bakeRockPack(recipe, options) : await bakeIn(worker, recipe, options);
    await store?.put(key, pack).catch(() => undefined);
    return pack;
  };
  return unlessAborted(baking(), signal);
}
