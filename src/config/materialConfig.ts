import data from './materials.generated.json';

type Range = readonly [number, number];

/** What the pieces of a break line up with. */
export type BreakGrain = 'joints' | 'beds' | 'axis' | 'impact' | 'grid' | 'none';

export interface BreakStyle {
  readonly along: BreakGrain;
  /** 1 keeps fresh faces plane, 0 lets them wander freely. */
  readonly flatness: number;
  /** Proportions of a piece: along the grain, up, and across. */
  readonly stretch: readonly [number, number, number];
  /** Most that a surface strays from the grain, in degrees. */
  readonly lean: number;
  /** Shares of the relief in plane chips and in terraces. */
  readonly facets: number;
  readonly steps: number;
  /** How much finer the relief is up the beds than along them. */
  readonly layers: number;
  /** Hollow of a face like a shell, as a share of its size. */
  readonly bowl: number;
  /** Sets of planes weighed against each other for every break. */
  readonly tries: number;
  /** Slope of the level joints of a whole rock, down to the side it was struck from, in degrees. */
  readonly dip: number;
}

/** How ore runs through its host. Lengths in metres. */
export interface VeinHabit {
  readonly spacing: number;
  readonly sheets: number;
  readonly web: number;
  readonly nodules: number;
  readonly dip: number;
  readonly wander: number;
}

export const MINERAL_HABITS = ['grains', 'crystals', 'glass', 'cubes'] as const;
export const GROWTH_KINDS = ['crystals', 'cubes', 'blades', 'nuggets'] as const;

export const PATTERN_KINDS = ['beds', 'rings', 'wisps', 'stones', 'bones', 'pores', 'courses'] as const;

/** A drawing that runs right through a material. Lengths in metres. */
export interface MaterialPattern {
  readonly kind: (typeof PATTERN_KINDS)[number];
  readonly size: number;
  readonly amount: number;
  readonly wander: number;
  /** Slope of bands, in degrees. */
  readonly dip: number;
  /** Distance between the centres of rings, and whether those are drawn out into upright trunks. */
  readonly spread: number;
  readonly upright: number;
  readonly color: string;
  readonly glow: number;
}

/** How a material looks on the skin and where it is broken open. */
export interface MaterialLook {
  readonly fresh: readonly [string, string, string];
  readonly mix: Range;
  readonly skin: string;
  readonly cover: number;
  readonly coat: number;
  readonly stain: number;
  readonly habit: (typeof MINERAL_HABITS)[number];
  readonly grain: number;
  readonly rough: number;
  readonly metal: number;
  readonly clear: number;
  readonly sparkle: number;
  readonly glow: number;
  /** How far fresh faces chip into facets; 1 when absent. */
  readonly chips?: number;
  readonly pattern?: MaterialPattern;
}

/** Parts of a rock that can wear images of their own. */
export const TEXTURED_PARTS = ['skin', 'inside', 'vein'] as const;
export type TexturedPart = (typeof TEXTURED_PARTS)[number];

/** Images a part can wear; `arm` packs occlusion, roughness and metalness into red, green and blue. */
export const TEXTURE_MAPS = ['color', 'normal', 'roughness', 'metalness', 'occlusion', 'height', 'glow', 'arm'] as const;
export type TextureMap = (typeof TEXTURE_MAPS)[number];

/** Images of the host's own over the procedural look, projected from three sides in the rock's own space. */
export interface PartTextures {
  /** What the host's texture source knows each image by, such as a path or a URL. */
  readonly maps: Readonly<Partial<Record<TextureMap, string>>>;
  /** Normal maps made for DirectX have their green channel upside down. */
  readonly flipNormal: boolean;
  /** Metres that an image covers. */
  readonly size: number;
  /** Turn on the faces, in degrees. */
  readonly turn: number;
  /** Strength of the normal map, and depth of the height map in metres. */
  readonly normal: number;
  readonly height: number;
  readonly tint: string;
  readonly brightness: number;
  readonly contrast: number;
  readonly glow: number;
  /** Share over the procedural look, and how much of its grain and veins shows through. */
  readonly share: number;
  readonly blend: number;
  /** Sides an image is projected from on low quality, 1 or 3. */
  readonly projections: number;
}

