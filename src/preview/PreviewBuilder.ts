import type { WorkerReply, WorkerRequest } from './preview.worker';
import { loadSimplifier } from './thinMesh';
import { runJob, type JobKind, type JobResults, type PreviewJob } from './previewJobs';

interface Task extends WorkerRequest {
  readonly here: boolean;
  readonly done: (result: never) => void;
  readonly failed: (error: Error) => void;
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
    done: (result: JobResults[Kind]) => void,
    failed: (error: Error) => void,
    { here = false }: { readonly here?: boolean } = {}
  ): void {
    this.waiting = { kind, job, done, failed, here };
    this.advance();
  }

  /** Forget everything asked for; a scene still being built is dropped. */
  public cancel(): void {
    this.waiting = null;
    if (this.running !== null) {
      this.running = { ...this.running, done: () => undefined, failed: () => undefined };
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
      this.worker.postMessage({ kind, job } satisfies WorkerRequest);
    }
  }

  private finish(reply: WorkerReply): void {
    const task = this.running;
    this.running = null;
    if (task !== null) {
      if ('error' in reply) {
        task.failed(new Error(reply.error));
      } else {
        task.done(reply.result as never);
      }
    }
    this.advance();
  }

  /** Browsers and hosts that refuse workers still get a preview, on this thread. */
  private abandonWorker(): void {
    this.worker?.terminate();
    this.worker = null;
    if (this.running !== null) {
      void this.runHere(this.running.kind, this.running.job);
    }
  }

  private async runHere(kind: JobKind, job: PreviewJob): Promise<void> {
    let reply: WorkerReply;
    try {
      reply = { result: runJob(kind, job, job.tolerance ? await loadSimplifier() : undefined) };
    } catch (error) {
      reply = { error: error instanceof Error ? error.message : String(error) };
    }
    this.finish(reply);
  }
}
