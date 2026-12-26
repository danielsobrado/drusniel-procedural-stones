import { LAB_CONFIG } from '../config/labConfig';
import { FORMATION_CONFIG, isCaveId, isFormationId, type FormationControls } from '../config/formationConfig';
import { LOOKS_CONFIG } from '../config/looksConfig';
import {
  DEFAULT_ROCK_TEXTURE_KEY,
  isRockTextureKey,
  ROCK_TEXTURE_CONFIG,
  type RockTextureKey
} from '../config/rockTextureConfig';
import { isSculptLayer } from '../sculpt/SculptCodec';
import { normalizeMaterial, type MaterialSettings } from '../mining/MaterialSettings';
import { normalizeCarves } from '../world/stones/carve/Carve';
import { normalizeFormationDamage } from '../mining/cliffs/damage';
import type { FormationDamage } from '../mining/cliffs/MinedFormation';
import { normalizeRockSource, type RockSource } from '../stones/RockSource';
import { normalizeLevels, type LevelSpec } from '../stones/DetailLevels';
import { normalizePaths, type PathSettings } from '../settlement/PathSettings';
import { normalizeScene, type SceneSettings } from '../stones/SceneSize';
import { savedStoneForm, type StoneFormId } from '../stones/StoneForm';
import { createDefaultStages, type StoneStage } from '../stones/StoneStages';
import { STONE_PALETTES, type StonePaletteKey } from '../world/stones/StonePalette';
import type { StoneStyle } from '../world/stones/StoneStyle';
import { normalizeStages, UnsupportedStoneAssetRecipeVersionError } from './StoneAssetRecipe';

export const ROCK_RECIPE_FORMAT = 'procedural-stone' as const;
export const ROCK_RECIPE_VERSION = 2 as const;

/** One body, or the scene its kind of rock is composed into. */
export type RockLayout = 'single' | 'cluster';

/** How a collection, tor or meadow cluster is laid out. Lengths are in metres. */
export interface RockCluster {
  readonly seed: number;
  readonly budget: number;
  readonly radius: number;
  /** Depth of the layout as a share of its width. */
  readonly aspect: number;
  /** Share of split stones among clipped anchors. */
  readonly formationChance: number;
  /** Size steps of a carved collection. */
  readonly tiers: number;
  readonly tierRatio: number;
  readonly spacing: number;
}

/** Where rock and ground meet, and what grows on the ground. */
export interface RockGroundSettings {
  /** Ground surface the rock was authored on. */
  readonly key: string;
  /** Repeat of the ground surface in metres. */
  readonly tile: number;
  readonly brightness: number;
  readonly blendHeight: number;
  readonly blendStrength: number;
  readonly occlusion: number;
  readonly relief: number;
  readonly cover: number;
  readonly coverSize: number;
  /** Height of a mountainside behind the scene, or 0, how far off its foot is, its bearing and arc, its crags and its snow. */
  readonly massif: number;
  readonly massifStart: number;
  readonly massifBearing: number;
  readonly massifArc: number;
  readonly massifCrags: number;
  readonly massifSnow: number;
  /** Conifers round the scene, their size, where they begin in scene radii, their bearing and arc, and the snow on them. */
  readonly trees: number;
  readonly treeSize: number;
  readonly treeStart: number;
  readonly treeBearing: number;
  readonly treeArc: number;
  readonly treeSnow: number;
  /** Firs and brushwood that frame the first view. */
  readonly front: number;
}

/** Hand edits of a single rock. */
export interface RockSculpt {
  /** Identifies the mesh the edits belong to. */
  readonly key: string;
  readonly offsets: string;
  /** Fewest triangles of the edited mesh. */
  readonly resolution: number;
}

