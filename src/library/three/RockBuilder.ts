import type { IndexedPositions } from '../../world/stones/MeshSignals';
import type { PieceSet } from '../../world/stones/pieces/PieceGeometry';
import { normalizeRockRecipe } from '../RockRecipe';
import type { RockReply, RockRequest } from '../rockMessages';
import { generateRockLevels, type RockScene } from '../rockScene';

interface Job {
  readonly request: RockRequest;
  readonly resolve: (scenes: RockScene[]) => void;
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
    this.worker.onmessage = ({ data }: MessageEvent<RockReply>) => this.settle(data);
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
    if (this.disposed) {
      return Promise.reject(new Error('The rock builder has been disposed.'));
    }
    return new Promise((resolve, reject) => {
      this.count += 1;
      const request = { id: this.count, recipe: normalizeRockRecipe(recipe), details, model, pieces };
      const job = { request, resolve, reject };
      if (this.worker === undefined) {
        this.buildHere(job);
        return;
      }
      this.jobs.set(request.id, job);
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

  private settle(reply: RockReply): void {
    const job = this.jobs.get(reply.id);
    this.jobs.delete(reply.id);
    if ('error' in reply) {
      job?.reject(new Error(reply.error));
    } else {
      job?.resolve(reply.scenes);
    }
  }

  private fallBack(): void {
    this.worker?.terminate();
    this.worker = undefined;
    const waiting = [...this.jobs.values()];
    this.jobs.clear();
    waiting.forEach((job) => this.buildHere(job));
  }

  private buildHere({ request, resolve, reject }: Job): void {
    try {
      resolve(generateRockLevels(request.recipe, request.details, { model: request.model, pieces: request.pieces }));
    } catch (error) {
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  }
}
