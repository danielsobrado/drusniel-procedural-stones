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

interface LooksConfig {
  readonly looks: Readonly<Record<StoneStyle, Look>>;
  readonly toon: {
    readonly bands: number;
    readonly outlineWidth: number;
    readonly outlineColor: string;
  };
  readonly backdrops: Readonly<Record<string, { readonly label: string; readonly color?: string }>>;
}

export const LOOKS_CONFIG = data as unknown as LooksConfig;
