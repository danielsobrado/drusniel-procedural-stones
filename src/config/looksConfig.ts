import type { StoneStageKind } from '../stones/StoneStages';
import type { StoneStyle } from '../world/stones/StoneLayerShader';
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

interface Backdrop {
  readonly label: string;
  /** Plain colour; under a gradient, the colour of distant haze. */
  readonly color?: string;
  readonly gradient?: GradientBackdrop;
}

interface LooksConfig {
  readonly looks: Readonly<Record<StoneStyle, Look>>;
  readonly toon: {
    readonly bands: number;
    readonly outlineWidth: number;
    readonly outlineColor: string;
  };
  readonly backdrops: Readonly<Record<string, Backdrop>>;
}

export const LOOKS_CONFIG = data as unknown as LooksConfig;
