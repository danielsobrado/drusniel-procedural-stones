import type { StonePaletteKey } from '../world/stones/StonePalette';
import data from './faceted-rocks.generated.json';

export const FACETED_ROCK_IDS = [
  'carved-boulder',
  'carved-monolith',
  'carved-tooth',
  'carved-slab',
  'carved-pile',
  'carved-terrace',
  'carved-pebble'
] as const;

export type FacetedRockId = (typeof FACETED_ROCK_IDS)[number];

type Range = readonly [number, number];

export interface FacetedRockSpec {
  readonly label: string;
  readonly seed: number;
  readonly size: readonly [number, number, number];
  /** Cutting planes per mass, besides the foot and the top. */
  readonly planes: number;
  readonly bevel: number;
  readonly masses: number;
  readonly levels: number;
  /** 0 leaves tops as they fall, 1 makes every top level and broad. */
  readonly walkability: number;
  readonly taper: number;
  readonly lean: number;
}

export interface FacetedRockConfig {
  readonly mesh: {
    readonly embed: number;
    readonly glowWidth: number;
    readonly creaseReach: number;
    readonly maxPlanes: number;
  };
  readonly controls: {
    readonly planeSpread: number;
    readonly planeDepth: Range;
    readonly sideReach: number;
    readonly sideScale: Range;
    readonly levelShrink: Range;
    readonly levelRise: number;
    readonly topTilt: number;
  };
  readonly palette: StonePaletteKey;
  readonly rocks: Readonly<Record<FacetedRockId, FacetedRockSpec>>;
  readonly collection: {
    readonly heroes: Range;
    readonly heroScale: number;
    readonly attempts: number;
    readonly ringStart: number;
    readonly heroRocks: readonly FacetedRockId[];
    readonly middleRocks: readonly FacetedRockId[];
    readonly smallRocks: readonly FacetedRockId[];
  };
}

export const FACETED_ROCK_CONFIG = data as unknown as FacetedRockConfig;

export function isFacetedRockId(value: unknown): value is FacetedRockId {
  return (FACETED_ROCK_IDS as readonly unknown[]).includes(value);
}
