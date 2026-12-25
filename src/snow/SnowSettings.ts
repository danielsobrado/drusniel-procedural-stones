import { LAB_CONFIG } from '../config/labConfig';
import { NO_TRACKS, PLAIN_SNOW, SNOW_CONFIG } from '../config/snowConfig';

export interface SnowNumbers {
  /** Share of light that dry snow throws back. */
  readonly tone: number;
  /** Light held at the rims of soft forms, as loose crystals do. */
  readonly fluff: number;
  /** Light that travels through the snow into shade and hollows, and its hue in degrees. */
  readonly glow: number;
  readonly glowHue: number;
  readonly grain: number;
  readonly grainSize: number;
  /** Soft pillows in the surface. */
  readonly swell: number;
  /** Ridges cut by the wind, and the distance between them in metres. */
  readonly carve: number;
  readonly carveSize: number;
  readonly sparkle: number;
  readonly sparkleSize: number;
  /** Glaze of melted and refrozen snow. */
  readonly sheen: number;
  /** Loose snow that runs over the ground in the wind. */
  readonly streaming: number;
  readonly trails: number;
  readonly trackDepth: number;
  /** Where the first trail begins, and how far aside of the centre it passes, in scene radii. */
  readonly trackBearing: number;
  readonly trackAside: number;
  readonly trackBend: number;
  readonly rim: number;
  readonly clumps: number;
  /** Soaked snow and bare ground at the bottom of the marks. */
  readonly slush: number;
  /** Mush with soft edges in the marks, and water standing in the deepest ones. */
  readonly melt: number;
  /** Snow that has fallen into the marks since. */
  readonly snowedIn: number;
  readonly trackSeed: number;
}

export interface SnowSettings extends SnowNumbers {
  readonly kind: string;
  readonly tracks: string;
}

const WHOLE: ReadonlySet<string> = new Set(['trails', 'trackSeed', 'trackBearing', 'glowHue']);

/** Coerce JSON into valid settings; anything missing takes its default, which is the plain cover. */
export function normalizeSnow(raw: unknown): SnowSettings {
  const source = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const numbers = Object.fromEntries(
    Object.entries(LAB_CONFIG.snow).map(([key, { min, max, default: usual }]) => {
      const given = source[key];
      const value = Math.min(max, Math.max(min, typeof given === 'number' && Number.isFinite(given) ? given : usual));
      return [key, WHOLE.has(key) ? Math.round(value) : value];
    })
  ) as unknown as SnowNumbers;
  const oneOf = (value: unknown, options: object, fallback: string): string =>
    typeof value === 'string' && Object.hasOwn(options, value) ? value : fallback;
  return {
    ...numbers,
    kind: oneOf(source.kind, SNOW_CONFIG.kinds, PLAIN_SNOW),
    tracks: oneOf(source.tracks, SNOW_CONFIG.tracks, NO_TRACKS)
  };
}

/** Sliders that say where marks run and how they were made, which a kind of snow leaves alone. */
const TRACK_KEYS: ReadonlySet<string> = new Set([
  'trails', 'trackDepth', 'trackBearing', 'trackAside', 'trackBend', 'rim', 'clumps', 'snowedIn', 'trackSeed'
]);

/** Settings after another kind of snow is picked. The marks in it stay. */
export function withSnowKind(settings: SnowSettings, kind: string): SnowSettings {
  const kept = Object.fromEntries(Object.entries(settings).filter(([key]) => TRACK_KEYS.has(key) || key === 'tracks'));
  return normalizeSnow({ ...SNOW_CONFIG.kinds[kind]?.settings, ...kept, kind });
}

/** Whether the effects of this file are drawn at all. */
export function isLivelySnow({ kind }: Pick<SnowSettings, 'kind'>): boolean {
  return kind !== PLAIN_SNOW && !isLooseSand({ kind });
}

/** Whether the ground is to behave as loose sand rather than as snow. */
export function isLooseSand({ kind }: Pick<SnowSettings, 'kind'>): boolean {
  return SNOW_CONFIG.kinds[kind]?.ground === 'sand';
}

export function hasTracks(settings: SnowSettings): boolean {
  return settings.kind !== PLAIN_SNOW && settings.tracks !== NO_TRACKS && settings.trails > 0;
}
