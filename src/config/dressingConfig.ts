import data from './dressing.generated.json';

export const QUALITY_LEVELS = ['auto', 'low', 'medium', 'high'] as const;
export type QualityLevel = (typeof QUALITY_LEVELS)[number];

/** Mesh density that follows the quality. */
export const USUAL_MESH = 'auto';

export interface QualityTier {
  readonly label: string;
  readonly rockDetail: number;
  readonly fronds: number;
  readonly cover: number;
  readonly rays: number;
  readonly rich: boolean;
  readonly shadowMap: number;
  readonly pixelRatio: number;
}

export type SprigShape = 'blades' | 'frond' | 'tuft' | 'fern' | 'leaf' | 'twig' | 'pebble' | 'spray' | 'straw' | 'scrub' | 'thicket' | 'snag' | 'cactus' | 'slab' | 'block' | 'sward' | 'plume' | 'fir' | 'farFir' | 'nearFir';

/** Plant choice that follows the ground's surface. */
export const GROUND_GROWTH = 'ground';

export interface CoverLayer {
  readonly shape: SprigShape;
  readonly amount: number;
  readonly size: readonly [number, number];
  readonly spread: number;
  readonly crowd: number;
  readonly tint: number;
  readonly colors: readonly string[];
  /** Metres across the groups it grows in, with open ground between; evenly spread when absent. */
  readonly groups?: number;
  readonly castShadow?: boolean;
  /** Metres from the rocks within which it lies, the largest nearest; anywhere when absent. */
  readonly foot?: number;
  /** Most of its size that may be buried. */
  readonly sink?: number;
}

interface Growth {
  readonly label: string;
  readonly layers: readonly CoverLayer[];
}

interface DressingConfig {
  readonly quality: Readonly<Record<Exclude<QualityLevel, 'auto'>, QualityTier>>;
  /** Densities to choose from; one without a number follows the quality. */
  readonly meshes: Readonly<Record<string, { readonly label: string; readonly detail?: number }>>;
  readonly thinning: {
    readonly finer: Readonly<Record<Exclude<QualityLevel, 'auto'>, number>>;
    readonly tolerance: number;
    readonly far: number;
    readonly keeps: Readonly<Record<string, number>>;
  };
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
    /** Frond size in the drawn looks. */
    readonly drawnScale: number;
    readonly maxGrowth: number;
    readonly sparsest: number;
    /** Share of the budget for moss that has a body of its own. */
    readonly nap: number;
    readonly frondThreshold: number;
    /** Width of one cushion in metres. */
    readonly cushionSize: number;
    readonly fringe: {
      readonly share: number;
      readonly amount: number;
      readonly up: number;
      readonly length: number;
    };
    /** Leaves and twigs lying on the moss at full budget. */
    readonly caught: number;
    /** Thinnest moss that holds litter, in metres. */
    readonly litterThickness: number;
    readonly litter: readonly string[];
  };
  readonly lichen: Readonly<Record<'pale' | 'grey' | 'ochre' | 'dark', string>>;
  readonly cover: Readonly<Record<string, readonly CoverLayer[]>>;
  /** Plants that can be chosen for any ground. */
  readonly growths: Readonly<Record<string, Growth>>;
  readonly trees: {
    readonly count: number;
    readonly size: readonly [number, number];
    readonly span: number;
    readonly spacing: number;
    readonly nearby: number;
    readonly colors: readonly [string, string];
  };
  /** Trees and brushwood that frame a view. */
  readonly front: {
    readonly aspect: number;
    readonly narrow: number;
    readonly clear: number;
    readonly trees: readonly { readonly side: 1 | -1; readonly depth: number; readonly out: number; readonly size: number }[];
    readonly scrub: {
      readonly shapes: readonly SprigShape[];
      readonly clumps: number;
      readonly around: number;
      readonly snow: number;
      readonly count: number;
      readonly depth: readonly [number, number];
      readonly out: readonly [number, number];
      readonly size: readonly [number, number];
      readonly colors: readonly string[];
    };
  };
  readonly trackPress: number;
  readonly trackRoom: number;
  readonly coverEdge: number;
  readonly coverDensity: number;
  readonly coverReach: number;
  readonly hills: { readonly start: number; readonly period: number; readonly height: number };
}

export const DRESSING_CONFIG = data as unknown as DressingConfig;
