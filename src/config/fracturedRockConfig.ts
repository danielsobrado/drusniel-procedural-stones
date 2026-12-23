import type { StonePaletteKey } from '../world/stones/StonePalette';
import data from './fractured-rocks.generated.json';
import type { RockTextureKey } from './rockTextureConfig';

export const FRACTURED_ROCK_IDS = [
  'alpine-granite-block',
  'alpine-slate-crag',
  'alpine-erratic-slab',
  'alpine-scree-block',
  'sandstone-strata-block',
  'limestone-kopje-block',
  'crag-stratified',
  'crag-cleft',
  'crag-slab',
  'crag-massif',
  'basalt-river-boulder',
  'tor-dome',
  'tor-shoulder',
  'tor-stack',
  'tor-slab',
  'tor-boulder'
] as const;

export type FracturedRockId = (typeof FRACTURED_ROCK_IDS)[number];
export type FracturedRockFamilyId =
  | 'alpineGranite'
  | 'sedimentarySandstone'
  | 'weatheredLimestone'
  | 'mossyBasalt'
  | 'sheetedGranite';

type Range = readonly [number, number];
type Vector3 = readonly [number, number, number];
/** Unit-ish outward normal and distance from the centre. */
export type CleavagePlane = readonly [number, number, number, number];
/** Normal, offset, width and depth of a recessed groove. */
export type FractureCrack = readonly [number, number, number, number, number, number];

/** Long level joints of a sheeted rock, in units of its size. */
export interface SheetJoints {
  readonly thickness: number;
  readonly width: number;
  readonly depth: number;
  /** How far neighbouring sheets stand out from each other. */
  readonly shift: number;
  /** Rounding of each sheet between its joints. */
  readonly bulge: number;
  /** How far joints bend down towards the flanks, and how much they waver. */
  readonly sag: number;
  readonly wander: number;
  readonly tilt: readonly [number, number];
  /** 2 is an ellipsoid; more is squarer. */
  readonly squareness: number;
}

export interface FracturedRockSpec {
  readonly label: string;
  readonly family: FracturedRockFamilyId;
  readonly seed: number;
  readonly scale: number;
  readonly size: Vector3;
  readonly shatter: number;
  readonly strataFreq: number;
  readonly strataDepth: number;
  readonly strataTilt: readonly [number, number];
  readonly baseFlare: number;
  readonly cleaveSmooth: number;
  readonly chipDepth: number;
  readonly lobeShift: Vector3;
  readonly planes: readonly CleavagePlane[];
  readonly cracks: readonly FractureCrack[];
  readonly sheets?: SheetJoints;
  /** Edge subdivisions at normal mesh detail, when the shared level is too coarse. */
  readonly detail?: number;
}

export interface FracturedRockFamily {
  readonly label: string;
  readonly glyph: string;
  readonly paletteKey: StonePaletteKey;
  readonly textureKey: RockTextureKey;
  /** Strength of close-range bedding seams. */
  readonly beddingSeam: number;
  /** How strongly mineral colour follows the bedding instead of patches. */
  readonly strataBanding: number;
}

/** One authored mass of an outcrop, in shares of the outcrop's half width. */
export interface OutcropMass {
  readonly rock: FracturedRockId;
  readonly x: number;
  readonly z: number;
  /** Degrees. */
  readonly yaw: number;
  readonly scale: number;
  /** Share of its height below ground. */
  readonly sink: number;
}

export interface OutcropLayout {
  readonly family: FracturedRockFamilyId;
  /** Half width of the main mass as a share of the scene radius. */
  readonly size: number;
  readonly jitter: number;
  readonly masses: readonly OutcropMass[];
  readonly rubble: {
    readonly rocks: readonly FracturedRockId[];
    readonly reach: Range;
    /** Middle and half width of the arc the rubble lies in, in degrees. */
    readonly arc: Range;
    readonly scale: Range;
    readonly sink: Range;
  };
}

export interface TorLayout {
  readonly maxKeystones: number;
  readonly keystoneReach: number;
  readonly keystoneScale: Range;
  readonly stoneReach: Range;
  readonly stoneScale: Range;
  readonly stoneScaleJitter: Range;
  readonly screeCount: Range;
  readonly screeReach: Range;
  readonly screeScale: Range;
}

interface FracturedRockConfig {
  readonly mesh: {
    readonly nearDetail: number;
    readonly debrisDetail: number;
    readonly maxDetail: number;
    readonly embed: number;
  };
  readonly variation: {
    readonly planeNormal: number;
    readonly planeDistance: number;
    readonly size: number;
    readonly lobe: number;
    readonly strataTilt: number;
    readonly crackOffset: number;
  };
  readonly surface: {
    readonly creaseStart: number;
    readonly creaseEnd: number;
    readonly ridgeStart: number;
    readonly ridgeEnd: number;
    readonly edgeWear: number;
    readonly mossPatchSize: number;
  };
  readonly families: Readonly<Record<FracturedRockFamilyId, FracturedRockFamily>>;
  readonly tor: TorLayout;
  readonly outcrop: OutcropLayout;
  readonly rocks: Readonly<Record<FracturedRockId, FracturedRockSpec>>;
}

export const FRACTURED_ROCK_CONFIG = data as unknown as FracturedRockConfig;

export function isFracturedRockId(value: unknown): value is FracturedRockId {
  return (FRACTURED_ROCK_IDS as readonly unknown[]).includes(value);
}

export function fracturedRockFamily(id: FracturedRockId): FracturedRockFamily {
  return FRACTURED_ROCK_CONFIG.families[FRACTURED_ROCK_CONFIG.rocks[id].family];
}

export function fracturedRocksInFamily(family: FracturedRockFamilyId): readonly FracturedRockId[] {
  return FRACTURED_ROCK_IDS.filter((id) => FRACTURED_ROCK_CONFIG.rocks[id].family === family);
}
