import { generateRockLevels, type RockScene } from './rockScene';
import { answerBreak, type BreakReply, type BreakRequest } from '../mining/breakJob';
import type { RockReply, RockRequest } from './rockMessages';

const host = self as unknown as {
  onmessage: ((event: MessageEvent<RockRequest | BreakRequest>) => void) | null;
  postMessage(reply: RockReply | BreakReply, transfer: Transferable[]): void;
};

/** Every distinct buffer of the scenes, so they move instead of being copied. */
function buffersOf(scenes: readonly RockScene[]): ArrayBuffer[] {
  const buffers = new Set<ArrayBuffer>();
  for (const { mesh, surface } of scenes.flatMap(({ parts }) => parts)) {
    for (const stream of [...Object.values(mesh), ...Object.values(surface)]) {
      if (ArrayBuffer.isView(stream)) {
        buffers.add(stream.buffer as ArrayBuffer);
      }
    }
  }
  return [...buffers];
}

/** One reply per request, in order. */
host.onmessage = ({ data }) => {
  const { id } = data;
  try {
    if ('solid' in data) {
      host.postMessage({ id, broken: answerBreak(data) }, []);
      return;
    }
    const { recipe, details, model, pieces } = data;
    const scenes = generateRockLevels(recipe, details, { model, pieces });
    host.postMessage({ id, scenes }, buffersOf(scenes));
  } catch (error) {
    host.postMessage({ id, error: error instanceof Error ? error.message : String(error) }, []);
  }
};
