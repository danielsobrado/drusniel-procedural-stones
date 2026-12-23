import type { FormationControls, FormationId } from '../config/formationConfig';
import { generateFormation, type Formation } from '../world/stones/formation/FormationMesh';

export interface FormationRequest {
  readonly id: FormationId;
  readonly seed: number;
  readonly controls: FormationControls;
}

interface Job {
  readonly key: string;
  readonly request: FormationRequest;
  readonly done: () => void;
  readonly failed: (error: Error) => void;
}

let latest: { readonly key: string; readonly formation: Formation } | undefined;
let worker: Worker | undefined;
let running: Job | undefined;
let waiting: Job | undefined;

function keyOf({ id, seed, controls }: FormationRequest): string {
  return JSON.stringify([id, seed, controls]);
}

/** The formation, when it is the one built last. */
export function readyFormation(request: FormationRequest): Formation | undefined {
  return latest?.key === keyOf(request) ? latest.formation : undefined;
}

/** The formation, built on the spot when it is not at hand. */
export function formationFor(request: FormationRequest): Formation {
  const formation =
    readyFormation(request) ?? generateFormation(request.id, request.seed, request.controls);
  latest = { key: keyOf(request), formation };
  return formation;
}

/**
 * Build a formation in the background. Only the newest request waits behind the
 * running one; a request that was overtaken settles without a result.
 */
export function loadFormation(request: FormationRequest): Promise<void> {
  const key = keyOf(request);
  if (running?.key === key || waiting?.key === key) {
    return new Promise(() => undefined);
  }
  return new Promise((done, failed) => {
    waiting?.done();
    waiting = { key, request, done, failed };
    next();
  });
}

function next(): void {
  if (running !== undefined || waiting === undefined) {
    return;
  }
  running = waiting;
  waiting = undefined;
  worker ??= createWorker();
  worker.postMessage(running.request);
}

function createWorker(): Worker {
  const created = new Worker(new URL('./FormationWorker.ts', import.meta.url), { type: 'module' });
  created.addEventListener('message', ({ data }: MessageEvent<Formation>) => {
    const job = running;
    running = undefined;
    if (job !== undefined) {
      latest = { key: job.key, formation: data };
      job.done();
    }
    next();
  });
  created.addEventListener('error', ({ message }) => {
    const job = running;
    running = undefined;
    worker?.terminate();
    worker = undefined;
    job?.failed(new Error(message || 'The formation could not be built.'));
    next();
  });
  return created;
}
