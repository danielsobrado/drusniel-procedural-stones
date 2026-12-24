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
