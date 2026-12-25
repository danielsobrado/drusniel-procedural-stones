import { PACK_CONFIG } from '../config/packConfig';
import type { RockRecipe } from '../library/RockRecipe';
import type { RockScene } from '../library/rockScene';

export const PACK_FORMAT = 'procedural-stone-pack';

export type PackSpan = keyof typeof PACK_CONFIG.spans;
type Three = readonly [number, number, number];

/** What is the same all over one mesh. */
export interface PackTint {
  readonly moss: Three;
  readonly lichen: Three;
  /** Place in the vein field, and 2 for rock or 3 for solid ore. */
  readonly vein?: readonly [number, number, number, number];
  /** Corner that packed places count from, in shares of the size of the mesh. */
  readonly origin: Three;
}

export interface PackLevelInfo {
  readonly triangles: number;
  readonly vertices: number;
  /** Metres that the level is off the nearest one. */
  readonly error: number;
  /** Metres from which that no longer shows on a common screen. */
  readonly distance: number;
}

export interface PackInfo extends Pick<RockScene, 'radius' | 'height' | 'stand' | 'trails'> {
  readonly format: typeof PACK_FORMAT;
  readonly version: number;
  /** The same for the same recipe, options and version; use it to name cached files. */
  readonly key: string;
  readonly recipe: RockRecipe;
  readonly levels: readonly PackLevelInfo[];
}

/** Attributes of a pack in the file, and by the names shaders read them. */
export const PACK_ATTRIBUTES = {
  POSITION: 'position',
  NORMAL: 'normal',
  /** Colour of the bare rock, and occlusion. */
  COLOR_0: 'color',
  /** Place within the body, and the seed of the body. */
  _GROWTH: 'stoneGrowth',
  /** Weathering, wetness, lichen and wear of edges. */
  _SURFACE: 'stoneSurface',
  /** Moss and bedding. */
  _COVER: 'stoneCover',
  _ICE: 'ice'
} as const;

export function toShare(span: PackSpan, value: number): number {
  const [from, to] = PACK_CONFIG.spans[span];
  return Math.min(1, Math.max(0, (value - from) / (to - from)));
}

/** Code that turns a share back into its number, for either shading language. */
export function fromShare(span: PackSpan, share: string): string {
  const [from, to] = PACK_CONFIG.spans[span];
  return `(${share} * ${(to - from).toFixed(4)} + ${from.toFixed(4)})`;
}
