import { isMaterialKey } from '../../config/materialConfig';
import { CLIFF_CONFIG } from '../../config/cliffConfig';
import type { Point } from '../MiningTypes';
import type { Cut, FormationDamage } from './MinedFormation';

/** Cuts kept in a damage; far more than a session of mining makes. */
const MOST_CUTS = 4000;

const isPoint = (value: unknown): value is Point => Array.isArray(value) && value.length === 3 && value.every((entry) => typeof entry === 'number' && Number.isFinite(entry));

function cutFrom(raw: unknown): Cut | undefined {
  const { kind, point, facing, direction, size, seeds, neck, open } = (raw ?? {}) as Record<string, unknown>;
  if (kind === 'bite' && isPoint(point) && isPoint(facing) && isPoint(direction) && typeof size === 'number' && size > 0) {
    return { kind, point, facing, direction, size: Math.min(CLIFF_CONFIG.chunk.size[1], size), ...(open === true && { open }) };
  }
  if (kind === 'snap' && isPoint(point) && isPoint(direction)) {
    return { kind, point, direction };
  }
  if (kind === 'fall' && Array.isArray(seeds) && seeds.length > 0 && seeds.every(isPoint)) {
    const { axis, at, point: place } = (neck ?? {}) as Record<string, unknown>;
    const held = (axis === 0 || axis === 1 || axis === 2) && typeof at === 'number' && isPoint(place);
    return { kind, seeds, ...(held && { neck: { axis, at, point: place } }), ...(open === true && { open }) };
  }
  return undefined;
}

/** A valid damage from whatever was stored, or null. A cut that makes no sense ends the list, as later ones build on it. */
export function normalizeFormationDamage(raw: unknown): FormationDamage | null {
  const { material, cuts, strain } = (raw ?? {}) as Record<string, unknown>;
  if (!isMaterialKey(material) || !Array.isArray(cuts)) {
    return null;
  }
  const valid: Cut[] = [];
  for (const entry of cuts.slice(0, MOST_CUTS)) {
    const cut = cutFrom(entry);
    if (cut === undefined) {
      break;
    }
    valid.push(cut);
  }
  const blows = (Array.isArray(strain) ? strain : []).filter((entry): entry is FormationDamage['strain'][number] => isPoint(entry?.point) && typeof entry?.work === 'number' && entry.work > 0);
  return valid.length + blows.length === 0 ? null : { material, cuts: valid, strain: blows.map(({ point, work }) => ({ point, work })) };
}
