import {
  FRACTURED_ROCK_CONFIG,
  FRACTURED_ROCK_IDS,
  isFracturedRockId,
  type FracturedRockId
} from '../config/fracturedRockConfig';
import {
  FACETED_ROCK_CONFIG,
  FACETED_ROCK_IDS,
  isFacetedRockId,
  type FacetedRockId
} from '../config/facetedRockConfig';
import { FORMATION_CONFIG, FORMATION_IDS, isFormationId, type FormationId } from '../config/formationConfig';
import { STONE_ARCHETYPE_IDS, type StoneArchetypeId } from '../world/stones/StoneRecipe';

/** Any body the pipeline can build: a clipped archetype, a fractured or faceted rock, or a formation. */
export type StoneFormId = StoneArchetypeId | FracturedRockId | FacetedRockId | FormationId;

export const STONE_FORM_IDS: readonly StoneFormId[] = [
  ...STONE_ARCHETYPE_IDS,
  ...FRACTURED_ROCK_IDS,
  ...FACETED_ROCK_IDS,
  ...FORMATION_IDS
];

export function isStoneFormId(value: unknown): value is StoneFormId {
  return (STONE_FORM_IDS as readonly unknown[]).includes(value);
}

export function stoneFormLabel(id: StoneFormId): string {
  if (isFacetedRockId(id)) {
    return FACETED_ROCK_CONFIG.rocks[id].label;
  }
  if (isFormationId(id)) {
    return FORMATION_CONFIG.kinds[id].label;
  }
  return isFracturedRockId(id)
    ? FRACTURED_ROCK_CONFIG.rocks[id].label
    : id.charAt(0).toUpperCase() + id.slice(1);
}
