import data from './dressing.generated.json';

export const QUALITY_LEVELS = ['auto', 'low', 'medium', 'high'] as const;
export type QualityLevel = (typeof QUALITY_LEVELS)[number];

export interface QualityTier {
  readonly label: string;
  /** Mesh density of generated stones, relative to full detail. */
  readonly mesh: number;
  readonly fronds: number;
  readonly cover: number;
  readonly rays: number;
  readonly rich: boolean;
  readonly shadowMap: number;
  readonly pixelRatio: number;
}

export type SprigShape = 'blades' | 'frond' | 'fern' | 'leaf' | 'twig' | 'pebble' | 'bush' | 'trunk';

export interface CoverLayer {
  readonly shape: SprigShape;
  readonly amount: number;
  readonly size: readonly [number, number];
  readonly spread: number;
  /** Clear radius round the stage, in metres. */
  readonly inner?: number;
  readonly crowd: number;
  readonly tint: number;
  readonly colors: readonly string[];
}

interface DressingConfig {
  readonly quality: Readonly<Record<Exclude<QualityLevel, 'auto'>, QualityTier>>;
  readonly occlusion: {
    readonly reach: number;
    readonly reachLimits: readonly [number, number];
    readonly groundBounce: number;
    readonly raysPerVertex: readonly [number, number];
  };
  readonly moss: {
    readonly colors: Readonly<Record<'deep' | 'mid' | 'fresh' | 'dry', string>>;
    readonly frondLength: number;
    readonly spacing: number;
    readonly maxGrowth: number;
    readonly frondThreshold: number;
  };
  readonly lichen: Readonly<Record<'pale' | 'grey' | 'ochre' | 'dark', string>>;
  readonly cover: Readonly<Record<string, readonly CoverLayer[]>>;
  readonly coverEdge: number;
  readonly coverDensity: number;
  readonly coverReach: number;
  readonly hills: { readonly start: number; readonly period: number; readonly height: number };
}

export const DRESSING_CONFIG = data as unknown as DressingConfig;
