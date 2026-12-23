import type { FormationControls, FormationId } from '../config/formationConfig';
import { generateFormation, type Formation } from '../world/stones/formation/FormationMesh';

export interface FormationRequest {
  readonly id: FormationId;
  readonly seed: number;
  readonly controls: FormationControls;
}

let latest: { readonly key: string; readonly formation: Formation } | undefined;

function keyOf({ id, seed, controls }: FormationRequest): string {
  return JSON.stringify([id, seed, controls]);
}

/** The formation for a request; surface edits ask again, so the last one is kept. */
export function formationFor(request: FormationRequest): Formation {
  const key = keyOf(request);
  if (latest?.key !== key) {
    latest = { key, formation: generateFormation(request.id, request.seed, request.controls) };
  }
  return latest.formation;
}
