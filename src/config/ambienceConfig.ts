import type { EnvironmentPreset } from '../app/ProjectState';
import data from './ambience.generated.json';

export interface WeatherKind {
  readonly label: string;
  readonly count: number;
  /** Smallest and largest in metres. */
  readonly size: readonly [number, number];
  readonly stretch: number;
  readonly opacity: number;
  readonly fall: number;
  readonly drift: number;
  readonly spin: number;
  /** Colour as shown on screen; the haze's own when absent. */
  readonly color?: string;
}

/** Sky, light, weather and picture effects that suit any rock. */
export interface Ambience {
  readonly label: string;
  readonly backdrop: string;
  /** Land on the horizon; the backdrop's own when absent. */
  readonly skyline?: string;
  readonly environment: EnvironmentPreset;
  readonly sky: string;
  /** Light of a cave, by its key in config/caves.yaml, and the strength of a lamp inside. */
  readonly caveSky?: string;
  readonly lamp?: number;
  readonly light?: Readonly<Record<string, number>>;
  readonly weather?: Readonly<Record<string, number | string>>;
  readonly post?: Readonly<Record<string, number>>;
}

interface AmbienceConfig {
  readonly weather: {
    readonly box: { readonly reach: number; readonly limits: readonly [number, number] };
    readonly lowShare: number;
    readonly largest: number;
    readonly smallest: number;
    readonly kinds: Readonly<Record<string, WeatherKind>>;
  };
  readonly ridge: {
    readonly away: number;
    readonly reach: number;
    readonly step: number;
    readonly foot: number;
    readonly crown: number;
    readonly crownPeriod: number;
    readonly tooth: number;
    readonly toothPeriod: number;
  };
  readonly post: {
    readonly bloomLevels: { readonly full: number; readonly low: number };
    readonly blurRadius: number;
    readonly aberration: number;
  };
  readonly ambiences: Readonly<Record<string, Ambience>>;
}

/** Ambience choice that keeps the light and sky a preset comes with. */
export const PRESET_AMBIENCE = 'preset';

export const AMBIENCE_CONFIG = data as unknown as AmbienceConfig;