/** Pieces of ore that stand proud of the skin. */
export interface OutcropHabit {
  readonly kind: (typeof GROWTH_KINDS)[number];
  readonly size: number;
  readonly every: number;
}

/** A material that rock is made of; config/materials.yaml explains the fields. */
export interface RockMaterial {
  readonly label: string;
  readonly group: string;
  readonly density: number;
  readonly hardness: number;
  readonly tier: number;
  readonly breaks: string;
  readonly pieces: Range;
  readonly vary: number;
  readonly rough: number;
  readonly crumble: number;
  readonly yield: number;
  readonly host?: string;
  /** Present for materials that sit in a host. */
  readonly vein?: VeinHabit;
  readonly look: MaterialLook;
  readonly grows?: OutcropHabit;
  readonly textures?: Readonly<Partial<Record<TexturedPart, PartTextures>>>;
}

/** A material that a host brings along, under a key of its own. */
export interface OwnMaterial extends RockMaterial {
  readonly key: string;
  /** Built-in material it was made from, to go back to. */
  readonly origin?: string;
}

/** Least, most and usual value of a number in a material, with the step and the label that an editor gives it. */
export interface MaterialRange {
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly default: number;
  readonly label: string;
}

export interface MiningTool {
  readonly label: string;
  readonly tier: number;
  /** Work of one blow. */
  readonly power: number;
  /** Blows per second. */
  readonly rate: number;
  readonly reach: number;
  readonly radius: number;
  /** Speed given to loose pieces, in metres per second. */
  readonly push: number;
}

interface MaterialConfig {
  readonly styles: Readonly<Record<string, BreakStyle>>;
  readonly groups: Readonly<Record<string, string>>;
  readonly materials: Readonly<Record<string, RockMaterial>>;
  readonly tools: Readonly<Record<string, MiningTool>>;
  /** Bounds of every number in a material, by the section it is in. */
  readonly ranges: Readonly<Record<'break' | 'vein' | 'look' | 'pattern' | 'grows' | 'textures', Readonly<Record<string, MaterialRange>>>>;
  readonly labels: Readonly<Record<'styles' | 'habits' | 'growths' | 'patterns' | 'parts' | 'maps', Readonly<Record<string, string>>>>;
  readonly images: { readonly largest: number };
  readonly breaking: {
    readonly work: number;
    readonly smallest: number;
    readonly generations: number;
    readonly stages: readonly number[];
    readonly growth: number;
    readonly most: number;
    readonly resolution: number;
    readonly shatter: number;
  };
}

export const MATERIAL_CONFIG = data as unknown as MaterialConfig;

/**
 * Make a material of the host's own known by its key, for breaking and striking. Built-in
 * materials cannot be replaced, and lists of materials go on without it.
 */
export function registerMaterial(material: OwnMaterial): void {
  if (Object.keys(MATERIAL_CONFIG.materials).includes(material.key)) {
    throw new RangeError(`"${material.key}" is a built-in material. Give your own another key.`);
  }
  Object.defineProperty(MATERIAL_CONFIG.materials, material.key, { value: material, configurable: true, enumerable: false });
}

/** Material of the host's own that was registered under a key. */
export function registeredMaterial(key: unknown): OwnMaterial | undefined {
  if (typeof key !== 'string') {
    return undefined;
  }
  const own = Object.getOwnPropertyDescriptor(MATERIAL_CONFIG.materials, key);
  return own?.enumerable === false ? (own.value as OwnMaterial) : undefined;
}

export function isMaterialKey(value: unknown): value is string {
  return typeof value === 'string' && Object.hasOwn(MATERIAL_CONFIG.materials, value);
}

export function isToolKey(value: unknown): value is string {
  return typeof value === 'string' && Object.hasOwn(MATERIAL_CONFIG.tools, value);
}
