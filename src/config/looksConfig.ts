import type { StoneStageKind } from '../stones/StoneStages';
import type { StoneStyle } from '../world/stones/StoneStyle';
import data from './looks.generated.json';

interface StageTuning {
  readonly enabled?: boolean;
  readonly params?: Readonly<Record<string, number>>;
}

export interface Look {
  readonly label: string;
  readonly style: StoneStyle;
  readonly stages: Readonly<Partial<Record<StoneStageKind, StageTuning>>>;
  readonly floor: Readonly<Record<string, number>>;
  /** Camera response; the stylised neutral curve when absent. */
  readonly toneMapping?: 'neutral' | 'aces' | 'agx';
  readonly exposure?: number;
  readonly backgroundBlur?: number;
}

/** A painted sky, in colours from the horizon up. */
export interface GradientBackdrop {
  readonly horizon: string;
  readonly middle: string;
  readonly top: string;
  readonly cloud: string;
  /** 0 is a clear sky, 1 mostly cloud. */
  readonly cover: number;
  /** Ridges of distant land along the horizon, from the farthest to the nearest. */
  readonly ridges?: readonly { readonly color: string; readonly height: number }[];
}

/** Haze and distant land of a painted sky; colours are as shown on screen. */
export interface BackdropAir {
  readonly sunward: string;
  readonly away: string;
  readonly land: string;
  /** Sunlit ground, for the light it throws back; the surroundings' own when absent. */
  readonly ground?: string;
  /** Snow on the upper slopes of the land; bare when absent. */
  readonly cap?: string;
  /** Key of the skyline this backdrop comes with. */
  readonly skyline: string;
}

export type SkylineShape = 'rocks' | 'peaks' | 'trees' | 'massif';

/** One layer of land on the horizon. */
export interface SkylineLayer {
  readonly shape: SkylineShape;
  /** Scene radii away, which sets how much of the air lies in front. */
  readonly distance: number;
  /** Share of haze it has even in clear air. */
  readonly haze: number;
  /** Tallest point in degrees. */
  readonly height: number;
  /** Rocks, or major peaks, in a full turn. */
  readonly count: number;
  /** Narrowest and widest rock in degrees. */
  readonly width: readonly [number, number];
  /** Share of trees with pointed crowns. */
  readonly pointed?: number;
  /** Fineness of the broken outline. */
  readonly roughness: number;
}

interface Skyline {
  readonly label: string;
  /** From the farthest to the nearest, at most SKYLINE_LAYERS. */
  readonly layers: readonly SkylineLayer[];
}

/** Layers that fit the channels of one texture. */
export const SKYLINE_LAYERS = 4;
/** Skyline choice that follows the backdrop. */
export const BACKDROP_SKYLINE = 'backdrop';

interface Backdrop {
  readonly label: string;
  /** Plain colour; under a gradient, the colour of distant haze. */
  readonly color?: string;
  readonly gradient?: GradientBackdrop;
  readonly air?: BackdropAir;
}

interface LooksConfig {
  readonly looks: Readonly<Record<StoneStyle, Look>>;
  readonly toon: {
    readonly bands: number;
    readonly outlineWidth: number;
    readonly outlineColor: string;
  };
  readonly skylines: Readonly<Record<string, Skyline>>;
  readonly backdrops: Readonly<Record<string, Backdrop>>;
}

export const LOOKS_CONFIG = data as unknown as LooksConfig;
