import { registerMaterial, type OwnMaterial } from '../config/materialConfig';
import { breakSolid } from './breakSolid';
import { crackField, type CrackField } from './crackField';
import type { RockDamage, RockShard, Solid } from './MiningTypes';

/** A break worked out ahead of the blow that lets the pieces go. */
export interface BreakPreview {
  /** The pieces; they stay the same for every blow after the first mark. */
  readonly shards: RockShard[];
  /** Cracks for the marks given. */
  readonly cracks?: CrackField;
}

export interface BreakRequest {
  readonly id: number;
  readonly solid: Solid;
  readonly damage: RockDamage;
  /** The solid's material where it is the host's own, which a worker has not heard of. */
  readonly own?: OwnMaterial;
}

export type BreakReply = { readonly id: number; readonly broken: BreakPreview } | { readonly id: number; readonly error: string };

/** Solids asked about lately: messages carry copies, and a break is kept with the mesh it belongs to. */
const MOST_KNOWN = 8;
const known = new Map<string, Solid>();

function sameSolid(solid: Solid): Solid {
  const { material, seed, generation, id, origin, mesh } = solid;
  const { fingerprint, vertexCount } = mesh.metrics;
  const key = JSON.stringify([material, seed, generation, id, origin, fingerprint, vertexCount]);
  const found = known.get(key) ?? solid;
  known.delete(key);
  known.set(key, found);
  if (known.size > MOST_KNOWN) {
    known.delete(known.keys().next().value!);
  }
  return found;
}

/** Pieces and cracks of a solid for the damage it has. */
export function previewBreak(solid: Solid, damage: RockDamage): BreakPreview {
  return { shards: breakSolid(solid, { damage }), cracks: crackField(solid, damage) };
}

/** The same in a worker, where every request brings a copy of its solid. */
export function answerBreak({ solid, damage, own }: BreakRequest): BreakPreview {
  if (own !== undefined) {
    registerMaterial(own);
  }
  return previewBreak(sameSolid(solid), damage);
}
