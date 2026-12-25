import { bakeRockPack, type PackSources } from './bakePack';
import type { PackOptions } from './packKey';

export interface PackRequest {
  readonly id: number;
  readonly recipe: unknown;
  readonly options: PackOptions;
  readonly sources?: PackSources;
}

export type PackReply = { readonly id: number; readonly pack: Uint8Array<ArrayBuffer> } | { readonly id: number; readonly error: string };

const host = self as unknown as {
  onmessage: ((event: MessageEvent<PackRequest>) => void) | null;
  postMessage(reply: PackReply, transfer: Transferable[]): void;
};

host.onmessage = ({ data: { id, recipe, options, sources } }) => {
  bakeRockPack(recipe, options, sources).then(
    (pack) => host.postMessage({ id, pack }, [pack.buffer]),
    (error: unknown) => host.postMessage({ id, error: error instanceof Error ? error.message : String(error) }, [])
  );
};
