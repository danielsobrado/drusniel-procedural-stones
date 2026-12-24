import type { FormationControls, FormationId } from '../config/formationConfig';
import { prepareFormation, type PreparedFormation } from '../world/stones/pieces/PieceFormation';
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

let prepared: { readonly key: string; readonly formation: PreparedFormation } | undefined;

/** The planned formation for a request; kits change often and leave it as it is. */
export function preparedFor({ id, seed, controls }: FormationRequest, loose: number, bridge: number): PreparedFormation {
  // The density of generated meshes does not concern rock laid from pieces.
  const key = JSON.stringify([keyOf({ id, seed, controls: { ...controls, detail: 1 } }), loose, bridge]);
  if (prepared?.key !== key) {
    prepared = { key, formation: prepareFormation(id, seed, controls, loose, bridge) };
  }
  return prepared.formation;
}
