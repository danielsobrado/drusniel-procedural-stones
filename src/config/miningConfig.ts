import type { QualityLevel } from './dressingConfig';
import { MATERIAL_CONFIG, type RockMaterial } from './materialConfig';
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

interface ToolEffects {
  readonly work: number;
  readonly chips: number;
  readonly dust: number;
  readonly sparks: number;
  readonly mark: number;
  readonly kick: number;
  readonly stop: number;
}

/** Lands single blows. */
export interface SwungTool extends ToolEffects {
  readonly kind: 'swing';
  readonly torque: number;
  readonly drawn: number;
}

/** Works for as long as it is held to the rock. */
export interface SteadyTool extends ToolEffects {
  readonly kind: 'steady';
  readonly windup: number;
}

export type ToolFeel = SwungTool | SteadyTool;

export interface MiningBudget {
  readonly pieces: number;
  readonly chips: number;
  readonly stones: number;
  readonly puffs: number;
  readonly sparks: number;
}

type Numbers<Key extends string> = Readonly<Record<Key, number>>;
type Bar = Numbers<'min' | 'max' | 'step' | 'default'>;

/** config/mining.yaml, which explains it. Written out because declarations of the library cannot name generated files. */
interface MiningConfig {
  readonly closeness: number;
  readonly largest: Numbers<'size' | 'triangles'>;
  readonly obstacles: Readonly<Record<'scanned' | 'packed' | 'large', string>>;
  readonly usual: string;
  readonly guess: readonly { readonly name: string; readonly material: string }[];
  readonly looks: Readonly<Record<string, MiningLook>>;
  readonly kin: number;
  readonly tools: Readonly<Record<string, ToolFeel>>;
  readonly swing: Numbers<'stay' | 'handle' | 'rest' | 'draw' | 'return' | 'chipSpeed'>;
  readonly hold: number;
  readonly cracks: Numbers<'width' | 'lead' | 'hairlines' | 'grit' | 'depth' | 'left'>;
  readonly spalls: Numbers<'from' | 'most' | 'share' | 'near'>;
  readonly break: Numbers<'kick' | 'stop' | 'chips' | 'dust' | 'puff' | 'hang' | 'skirt'> & { readonly stones: Numbers<'count' | 'least' | 'largest' | 'speed' | 'budget'> };
  readonly cliff: Numbers<'kin' | 'shade'> & { readonly crack: Numbers<'time' | 'free'>; readonly falls: Numbers<'wait' | 'next' | 'dust' | 'hang' | 'largest'> };
  readonly knocks: Numbers<'loudest' | 'chips' | 'dust' | 'heard'>;
  readonly ground: Numbers<'reach' | 'least' | 'cells'>;
  readonly trunks: Numbers<'height' | 'radius'>;
  readonly pickup: Numbers<'pulse' | 'pull' | 'drag' | 'spread'> & { readonly glow: Rgb };
  readonly budget: Readonly<Record<Exclude<QualityLevel, 'auto'>, MiningBudget>>;
  readonly sound: Numbers<'room' | 'voices'> & { readonly volume: Bar };
  readonly controls: Readonly<Record<'slow' | 'explode' | 'seed', Bar & { readonly label: string }>>;
}

export const MINING_CONFIG = data as unknown as MiningConfig;

const known = new Map<string, MiningLook>();

const linear = (value: number): number => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);

function rgbOf(hex: string): Rgb {
  const value = Number.parseInt(hex.slice(1), 16);
  return [linear(((value >> 16) & 255) / 255), linear(((value >> 8) & 255) / 255), linear((value & 255) / 255)];
}

/** Look and sound of a material; what is not written down follows from how hard and brittle it is. */
export function miningLook(key: string): MiningLook {
  let look = MINING_CONFIG.looks[key] ?? known.get(key);
  if (look === undefined) {
    const material: RockMaterial & { readonly look?: { readonly fresh?: readonly string[]; readonly habit?: string } } = MATERIAL_CONFIG.materials[key];
    const { hardness, crumble } = material;
    const hex = material.look?.fresh?.[0];
    // Glass and ice ring high however easily they break.
    const glass = material.look?.habit === 'glass';
    const fresh: Rgb = hex === undefined ? [0.45, 0.42, 0.38] : rgbOf(hex);
    look = {
      fresh,
      dust: Math.min(1.4, 0.45 + crumble * 5),
      dustColor: fresh.map((value) => value * 0.6 + 0.25) as unknown as Rgb,
      spark: Math.min(1, Math.max(0, hardness - 0.4) * 1.3),
      tone: 380 + 720 * hardness + (glass ? 700 : 0),
      ring: 0.02 + 0.09 * hardness + (glass ? 0.05 : 0),
      grit: Math.min(1, 0.35 + crumble * 4)
    };
    known.set(key, look);
  }
  return look;
}
