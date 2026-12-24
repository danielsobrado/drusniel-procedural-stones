import type { QualityLevel } from './dressingConfig';
import data from './mining.generated.json';

type Rgb = readonly [number, number, number];

/** What the eye and the ear get from a material; config/mining.yaml explains the fields. */
export interface MiningLook {
  readonly fresh: Rgb;
  readonly dust: number;
  readonly dustColor: Rgb;
  readonly spark: number;
  readonly tone: number;
  readonly ring: number;
  readonly grit: number;
}

export interface ToolFeel {
  /** Single blows, or steady work for as long as it is held. */
  readonly kind: 'swing' | 'steady';
  readonly windup: number;
  readonly recoil: number;
  readonly kick: number;
  readonly stop: number;
  readonly chips: number;
  readonly dust: number;
  readonly sparks: number;
  readonly mark: number;
}

export interface MiningBudget {
  readonly pieces: number;
  readonly chips: number;
  readonly puffs: number;
  readonly sparks: number;
}

type MiningConfig = Omit<typeof data, 'looks' | 'tools' | 'budget' | 'pickup'> & {
  readonly looks: Readonly<Record<string, MiningLook>>;
  readonly tools: Readonly<Record<string, ToolFeel>>;
  readonly budget: Readonly<Record<Exclude<QualityLevel, 'auto'>, MiningBudget>>;
  readonly pickup: Omit<typeof data.pickup, 'glow'> & { readonly glow: Rgb };
};

export const MINING_CONFIG = data as unknown as MiningConfig;

/** Materials without a look of their own borrow the first. */
export function miningLook(material: string): MiningLook {
  return MINING_CONFIG.looks[material] ?? Object.values(MINING_CONFIG.looks)[0];
}
