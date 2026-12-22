import data from './rock-textures.generated.json';

export const ROCK_TEXTURE_KEYS = [
  'basalt',
  'caveRock',
  'crag',
  'dryBoulder'
] as const;

export type RockTextureKey = (typeof ROCK_TEXTURE_KEYS)[number];

export interface RockTextureSurface {
  readonly label: string;
  readonly color: string;
  readonly normal: string;
  readonly meanLinear: readonly [number, number, number];
  readonly contrast: number;
}

interface RockTextureConfig {
  readonly directory: string;
  readonly anisotropy: number;
  readonly surfaces: Readonly<Record<RockTextureKey, RockTextureSurface>>;
}

export const ROCK_TEXTURE_CONFIG = data as unknown as RockTextureConfig;

export const DEFAULT_ROCK_TEXTURE_KEY: RockTextureKey = 'dryBoulder';

export function isRockTextureKey(value: unknown): value is RockTextureKey {
  return (ROCK_TEXTURE_KEYS as readonly unknown[]).includes(value);
}
