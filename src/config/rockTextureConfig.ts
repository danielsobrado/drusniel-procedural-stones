import data from './rock-textures.generated.json';

export const ROCK_TEXTURE_KEYS = [
  'basalt',
  'caveRock',
  'crag',
  'dryBoulder',
  'granite',
  'beddedLimestone',
  'beddedSandstone',
  'slateCliff',
  'dressedStone',
  'umbralBasalt',
  'ice'
] as const;

export type RockTextureKey = (typeof ROCK_TEXTURE_KEYS)[number];

export interface RockTextureSurface {
  readonly label: string;
  readonly file: string;
  readonly meanLinear: readonly [number, number, number];
  readonly contrast: number;
}

export interface LabelledFile {
  readonly label: string;
  readonly file: string;
}

interface RockTextureConfig {
  readonly directory: string;
  readonly groundDirectory: string;
  readonly skyDirectory: string;
  readonly modelDirectory: string;
  readonly anisotropy: number;
  readonly surfaces: Readonly<Record<RockTextureKey, RockTextureSurface>>;
  readonly grounds: Readonly<Record<string, LabelledFile>>;
  readonly skies: Readonly<Record<string, { readonly label: string; readonly fog: string; readonly intensity: number }>>;
  readonly models: Readonly<Record<string, LabelledFile>>;
}

export const ROCK_TEXTURE_CONFIG = data as unknown as RockTextureConfig;

export const DEFAULT_ROCK_TEXTURE_KEY: RockTextureKey = 'dryBoulder';

export function isRockTextureKey(value: unknown): value is RockTextureKey {
  return (ROCK_TEXTURE_KEYS as readonly unknown[]).includes(value);
}
