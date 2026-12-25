import type { QualityLevel } from './dressingConfig';
import data from './snow.generated.json';

type Rgb = readonly [number, number, number];

export interface SnowKind {
  readonly label: string;
  /** Sliders of the `snow` section of lab.yaml; none for the plain cover. */
  readonly settings?: Readonly<Record<string, number>>;
  /** What it lies as, where that is not snow. */
  readonly ground?: 'sand';
}

/** What left its marks in the snow. Lengths in metres. */
export interface TrackKind {
  readonly label: string;
  /** Lines walked side by side, and the distance between them. */
  readonly parallel?: number;
  readonly spread?: number;
  /** Feet that take turns, distance between steps, and between left and right. */
  readonly gait?: number;
  readonly stride?: number;
  readonly gauge?: number;
  /** Outline of a step as circles: along, aside, radius. */
  readonly print?: readonly Rgb[];
  /** Grooves: aside, half width, share of the depth. */
  readonly ruts?: readonly Rgb[];
  /** Half width of a trampled bed. */
  readonly tread?: number;
}

export interface TrackQuality {
  /** Side of the map of heights, cells along a tile, and most tiles and clumps. */
  readonly texels: number;
  readonly cells: number;
  readonly tiles: number;
  readonly clumps: number;
  /** Layers of grain the shader draws. */
  readonly octaves: number;
}

interface SnowConfig {
  readonly kinds: Readonly<Record<string, SnowKind>>;
  readonly colors: Readonly<Record<'dry' | 'pressed' | 'slush' | 'soil' | 'mush' | 'mud', Rgb>>;
  readonly tracks: Readonly<Record<string, TrackKind>>;
  readonly field: {
    readonly half: { readonly reach: number; readonly limits: readonly [number, number] };
    readonly tile: number;
    readonly clear: number;
    readonly dry: number;
    readonly rimWidth: number;
    readonly stepReach: number;
    readonly quality: Readonly<Record<Exclude<QualityLevel, 'auto'>, TrackQuality>>;
  };
  readonly powder: {
    readonly most: { readonly high: number; readonly low: number };
    readonly size: readonly [number, number];
    readonly glow: number;
    readonly kicks: number;
    readonly puffs: number;
    readonly kickLife: number;
    readonly kickBright: number;
  };
  readonly sand: {
    readonly floors: readonly string[];
    readonly repose: number;
    readonly passes: number;
    readonly slides: number;
    readonly packed: number;
    readonly stream: number;
    readonly kick: { readonly life: number; readonly size: number; readonly bright: number };
    readonly dust: { readonly light: Rgb; readonly shade: Rgb };
  };
  readonly falls: { readonly most: { readonly high: number; readonly low: number }; readonly width: readonly [number, number] };
  readonly grains: { readonly most: number; readonly step: number; readonly speed: number; readonly dark: number };
  readonly wade: { readonly sink: number; readonly furrow: number; readonly share: number; readonly width: number; readonly stretch: number; readonly settle: number; readonly stages: number };
  readonly clumps: { readonly size: readonly [number, number]; readonly scatter: number; readonly facets: number };
}

export const SNOW_CONFIG = data as unknown as SnowConfig;
/** The flat cover, which leaves every effect out. */
export const PLAIN_SNOW = 'plain';
export const NO_TRACKS = 'none';
export const LOOSE_SAND = 'sand';