/** Everything about a rock that the Lab can author. Plain JSON. */
export interface RockRecipe {
  readonly format: typeof ROCK_RECIPE_FORMAT;
  readonly version: typeof ROCK_RECIPE_VERSION;
  readonly layout: RockLayout;
  readonly archetype: StoneFormId;
  readonly seed: number;
  /** Pick the best silhouette among several candidates; clipped stones only. */
  readonly quality: boolean;
  /** Size of a single rock. */
  readonly scale: number;
  readonly look: StoneStyle;
  readonly paletteKey: StonePaletteKey;
  readonly valueScale: number;
  readonly textureKey: RockTextureKey;
  /** Show a single clipped stone as its mated pair, when it splits. */
  readonly formationPair: boolean;
  readonly stages: readonly StoneStage[];
  readonly cluster: RockCluster;
  readonly formation: FormationControls;
  /** Trails up a formation, and the homes and people beside them. */
  readonly paths: PathSettings;
  readonly ground: RockGroundSettings;
  readonly sculpt: RockSculpt | null;
  /** Outside mesh the rock is made from; the host supplies its geometry. */
  readonly model: string | null;
  /** What the rocks are made of; the host supplies the geometry of detail pieces. */
  readonly source: RockSource;
  /** Material the rock is made of or bears as ore; null for plain rock. */
  readonly material: MaterialSettings | null;
  /** Chunks mined out of a formation; null while it is whole. */
  readonly mined: FormationDamage | null;
  /** Size of a whole scene; a single rock has its `scale`. */
  readonly scene: SceneSettings;
  /** Levels of detail, nearest first; `reach` is in multiples of the scene's size. */
  readonly levels: readonly LevelSpec[];
}

export class UnsupportedRockRecipeError extends Error {
  public constructor(reason: string) {
    super(reason);
    this.name = 'UnsupportedRockRecipeError';
  }
}

type Fields = Readonly<Record<string, unknown>>;
type RangeTable = 'stone' | 'cluster' | 'formation' | 'floor' | 'sculpt';

const GROUND_NUMBERS = [
  'tile',
  'brightness',
  'blendHeight',
  'blendStrength',
  'occlusion',
  'relief',
  'cover',
  'coverSize',
  'massif',
  'massifStart',
  'massifBearing',
  'massifArc',
  'massifCrags',
  'massifSnow',
  'trees',
  'treeSize',
  'treeStart',
  'treeBearing',
  'treeArc',
  'treeSnow',
  'front'
] as const;

function fieldsOf(value: unknown): Fields {
  return typeof value === 'object' && value !== null ? (value as Fields) : {};
}

function rangeOf(table: RangeTable, key: string) {
  const range = LAB_CONFIG[table][key];
  if (range === undefined) {
    throw new Error(`Missing ${table} range "${key}".`);
  }
  return range;
}

function ranged(value: unknown, table: RangeTable, key: string, fallback?: number): number {
  const range = rangeOf(table, key);
  const wanted =
    typeof value === 'number' && Number.isFinite(value) ? value : (fallback ?? range.default);
  return Math.min(range.max, Math.max(range.min, wanted));
}

function choice<T extends string>(value: unknown, options: object, fallback: T): T {
  return typeof value === 'string' && Object.hasOwn(options, value) ? (value as T) : fallback;
}

