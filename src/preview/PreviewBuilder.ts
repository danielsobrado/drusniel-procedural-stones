import type { WorkerReply, WorkerRequest } from './preview.worker';
import { loadSimplifier } from './thinMesh';
import { runJob, type JobKind, type JobResults, type PreviewJob } from './previewJobs';

/** Times of a build in milliseconds of `performance.now()`; it waits from `asked` to `began`. */
export interface BuildTiming {
  readonly asked: number;
  readonly began: number;
  readonly ended: number;
  readonly received: number;
}

interface Task extends WorkerRequest {
  readonly here: boolean;
  readonly asked: number;
  readonly done: (result: never, timing: BuildTiming) => void;
  readonly failed: (error: Error) => void;
  /** Nobody waits for it any more. */
  readonly dropped?: boolean;
}

/**
 * Builds scenes on a second thread. While one is being built only the newest
 * request waits, so dragging a control never piles up work.
 */
export class PreviewBuilder {
  private worker: Worker | null = null;
  private running: Task | null = null;
  private waiting: Task | null = null;

  public constructor() {
    try {
      this.worker = new Worker(new URL('./preview.worker.ts', import.meta.url), { type: 'module' });
      this.worker.addEventListener('message', ({ data }: MessageEvent<WorkerReply>) => this.finish(data));
      this.worker.addEventListener('error', () => this.abandonWorker());
      this.worker.addEventListener('messageerror', () => this.abandonWorker());
    } catch {
      this.worker = null;
    }
  }

  public get busy(): boolean {
    return this.running !== null;
  }

  /** `here` keeps the job on this thread, for what only this thread has loaded. */
  public request<Kind extends JobKind>(
    kind: Kind,
    job: PreviewJob,
    done: (result: JobResults[Kind], timing: BuildTiming) => void,
    failed: (error: Error) => void,
    { here = false }: { readonly here?: boolean } = {}
  ): void {
    this.waiting = { kind, job, done, failed, here, asked: performance.now() };
    this.advance();
  }

  /** Forget everything asked for; a scene still being built is dropped. */
  public cancel(): void {
    this.waiting = null;
    if (this.running !== null) {
      this.running = { ...this.running, done: () => undefined, failed: () => undefined, dropped: true };
    }
  }

  private advance(): void {
    if (this.running !== null || this.waiting === null) {
      return;
    }
    this.running = this.waiting;
    this.waiting = null;
    const { kind, job, here } = this.running;
    if (this.worker === null || here) {
      void this.runHere(kind, job);
    } else {
      try {
        this.worker.postMessage({ kind, job } satisfies WorkerRequest);
      } catch {
        // What cannot be sent can still be built here.
        this.running = { ...this.running, here: true };
        void this.runHere(kind, job);
      }
    }
  }

  private finish(reply: WorkerReply): void {
    const task = this.running;
    this.running = null;
    try {
      if (task !== null) {
        this.settle(task, reply);
      }
    } finally {
      // Whatever a listener does, the next request gets its turn.
      this.advance();
    }
  }

  private settle({ done, failed, asked }: Task, reply: WorkerReply): void {
    const received = performance.now();
    if ('error' in reply) {
      failed(new Error(reply.error));
      return;
    }
    try {
      const { began, ended } = reply.timing ?? { began: performance.timeOrigin + asked, ended: performance.timeOrigin + received };
      done(reply.result as never, { asked, began: began - performance.timeOrigin, ended: ended - performance.timeOrigin, received });
    } catch (error) {
      failed(error instanceof Error ? error : new Error(String(error)));
    }
  }

  /** Browsers and hosts that refuse workers still get a preview, on this thread. */
  private abandonWorker(): void {
    if (this.worker === null) {
      return;
    }
    this.worker.terminate();
    this.worker = null;
    if (this.running === null || this.running.here) {
      return;
    }
    if (this.running.dropped) {
      this.running = null;
      this.advance();
      return;
    }
    this.running = { ...this.running, here: true };
    void this.runHere(this.running.kind, this.running.job);
  }

  private async runHere(kind: JobKind, job: PreviewJob): Promise<void> {
    let reply: WorkerReply;
    const began = performance.timeOrigin + performance.now();
    try {
      reply = { result: runJob(kind, job, job.tolerance ? await loadSimplifier() : undefined), timing: { began, ended: performance.timeOrigin + performance.now() } };
    } catch (error) {
      reply = { error: error instanceof Error ? error.message : String(error) };
    }
    this.finish(reply);
  }
}
