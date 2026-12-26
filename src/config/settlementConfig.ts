import data from './settlement.generated.json';

export const TRAIL_SURFACES = ['soil', 'sand', 'snow'] as const;
export type TrailSurface = (typeof TRAIL_SURFACES)[number];

export const HOME_STYLES = ['snow', 'desert', 'valley'] as const;
export type HomeStyle = (typeof HOME_STYLES)[number];

type Range = readonly [number, number];
type LinearColour = readonly [number, number, number];

export type HomeMaterial =
  'stone' | 'mud' | 'log' | 'plank' | 'grey' | 'shingle' | 'hide' | 'cloth' | 'snow' | 'clay' | 'dark' | 'end' | 'ice';

/** Proportions of a home of size 1, in metres. */
export interface HomeForm {
  readonly label: string;
  readonly wide: number;
  readonly deep: number;
  readonly walls: number;
  readonly pitch: number;
  readonly eaves: number;
  readonly batter: number;
}

export interface Masonry {
  readonly cell: number;
  readonly block: Range;
  readonly breaks: number;
  readonly joint: number;
  readonly round: number;
  readonly warp: number;
}

export interface SettlementConfig {
  readonly view: {
    readonly fov: number;
    readonly turns: number;
    readonly step: number;
    readonly nearest: number;
    readonly farthest: number;
    readonly fill: number;
    readonly low: number;
    readonly rise: number;
  };
  readonly trail: {
    readonly map: { readonly pitch: number; readonly mostCells: number; readonly margin: number; readonly approach: number };
    readonly terrain: { readonly slope: number; readonly fill: number; readonly smooth: number };
    readonly cost: { readonly cut: number; readonly fill: number; readonly turn: number; readonly behind: number; readonly wander: number };
    readonly goal: { readonly perMetre: number; readonly overhead: number; readonly leastAway: number; readonly apart: number };
    /** Distance between the points of a trail. */
    readonly sample: number;
    readonly headroom: number;
    readonly leastRoof: number;
    readonly sides: { readonly fill: number; readonly cut: number };
    readonly verge: { readonly room: number; readonly ragged: number };
    /** Half widths of the level places at rests and at the viewpoint. */
    readonly rest: number;
    readonly viewpoint: number;
    readonly mesh: { readonly cell: number; readonly bank: number; readonly reach: number };
    readonly relief: { readonly bed: number; readonly rut: number };
    readonly bank: { readonly breaks: number; readonly block: Range; readonly crack: number; readonly swell: number };
    readonly stones: { readonly perMetre: number; readonly size: Range };
  };
  readonly surfaces: Readonly<Record<TrailSurface, { readonly label: string; readonly middle: LinearColour; readonly edge: LinearColour }>>;
  /** Grounds that mark a scene as snowy or dry. */
  readonly scenes: Readonly<Record<'snow' | 'desert', readonly string[]>>;
  readonly homes: {
    readonly site: { readonly radius: number; readonly headroom: number; readonly clear: number };
    readonly most: { readonly cut: number; readonly fill: number };
    readonly styles: Readonly<Record<HomeStyle, HomeForm>>;
    readonly door: { readonly wide: number; readonly high: number };
    readonly window: { readonly wide: number; readonly high: number; readonly sill: number };
    /** Timber that has stood in the weather. */
    readonly aged: { readonly colour: LinearColour; readonly uneven: number; readonly of: readonly HomeMaterial[] };
    /** Roof snow that breaks up. */
    readonly thaw: {
      /** Strength of the thaw above which it does. */
      readonly breaks: number;
      readonly slabs: number;
      readonly laths: number;
      readonly icicles: { readonly count: number; readonly length: number; readonly radius: number };
      readonly heaps: number;
    };
    readonly masonry: Readonly<Record<HomeStyle, Masonry>>;
    readonly colours: Readonly<Record<HomeMaterial, LinearColour>>;
  };
}

export const SETTLEMENT_CONFIG = data as unknown as SettlementConfig;
