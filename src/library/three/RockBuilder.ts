import type { IndexedPositions } from '../../world/stones/MeshSignals';
import type { PieceSet } from '../../world/stones/pieces/PieceGeometry';
import { registeredMaterial } from '../../config/materialConfig';
import { normalizeRockRecipe } from '../RockRecipe';
import { previewBreak, type BreakPreview, type BreakReply, type BreakRequest } from '../../mining/breakJob';
import type { RockDamage, Solid, Strike } from '../../mining/MiningTypes';
import { CliffDesk, type CliffAnswer, type CliffReply, type CliffRequest, type CliffSpec } from '../../mining/cliffs/cliffJob';
import type { FormationBiteResult, FormationChange } from '../../mining/cliffs/MinedFormation';
import type { RockReply, RockRequest } from '../rockMessages';
import { generateRockLevels, type RockScene } from '../rockScene';

type Request = RockRequest | BreakRequest | CliffRequest;
type DistributiveOmit<T, Key extends PropertyKey> = T extends unknown ? Omit<T, Key> : never;
type Reply = RockReply | BreakReply | CliffReply;

/** A formation that is open for mining. Blows are answered in order. */
export interface CliffMine {
  /** What the damage it was opened with has changed. */
  readonly change?: FormationChange;
  /** Land a blow; `free` lets it go through trails and homes. */
  bite(strike: Strike, free?: boolean): Promise<FormationBiteResult>;
  close(): void;
}

interface Job {
  readonly request: Request;
  /** Take what the worker made, or make it here when there is no reply. */
  readonly finish: (reply?: Reply) => void;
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
  private readonly desk = new CliffDesk();

  public constructor(startWorker?: () => Worker) {
    if (startWorker === undefined || typeof Worker === 'undefined') {
      return;
    }
    try {
      this.worker = startWorker();
    } catch {
      return;
    }
    this.worker.onmessage = ({ data }: MessageEvent<Reply>) => this.settle(data);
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

  /** Open a formation for mining, with the damage it has so far. It is weighed right away, which takes about a second. */
  public async mine(spec: CliffSpec): Promise<CliffMine> {
    const cliff = this.nextId();
    let open = true;
    const ask = (request: DistributiveOmit<CliffRequest, 'id' | 'cliff'>): Promise<CliffAnswer> => {
      const full = { ...request, id: this.nextId(), cliff } as CliffRequest;
      return this.run(full, (reply) => (reply && 'cliff' in reply ? reply.cliff : this.desk.answer(full)));
    };
    const { change } = await ask({ open: { ...spec, own: spec.own ?? registeredMaterial(spec.material) } });
    return {
      change,
      bite: async (strike, free = false) => (await ask({ strike, free })).result!,
      close: () => {
        if (open && !this.disposed) {
          open = false;
          void ask({ close: true });
        }
      }
    };
  }

  private nextId(): number {
    this.count += 1;
    return this.count;
  }

  private run<Result>(request: Job['request'], result: (reply?: Reply) => Result): Promise<Result> {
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
      try {
        this.worker.postMessage(request);
      } catch (error) {
        this.jobs.delete(request.id);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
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

  private settle(reply: Reply): void {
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
