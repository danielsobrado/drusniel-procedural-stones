import type { FormationControls, FormationId } from '../config/formationConfig';
import type { PathPlan } from '../settlement/PathSettings';
import { prepareFormation, type PreparedFormation } from '../world/stones/pieces/PieceFormation';
import { generateFormation, type Formation } from '../world/stones/formation/FormationMesh';

export interface FormationRequest {
  readonly id: FormationId;
  readonly seed: number;
  readonly controls: FormationControls;
  readonly paths?: PathPlan;
}

let latest: { readonly key: string; readonly formation: Formation } | undefined;

function keyOf({ id, seed, controls, paths }: FormationRequest): string {
  return JSON.stringify([id, seed, controls, paths]);
}

/** The formation for a request; surface edits ask again, so the last one is kept. */
export function formationFor(request: FormationRequest): Formation {
  const key = keyOf(request);
  if (latest?.key !== key) {
    latest = { key, formation: generateFormation(request.id, request.seed, request.controls, request.paths) };
  }
  return latest.formation;
}

let prepared: { readonly key: string; readonly formation: PreparedFormation } | undefined;

/** The planned formation for a request; kits change often and leave it as it is. */
export function preparedFor({ id, seed, controls, paths }: FormationRequest, loose: number, bridge: number): PreparedFormation {
  // The density of generated meshes does not concern rock laid from pieces.
  const key = JSON.stringify([keyOf({ id, seed, controls: { ...controls, detail: 1 }, paths }), loose, bridge]);
  if (prepared?.key !== key) {
    prepared = { key, formation: prepareFormation(id, seed, controls, loose, bridge, paths) };
  }
  return prepared.formation;
}