function flag(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function normalizeCluster(raw: unknown): RockCluster {
  const source = fieldsOf(raw);
  const read = (key: keyof RockCluster): number => ranged(source[key], 'cluster', key);
  return {
    seed: Math.trunc(read('seed')),
    budget: read('budget'),
    radius: read('radius'),
    aspect: read('aspect'),
    formationChance: read('formationChance'),
    tiers: read('tiers'),
    tierRatio: read('tierRatio'),
    spacing: read('spacing')
  };
}

function normalizeFormation(raw: unknown, archetype: StoneFormId): FormationControls {
  const source = fieldsOf(raw);
  const kind = isFormationId(archetype) ? FORMATION_CONFIG.kinds[archetype].defaults : undefined;
  const numbers = Object.fromEntries(
    Object.keys(LAB_CONFIG.formation).map((key) => [
      key,
      ranged(source[key], 'formation', key, (kind as Fields | undefined)?.[key] as number | undefined)
    ])
  ) as unknown as FormationControls;
  const carves = isFormationId(archetype) && !isCaveId(archetype) ? normalizeCarves(source.carves) : [];
  return carves.length === 0 ? numbers : { ...numbers, carves };
}

function normalizeGround(raw: unknown): RockGroundSettings {
  const source = fieldsOf(raw);
  const numbers = Object.fromEntries(
    GROUND_NUMBERS.map((key) => [key, ranged(source[key], 'floor', key)])
  ) as Record<(typeof GROUND_NUMBERS)[number], number>;
  return { key: choice(source.key, ROCK_TEXTURE_CONFIG.grounds, 'grass'), ...numbers };
}

function normalizeSculpt(raw: unknown): RockSculpt | null {
  if (!isSculptLayer(raw)) {
    return null;
  }
  const { resolution } = fieldsOf(raw);
  return {
    key: raw.key,
    offsets: raw.offsets,
    ...(raw.step !== undefined && { step: raw.step }),
    resolution: ranged(resolution, 'sculpt', 'resolution')
  };
}

function assertReadable(raw: Fields): void {
  if (raw.format !== undefined && raw.format !== ROCK_RECIPE_FORMAT) {
    throw new UnsupportedRockRecipeError(`Not a rock recipe: format "${String(raw.format)}".`);
  }
  if ('surface' in raw && 'mode' in raw) {
    throw new UnsupportedRockRecipeError(
      'This is a Lab project. Use "Export recipe" in the Lab to get a recipe from it.'
    );
  }
  if (raw.version !== undefined && raw.version !== 1 && raw.version !== ROCK_RECIPE_VERSION) {
    throw new UnsupportedStoneAssetRecipeVersionError(raw.version);
  }
}

/**
 * Coerce JSON into a valid recipe. Unknown fields are dropped, numbers are held
 * to their ranges and version 1 recipes are carried over.
 */
export function normalizeRockRecipe(input: unknown): RockRecipe {
  const raw = fieldsOf(input);
  assertReadable(raw);
  const archetype = savedStoneForm(raw.archetype) ?? 'boulder';
  const { min, max, default: seed } = rangeOf('stone', 'seed');
  return {
    format: ROCK_RECIPE_FORMAT,
    version: ROCK_RECIPE_VERSION,
    layout: raw.layout === 'cluster' ? 'cluster' : 'single',
    archetype,
    seed:
      typeof raw.seed === 'number' && Number.isFinite(raw.seed)
        ? Math.trunc(raw.version === 1 ? raw.seed : Math.min(max, Math.max(min, raw.seed)))
        : seed,
    quality: flag(raw.quality, true),
    scale: ranged(raw.scale, 'stone', 'scale'),
    // Version 1 knew one way of shading.
    look: choice(raw.look, LOOKS_CONFIG.looks, raw.version === 1 ? 'stylised' : 'realistic'),
    paletteKey: choice(raw.paletteKey, STONE_PALETTES, 'meadowSage'),
    valueScale: ranged(raw.valueScale, 'stone', 'valueScale'),
    textureKey: isRockTextureKey(raw.textureKey) ? raw.textureKey : DEFAULT_ROCK_TEXTURE_KEY,
    formationPair: flag(raw.formationPair, false),
    stages: raw.stages === undefined ? createDefaultStages() : normalizeStages(raw.stages),
    cluster: normalizeCluster(raw.cluster),
    formation: normalizeFormation(raw.formation, archetype),
    paths: normalizePaths(raw.paths),
    ground: normalizeGround(raw.ground),
    sculpt: normalizeSculpt(raw.sculpt),
    model: choice<string>(raw.model, ROCK_TEXTURE_CONFIG.models, '') || null,
    source: normalizeRockSource(raw.source),
    material: normalizeMaterial(raw.material),
    mined: normalizeFormationDamage(raw.mined),
    scene: normalizeScene(raw.scene),
    levels: normalizeLevels(raw.levels)
  };
}

/** Recipe as JSON text, for a file or a database. */
export function serializeRockRecipe(recipe: RockRecipe): string {
  return `${JSON.stringify(normalizeRockRecipe(recipe), null, 2)}\n`;
}
