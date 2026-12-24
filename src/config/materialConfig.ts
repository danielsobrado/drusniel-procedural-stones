import data from './materials.generated.json';

type Range = readonly [number, number];

/** What the pieces of a break line up with. */
export type BreakGrain = 'joints' | 'beds' | 'axis' | 'impact' | 'grid' | 'none';

export interface BreakStyle {
  readonly along: BreakGrain;
  /** 1 keeps fresh faces plane, 0 lets them wander freely. */
  readonly flatness: number;
  /** Proportions of a piece: along the grain, up, and across. */
  readonly stretch: readonly [number, number, number];
  /** Most that a surface strays from the grain, in degrees. */
  readonly lean: number;
  /** Shares of the relief in plane chips and in terraces. */
  readonly facets: number;
  readonly steps: number;
  /** How much finer the relief is up the beds than along them. */
  readonly layers: number;
  /** Hollow of a face like a shell, as a share of its size. */
  readonly bowl: number;
}

/** How ore runs through its host. Lengths in metres. */
export interface VeinHabit {
  readonly spacing: number;
  readonly sheets: number;
  readonly web: number;
  readonly nodules: number;
  readonly dip: number;
  readonly wander: number;
}

export const MINERAL_HABITS = ['grains', 'crystals', 'glass', 'cubes'] as const;
export const GROWTH_KINDS = ['crystals', 'cubes', 'blades', 'nuggets'] as const;

/** How a material looks on the skin and where it is broken open. */
export interface MaterialLook {
  readonly fresh: readonly [string, string, string];
  readonly mix: Range;
  readonly skin: string;
  readonly cover: number;
  readonly coat: number;
  readonly stain: number;
  readonly habit: (typeof MINERAL_HABITS)[number];
  readonly grain: number;
  readonly rough: number;
  readonly metal: number;
  readonly clear: number;
  readonly sparkle: number;
  readonly glow: number;
}

/** Pieces of ore that stand proud of the skin. */
export interface OutcropHabit {
  readonly kind: (typeof GROWTH_KINDS)[number];
  readonly size: number;
  readonly every: number;
}

/** A material that rock is made of; config/materials.yaml explains the fields. */
export interface RockMaterial {
  readonly label: string;
  readonly group: string;
  readonly density: number;
  readonly hardness: number;
  readonly tier: number;
  readonly breaks: string;
  readonly pieces: Range;
  readonly vary: number;
  readonly rough: number;
  readonly crumble: number;
  readonly yield: number;
  readonly host?: string;
  /** Present for materials that sit in a host. */
  readonly vein?: VeinHabit;
  readonly look: MaterialLook;
  readonly grows?: OutcropHabit;
}

export interface MiningTool {
  readonly label: string;
  readonly tier: number;
  /** Work of one blow. */
  readonly power: number;
  /** Blows per second. */
  readonly rate: number;
  readonly reach: number;
  readonly radius: number;
  /** Speed given to loose pieces, in metres per second. */
  readonly push: number;
}

interface MaterialConfig {
  readonly styles: Readonly<Record<string, BreakStyle>>;
  readonly groups: Readonly<Record<string, string>>;
  readonly materials: Readonly<Record<string, RockMaterial>>;
  readonly tools: Readonly<Record<string, MiningTool>>;
  readonly breaking: {
    readonly work: number;
    readonly smallest: number;
    readonly generations: number;
    readonly stages: readonly number[];
    readonly growth: number;
    readonly most: number;
    readonly resolution: number;
    readonly shatter: number;
  };
}

export const MATERIAL_CONFIG = data as unknown as MaterialConfig;

export function isMaterialKey(value: unknown): value is string {
  return typeof value === 'string' && Object.hasOwn(MATERIAL_CONFIG.materials, value);
}

export function isToolKey(value: unknown): value is string {
  return typeof value === 'string' && Object.hasOwn(MATERIAL_CONFIG.tools, value);
}
