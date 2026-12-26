import { loadSimplifier } from './thinMesh';
import { runJob, type JobKind, type PreviewJob } from './previewJobs';

export interface WorkerRequest {
  readonly kind: JobKind;
  readonly job: PreviewJob;
}

export type WorkerReply =
  | { readonly result: ReturnType<typeof runJob> }
  | { readonly error: string };

self.addEventListener('message', async ({ data }: MessageEvent<WorkerRequest>) => {
  let reply: WorkerReply;
  try {
    reply = { result: runJob(data.kind, data.job, data.job.tolerance ? await loadSimplifier() : undefined) };
  } catch (error) {
    reply = { error: error instanceof Error ? error.message : String(error) };
  }
  self.postMessage(reply);
});
