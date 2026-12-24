import { isMaterialKey, isToolKey, MATERIAL_CONFIG } from '../config/materialConfig';
import type { FormationDamage } from '../mining/cliffs/MinedFormation';
import { MINING_CONFIG } from '../config/miningConfig';

/** Choices in the mining panel. They are a matter of the session, so projects leave them out. */
export interface MineSettings {
  readonly tool: string;
  readonly seed: number;
  /** Speed of time, 1 for real time. */
  readonly slow: number;
  readonly explode: number;
  readonly hulls: boolean;
  readonly sound: boolean;
  readonly volume: number;
  /** Trails and homes may be mined as well. */
  readonly free: boolean;
  /** What a cliff has been through already. */
  readonly damage: FormationDamage | null;
}

/** The material a plain rock most likely is, by the names of its shape and of the texture it wears. */
export function guessMaterial(...names: readonly string[]): string {
  const { guess, usual } = MINING_CONFIG;
  const found = names.flatMap((name) => guess.find(({ name: part }) => name.toLowerCase().includes(part)) ?? [])[0]?.material;
  return isMaterialKey(found) ? found : usual;
}

function within({ min, max, step, default: usual }: { readonly min: number; readonly max: number; readonly step: number; readonly default: number }, value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return usual;
  }
  const snapped = min + Math.round((value - min) / step) * step;
  return Number(Math.min(max, Math.max(min, snapped)).toFixed(6));
}

/** Valid settings from whatever was stored or asked for. */
export function normalizeMineSettings(raw: unknown): MineSettings {
  const source = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<Record<keyof MineSettings, unknown>>;
  const { controls, sound } = MINING_CONFIG;
  return {
    tool: isToolKey(source.tool) ? source.tool : Object.keys(MATERIAL_CONFIG.tools)[0],
    seed: within(controls.seed, source.seed),
    slow: within(controls.slow, source.slow),
    explode: within(controls.explode, source.explode),
    hulls: source.hulls === true,
    sound: source.sound !== false,
    volume: within(sound.volume, source.volume),
    free: source.free === true,
    damage: (source.damage as FormationDamage | null | undefined) ?? null
  };
}
