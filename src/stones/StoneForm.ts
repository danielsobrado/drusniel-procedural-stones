import {
  FRACTURED_ROCK_CONFIG,
  FRACTURED_ROCK_IDS,
  isFracturedRockId,
  type FracturedRockId
} from '../config/fracturedRockConfig';
import { STONE_ARCHETYPE_IDS, type StoneArchetypeId } from '../world/stones/StoneRecipe';

/** Any body the pipeline can build: a clipped archetype or a fractured rock. */
export type StoneFormId = StoneArchetypeId | FracturedRockId;

export const STONE_FORM_IDS: readonly StoneFormId[] = [
  ...STONE_ARCHETYPE_IDS,
  ...FRACTURED_ROCK_IDS
];

export function isStoneFormId(value: unknown): value is StoneFormId {
  return (STONE_FORM_IDS as readonly unknown[]).includes(value);
}

export function stoneFormLabel(id: StoneFormId): string {
  return isFracturedRockId(id)
    ? FRACTURED_ROCK_CONFIG.rocks[id].label
    : id.charAt(0).toUpperCase() + id.slice(1);
}
