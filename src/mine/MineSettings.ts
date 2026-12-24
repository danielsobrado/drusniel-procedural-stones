import { isMaterialKey, isToolKey, MATERIAL_CONFIG } from '../config/materialConfig';
import { MINING_CONFIG } from '../config/miningConfig';

/** Choices in the mining panel. They are a matter of the session, so projects leave them out. */
export interface MineSettings {
  readonly tool: string;
  readonly material: string;
  readonly seed: number;
  /** Speed of time, 1 for real time. */
  readonly slow: number;
  readonly explode: number;
  readonly hulls: boolean;
  readonly sound: boolean;
  readonly volume: number;
}

/** The material a rock most likely is, by the texture it wears. */
export function guessMaterial(textureKey: string): string {
  const name = textureKey.toLowerCase();
  const { material } = MINING_CONFIG.guess.find(({ texture }) => name.includes(texture)) ?? MINING_CONFIG.guess[MINING_CONFIG.guess.length - 1];
  return isMaterialKey(material) ? material : Object.keys(MATERIAL_CONFIG.materials)[0];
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
    material: isMaterialKey(source.material) ? source.material : Object.keys(MATERIAL_CONFIG.materials)[0],
    seed: within(controls.seed, source.seed),
    slow: within(controls.slow, source.slow),
    explode: within(controls.explode, source.explode),
    hulls: source.hulls === true,
    sound: source.sound !== false,
    volume: within(sound.volume, source.volume)
  };
}
