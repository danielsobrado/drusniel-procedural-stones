import data from './caves.generated.json';
import { USUAL_CRYSTAL } from './crystalConfig';
import { LAB_CONFIG } from './labConfig';

type Colour = readonly [number, number, number];

/** Light of one time of day. Colours are linear and may exceed 1. */
export interface CaveSkyColours {
  readonly label: string;
  readonly sun: Colour;
  readonly zenith: Colour;
  readonly horizon: Colour;
  readonly glow: Colour;
  readonly roof: Colour;
  readonly mouth: Colour;
  readonly stars: number;
}

export interface CaveQuality {
  readonly steps: number;
  /** Size of the mirrored picture as a share of the canvas; 0 mirrors the coarse light instead. */
  readonly mirror: number;
  /** Metres between the points of the ground. */
  readonly ground: number;
  /** Divisions of pebbles and of larger stones. */
  readonly stones: readonly [number, number];
  /** Length of the shortest crystal that is drawn. */
  readonly crystals: number;
}

type Span = readonly [number, number];

/** Rules by which a cave with a way through it is laid out. */
export interface CavePlanRules {
  readonly ends: number;
  readonly swing: number;
  readonly uneven: number;
  readonly headroom: number;
  readonly arch: { readonly room: number; readonly half: Span; readonly tall: Span; readonly least: number; readonly thick: Span };
  readonly pillar: { readonly along: Span; readonly radius: Span; readonly foot: number; readonly aside: Span };
  readonly heroes: readonly { readonly side: 1 | -1; readonly along: Span; readonly angle: Span; readonly rise: number; readonly size: number }[];
  readonly crowd: { readonly count: number; readonly away: Span; readonly length: Span; readonly fall: number; readonly base: number; readonly lesser: number };
  readonly folds: { readonly period: number; readonly cover: number; readonly width: number; readonly depth: number; readonly tier: number; readonly hem: number; readonly round: number; readonly fine: number; readonly broad: { readonly width: number; readonly depth: number } };
  readonly drips: {
    readonly tufts: number;
    readonly rims: number;
    readonly tries: number;
    readonly length: Span;
    readonly around: Span;
    readonly spread: number;
    readonly girth: number;
    readonly open: number;
    readonly stump: { readonly share: number; readonly height: Span; readonly girth: number; readonly room: number };
    readonly step: number;
    readonly sides: number;
  };
  readonly others: number;
  readonly lamps: {
    readonly tries: number;
    readonly spacing: number;
    readonly beckon: number;
    readonly past: Span;
    readonly need: number;
    readonly length: Span;
    readonly shoots: number;
    readonly foot: number;
    readonly strength: number;
    readonly most: number;
  };
  readonly trim: { readonly least: number; readonly near: number };
  readonly bank: { readonly away: readonly number[]; readonly aside: readonly number[]; readonly room: number; readonly radius: number; readonly proud: number; readonly rocks: number; readonly count: number; readonly spread: number; readonly length: readonly [number, number]; readonly species: 0 | 1 };
  readonly beacon: { readonly aside: readonly number[]; readonly reach: number; readonly high: number; readonly length: number; readonly strength: number; readonly species: 0 | 1 };
  readonly view: { readonly eye: number; readonly step: number; readonly ahead: number; readonly clear: number; readonly depth: number; readonly fov: number; readonly lit: number; readonly flank: number; readonly middle: number; readonly arched: number; readonly deep: number; readonly trimmed: number; readonly nested: number; readonly hides: number };
}

interface CaveConfig {
  readonly plan: CavePlanRules;
  readonly skies: Readonly<Record<string, CaveSkyColours>>;
  readonly quality: Readonly<Record<'low' | 'medium' | 'high', CaveQuality>>;
}

export const CAVE_CONFIG = data as unknown as CaveConfig;
export const CAVE_PLAN = CAVE_CONFIG.plan;
/** The sky of a cave whose ambience has none of its own. */
export const USUAL_CAVE_SKY = 'golden';

/** Look of the ice, with the lamp and the mist. */
export interface CaveLook {
  readonly sky: string;
  readonly fibres: number;
  readonly fractures: number;
  readonly bubbles: number;
  readonly cloud: number;
  readonly dirt: number;
  readonly frost: number;
  readonly wet: number;
  /** Metres that one repeat of the inner structure covers. */
  readonly size: number;
  /** How quickly ice swallows light. */
  readonly depth: number;
  readonly lamp: number;
  readonly mist: number;
  readonly ripples: number;
  /** The two species of crystal, by their keys in config/crystals.yaml. */
  readonly crystal: string;
  readonly second: string;
  /** Light that crystals give off, and their inner flaws. */
  readonly glow: number;
  readonly flaws: number;
  readonly motes: number;
  /** Light of crystals that wraps round the edges of rock before them. */
  readonly rim: number;
  /** Mist that lies on the ground or water, and an even light that keeps rock in the dark readable. */
  readonly haze: number;
  readonly fill: number;
  /** How far the light of crystals is evened out, so that rock beside them keeps its shape. */
  readonly temper: number;
  /** How far the light within crystals goes by its strength from a deep colour to the bright one, without bleaching. */
  readonly rich: number;
}

/** Clear ice as the Lab first shows it. */
export const CAVE_LOOK: CaveLook = {
  ...(Object.fromEntries(Object.entries(LAB_CONFIG.cave).map(([key, range]) => [key, range.default])) as unknown as Omit<CaveLook, 'sky' | 'crystal' | 'second'>),
  sky: USUAL_CAVE_SKY,
  crystal: USUAL_CRYSTAL,
  second: 'quartz'
};
