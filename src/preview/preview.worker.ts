import { loadSimplifier } from './thinMesh';
import { runJob, type JobKind, type PreviewJob } from './previewJobs';

export interface WorkerRequest {
  readonly kind: JobKind;
  readonly job: PreviewJob;
}

/** When a job was begun and ended, on the clock that threads share: `performance.timeOrigin + performance.now()`. */
export interface WorkerTiming {
  readonly began: number;
  readonly ended: number;
}

export type WorkerReply = { readonly timing?: WorkerTiming } & (
  | { readonly result: ReturnType<typeof runJob> }
  | { readonly error: string }
);

const clock = (): number => performance.timeOrigin + performance.now();

self.addEventListener('message', async ({ data }: MessageEvent<WorkerRequest>) => {
  const began = clock();
  let reply: WorkerReply;
  try {
    reply = { result: runJob(data.kind, data.job, data.job.tolerance ? await loadSimplifier() : undefined) };
  } catch (error) {
    reply = { error: error instanceof Error ? error.message : String(error) };
  }
  self.postMessage({ ...reply, timing: { began, ended: clock() } } satisfies WorkerReply);
});
