import type { StonePaletteKey } from '../world/stones/StonePalette';
import data from './faceted-rocks.generated.json';

export const FACETED_ROCK_IDS = [
  'carved-boulder',
  'carved-monolith',
  'carved-tooth',
  'carved-slab',
  'carved-pile',
  'carved-terrace',
  'carved-pebble',
  'carved-block',
  'carved-column'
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
  /** Girth lost at the seam, relative to the ends; negative values bulge. */
  readonly waist: number;
  /** Sideways lean that turns back at the seam. */
  readonly kink: number;
  /** Bulge of the carved planes. */
  readonly curvature: number;
  /** Corners broken off per mass. */
  readonly damage: number;
  /** Parts the body is split into along crack planes. */
  readonly blocks: number;
  /** Blocks stand side by side as prisms with heights of their own. */
  readonly isBundle?: boolean;
  /** Ledges and inner corners cut into the upper body. */
  readonly steps: number;
  /** Broken pieces around the foot. */
  readonly rubble: number;
  /** 0 spreads planes all round, 1 stands them upright like a column. */
  readonly upright: number;
}

export interface CollectionFamily {
  readonly heroes: readonly FacetedRockId[];
  readonly middle: readonly FacetedRockId[];
  readonly small: readonly FacetedRockId[];
}

export interface FacetedRockConfig {
  readonly mesh: {
    readonly embed: number;
    readonly creaseReach: number;
    readonly maxPlanes: number;
    /** Longest edge on a flat plane, relative to the body. */
    readonly faceLength: number;
    /** Longest edge across a bevel, in bevel radii. */
    readonly bevelLength: number;
    /** Shortest edge worth adding, relative to the body. */
    readonly shortestLength: number;
    /** Turn between two corners, in degrees, that asks for a finer mesh. */
    readonly bendAngle: number;
    /** Longest edge beside a crack, in crack half widths. */
    readonly crackLength: number;
    readonly footHeight: number;
    readonly footStain: number;
  };
  readonly controls: {
    readonly planeSpread: number;
    readonly planeDepth: Range;
    readonly sideReach: number;
    readonly sideScale: Range;
    readonly levelShrink: Range;
    readonly levelRise: number;
    readonly topTilt: number;
    readonly blockGap: number;
    readonly blockOffset: number;
    readonly maxBlocks: number;
    /** Share of the height that separates the tallest prism from the shortest. */
    readonly columnSpread: number;
    readonly columnBreaks: Range;
    /** Chance that a block stands far back and leaves a ledge. */
    readonly columnRecess: number;
    /** Gap between prisms, relative to the block gap. */
    readonly columnGap: number;
    /** Piece size relative to the body, and distance in footprint radii. */
    readonly rubbleScale: Range;
    readonly rubbleReach: Range;
  };
  readonly palette: StonePaletteKey;
  readonly rocks: Readonly<Record<FacetedRockId, FacetedRockSpec>>;
  readonly collection: {
    readonly heroes: Range;
    readonly heroScale: number;
    readonly attempts: number;
    /** Mesh density lost per size tier. */
    readonly tierDetail: number;
    readonly ringStart: number;
    /** Rocks that belong together; the hero decides which family is shown. */
    readonly families: Readonly<Record<string, CollectionFamily>>;
  };
}

export const FACETED_ROCK_CONFIG = data as unknown as FacetedRockConfig;

export function isFacetedRockId(value: unknown): value is FacetedRockId {
  return (FACETED_ROCK_IDS as readonly unknown[]).includes(value);
}
