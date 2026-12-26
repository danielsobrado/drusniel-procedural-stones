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

interface CaveConfig {
  readonly skies: Readonly<Record<string, CaveSkyColours>>;
  readonly quality: Readonly<Record<'low' | 'medium' | 'high', CaveQuality>>;
}

export const CAVE_CONFIG = data as unknown as CaveConfig;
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
}

/** Clear ice as the Lab first shows it. */
export const CAVE_LOOK: CaveLook = {
  ...(Object.fromEntries(Object.entries(LAB_CONFIG.cave).map(([key, range]) => [key, range.default])) as unknown as Omit<CaveLook, 'sky' | 'crystal' | 'second'>),
  sky: USUAL_CAVE_SKY,
  crystal: USUAL_CRYSTAL,
  second: 'quartz'
};
