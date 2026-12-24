import type { IndexedPositions } from '../../world/stones/MeshSignals';
import type { PieceSet } from '../../world/stones/pieces/PieceGeometry';
import { registeredMaterial } from '../../config/materialConfig';
import { normalizeRockRecipe } from '../RockRecipe';
import { previewBreak, type BreakPreview, type BreakReply, type BreakRequest } from '../../mining/breakJob';
import type { RockDamage, Solid } from '../../mining/MiningTypes';
import type { RockReply, RockRequest } from '../rockMessages';
import { generateRockLevels, type RockScene } from '../rockScene';

interface Job {
  readonly request: RockRequest | BreakRequest;
  /** Take what the worker made, or make it here when there is no reply. */
  readonly finish: (reply?: RockReply | BreakReply) => void;
  readonly reject: (error: Error) => void;
}

/**
 * Builds geometry in a worker the host starts, or on the calling thread when
 * there is none or it fails to load.
 */
export class RockBuilder {
  private readonly jobs = new Map<number, Job>();
  private worker: Worker | undefined;
  private disposed = false;
  private count = 0;

  public constructor(startWorker?: () => Worker) {
    if (startWorker === undefined || typeof Worker === 'undefined') {
      return;
    }
    try {
      this.worker = startWorker();
    } catch {
      return;
    }
    this.worker.onmessage = ({ data }: MessageEvent<RockReply | BreakReply>) => this.settle(data);
    this.worker.onerror = () => this.fallBack();
    this.worker.onmessageerror = () => this.fallBack();
  }

  /** Whether geometry is built away from the calling thread. */
  public get threaded(): boolean {
    return this.worker !== undefined;
  }

  /** Scenes at the given mesh densities, nearest first. */
  public build(
    recipe: unknown,
    details: readonly number[],
    model?: IndexedPositions,
    pieces?: PieceSet
  ): Promise<RockScene[]> {
    const request = { id: this.nextId(), recipe: normalizeRockRecipe(recipe), details, model, pieces };
    return this.run(request, (reply) =>
      reply && 'scenes' in reply ? reply.scenes : generateRockLevels(request.recipe, details, { model, pieces })
    );
  }

  /** Pieces and cracks of a solid, best asked for at the first blow. */
  public break(solid: Solid, damage: RockDamage): Promise<BreakPreview> {
    return this.run({ id: this.nextId(), solid, damage, own: registeredMaterial(solid.material) }, (reply) =>
      reply && 'broken' in reply ? reply.broken : previewBreak(solid, damage)
    );
  }

  private nextId(): number {
    this.count += 1;
    return this.count;
  }

  private run<Result>(request: Job['request'], result: (reply?: RockReply | BreakReply) => Result): Promise<Result> {
    if (this.disposed) {
      return Promise.reject(new Error('The rock builder has been disposed.'));
    }
    return new Promise((resolve, reject) => {
      const finish: Job['finish'] = (reply) => {
        try {
          resolve(result(reply));
        } catch (error) {
          reject(error instanceof Error ? error : new Error(String(error)));
        }
      };
      if (this.worker === undefined) {
        finish();
        return;
      }
      this.jobs.set(request.id, { request, finish, reject });
      this.worker.postMessage(request);
    });
  }

  /** Stop the worker; builds under way are rejected. */
  public dispose(): void {
    this.disposed = true;
    this.worker?.terminate();
    this.worker = undefined;
    for (const { reject } of this.jobs.values()) {
      reject(new Error('The rock builder has been disposed.'));
    }
    this.jobs.clear();
  }

  private settle(reply: RockReply | BreakReply): void {
    const job = this.jobs.get(reply.id);
    this.jobs.delete(reply.id);
    if ('error' in reply) {
      job?.reject(new Error(reply.error));
    } else {
      job?.finish(reply);
    }
  }

  private fallBack(): void {
    this.worker?.terminate();
    this.worker = undefined;
    const waiting = [...this.jobs.values()];
    this.jobs.clear();
    waiting.forEach(({ finish }) => finish());
  }
}
