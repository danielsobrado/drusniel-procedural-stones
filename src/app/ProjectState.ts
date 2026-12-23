import type { FloorSettings } from '../floor/FloorSystem';
import { isSculptLayer } from '../sculpt/SculptCodec';
import { SCULPT_TOOLS, type SculptTool } from '../sculpt/SculptBrush';
import type { SculptLayer } from '../sculpt/SculptMesh';
import { STONE_DEBUG_VIEWS, type StoneDebugView, type StoneStyle } from '../world/stones/StoneLayerShader';
import { QUALITY_LEVELS, type QualityLevel } from '../config/dressingConfig';
import { LOOKS_CONFIG } from '../config/looksConfig';
import { INTERFACE_CONFIG } from '../config/interfaceConfig';
import { LAB_CONFIG } from '../config/labConfig';
import {
  DEFAULT_ROCK_TEXTURE_KEY,
  isRockTextureKey,
  ROCK_TEXTURE_CONFIG,
  type RockTextureKey
} from '../config/rockTextureConfig';
import { FORMATION_CONFIG, isFormationId, type FormationControls } from '../config/formationConfig';
import { isStoneFormId, type StoneFormId } from '../stones/StoneForm';
import { STONE_PALETTES, type StonePaletteKey } from '../world/stones/StonePalette';
import {
  createDefaultStages,
  STONE_STAGE_ORDER,
  STONE_STAGE_DEFINITIONS,
  createDefaultStage,
  stageParamRange,
  type StoneStage,
  type StoneStageKind
} from '../stones/StoneStages';

export type LabMode = 'single' | 'cluster' | 'field' | 'walk';

export type EnvironmentPreset = 'meadow' | 'overcast' | 'studio' | 'gallery';

export interface ClusterSettings {
  seed: number;
  budget: number;
  radius: number;
  aspect: number;
  formationChance: number;
  tiers: number;
  tierRatio: number;
  spacing: number;
}

export interface FieldSettings {
  seed: number;
  density: number;
  clusterChance: number;
  clusterSpacing: number;
  singletonChance: number;
  formationChance: number;
  radiusChunks: number;
  detailRadiusChunks: number;
  rollingHeight: number;
}

export interface LightSettings {
  azimuth: number;
  elevation: number;
  sun: number;
  ambient: number;
  sky: number;
  exposure: number;
  /** Thickness of the air between the stage and the horizon. */
  haze: number;
}

export interface BrushSettings {
  radius: number;
  strength: number;
  resolution: number;
}

export type WalkPlace = 'course' | 'scene';

export interface WalkSettings {
  levels: number;
  levelRise: number;
  roughness: number;
  platformScale: number;
  gapScale: number;
  riseScale: number;
  maxSlope: number;
  stepHeight: number;
  jumpHeight: number;
  gravity: number;
}

export interface SurfaceSettings {
  style: StoneStyle;
  /** Plain backdrop colour, or `sky`. */
  backdrop: string;
  debugView: StoneDebugView;
  sky: string;
  /** How much fine detail to draw. */
  quality: QualityLevel;
  /** Show a person beside a formation. */
  figure: boolean;
}

export interface SculptSettings {
  active: boolean;
  tool: SculptTool;
  symmetry: boolean;
}

/** A saved camera, in world space. */
export interface CameraView {
  position: [number, number, number];
  target: [number, number, number];
}

export interface ProjectState {
  version: 1;
  /** Built-in preset the project started from. */
  presetId: string | null;
  /** Camera bookmarks. */
  views: CameraView[];
  mode: LabMode;
  archetype: StoneFormId;
  seed: number;
  quality: boolean;
  scale: number;
  paletteKey: StonePaletteKey;
  valueScale: number;
  textureKey: RockTextureKey;
  /** Show the mated formation pair instead of the whole body, when it splits. */
  formationPair: boolean;
  stages: StoneStage[];
  selectedStageKind: StoneStageKind | null;
  environment: EnvironmentPreset;
  wireframe: boolean;
  turntable: boolean;
  cluster: ClusterSettings;
  formation: Mutable<FormationControls>;
  field: FieldSettings;
  /** Imported rock model shown instead of a generated stone. */
  modelKey: string | null;
  surface: SurfaceSettings;
  floor: Mutable<FloorSettings>;
  light: LightSettings;
  sculpt: SculptSettings;
  brush: BrushSettings;
  sculptLayer: SculptLayer | null;
  walk: WalkSettings;
  arena: { place: WalkPlace };
}

type Mutable<T> = { -readonly [Key in keyof T]: T[Key] };
type RangeTable = 'stone' | 'cluster' | 'formation' | 'field' | 'floor' | 'light' | 'sculpt' | 'walk';

function rangeDefault(table: RangeTable, key: string): number {
  const range = LAB_CONFIG[table][key];
  if (range === undefined) {
    throw new Error(`Missing ${table} range "${key}" in lab.yaml.`);
  }
  return range.default;
}

function tableDefaults<T>(table: RangeTable): T {
  return Object.fromEntries(
    Object.keys(LAB_CONFIG[table]).map((key) => [key, rangeDefault(table, key)])
  ) as T;
}

export function createDefaultProject(): ProjectState {
  return {
    version: 1,
    presetId: null,
    views: [],
    mode: 'single',
    archetype: 'boulder',
    seed: rangeDefault('stone', 'seed'),
    quality: true,
    scale: rangeDefault('stone', 'scale'),
    paletteKey: 'meadowSage',
    valueScale: rangeDefault('stone', 'valueScale'),
    textureKey: DEFAULT_ROCK_TEXTURE_KEY,
    formationPair: false,
    stages: createDefaultStages().map((stage) =>
      stage.kind === 'texture' ? { ...stage, enabled: true } : stage
    ),
    selectedStageKind: 'shape',
    environment: 'gallery',
    wireframe: false,
    turntable: false,
    cluster: {
      seed: rangeDefault('cluster', 'seed'),
      budget: rangeDefault('cluster', 'budget'),
      radius: rangeDefault('cluster', 'radius'),
      aspect: rangeDefault('cluster', 'aspect'),
      formationChance: rangeDefault('cluster', 'formationChance'),
      tiers: rangeDefault('cluster', 'tiers'),
      tierRatio: rangeDefault('cluster', 'tierRatio'),
      spacing: rangeDefault('cluster', 'spacing')
    },
    field: {
      seed: rangeDefault('field', 'seed'),
      density: rangeDefault('field', 'density'),
      clusterChance: rangeDefault('field', 'clusterChance'),
      clusterSpacing: rangeDefault('field', 'clusterSpacing'),
      singletonChance: rangeDefault('field', 'singletonChance'),
      formationChance: rangeDefault('field', 'formationChance'),
      radiusChunks: rangeDefault('field', 'radiusChunks'),
      detailRadiusChunks: rangeDefault('field', 'detailRadiusChunks'),
      rollingHeight: rangeDefault('field', 'rollingHeight')
    },
    formation: tableDefaults<FormationControls>('formation'),
    modelKey: null,
    surface: { style: 'realistic', debugView: 'none', sky: 'sky', backdrop: 'sky', quality: 'auto', figure: true },
    floor: { key: 'grass', apron: 'soil', ...tableDefaults<Omit<FloorSettings, 'key' | 'apron'>>('floor') },
    light: tableDefaults<LightSettings>('light'),
    sculpt: { active: false, tool: 'grab', symmetry: false },
    brush: tableDefaults<BrushSettings>('sculpt'),
    sculptLayer: null,
    walk: tableDefaults<WalkSettings>('walk'),
    arena: { place: 'course' }
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function rangedNumberOr(
  value: unknown,
  fallback: number,
  table: RangeTable,
  key: string
): number {
  const range = LAB_CONFIG[table][key];
  if (range === undefined) {
    throw new Error(`Missing ${table} range "${key}" in lab.yaml.`);
  }
  return clamp(numberOr(value, fallback), range.min, range.max);
}

function booleanOr(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

/** Copy the numeric controls of one table, each clamped to its range. */
function normalizeRanges(target: object, raw: unknown, table: RangeTable): void {
  if (!isRecord(raw)) {
    return;
  }
  const values = target as Record<string, unknown>;
  for (const key of Object.keys(LAB_CONFIG[table])) {
    values[key] = rangedNumberOr(raw[key], values[key] as number, table, key);
  }
}

function isPoint(value: unknown): value is CameraView['position'] {
  return Array.isArray(value) && value.length === 3 && value.every(Number.isFinite);
}

export function isCameraView(value: unknown): value is CameraView {
  return isRecord(value) && isPoint(value.position) && isPoint(value.target);
}

function normalizeChoices(base: ProjectState, raw: Record<string, unknown>): void {
  const { grounds, skies, models } = ROCK_TEXTURE_CONFIG;
  const choice = <T extends string>(value: unknown, options: object, fallback: T): T =>
    typeof value === 'string' && Object.hasOwn(options, value) ? (value as T) : fallback;
  const byId = (entries: readonly { readonly id: string }[]): object =>
    Object.fromEntries(entries.map(({ id }) => [id, true]));

  if (typeof raw.modelKey === 'string' && Object.hasOwn(models, raw.modelKey)) {
    base.modelKey = raw.modelKey;
  }
  if (isRecord(raw.floor)) {
    base.floor.key = choice(raw.floor.key, grounds, base.floor.key);
    base.floor.apron = choice(raw.floor.apron, grounds, base.floor.apron);
  }
  if (isRecord(raw.surface)) {
    base.surface = {
      style: choice(raw.surface.style, LOOKS_CONFIG.looks, base.surface.style),
      backdrop: choice(raw.surface.backdrop, LOOKS_CONFIG.backdrops, base.surface.backdrop),
      debugView: choice(raw.surface.debugView, byId(STONE_DEBUG_VIEWS), base.surface.debugView),
      sky: choice(raw.surface.sky, skies, base.surface.sky),
      quality: choice(
        raw.surface.quality,
        Object.fromEntries(QUALITY_LEVELS.map((level) => [level, true])),
        base.surface.quality
      ),
      figure: booleanOr(raw.surface.figure, base.surface.figure)
    };
  }
  if (isRecord(raw.sculpt)) {
    base.sculpt = {
      active: booleanOr(raw.sculpt.active, base.sculpt.active),
      tool: choice(raw.sculpt.tool, byId(SCULPT_TOOLS), base.sculpt.tool),
      symmetry: booleanOr(raw.sculpt.symmetry, base.sculpt.symmetry)
    };
  }
  if (isRecord(raw.arena)) {
    base.arena = { place: choice(raw.arena.place, { course: true, scene: true }, base.arena.place) };
  }
  if (isSculptLayer(raw.sculptLayer)) {
    base.sculptLayer = raw.sculptLayer;
  }
}

/** Single rocks that the granite tor formation replaces in saved projects. */
const RETIRED_TOR_ROCKS: ReadonlySet<unknown> = new Set([
  'tor-dome',
  'tor-shoulder',
  'tor-stack',
  'tor-slab',
  'tor-boulder'
]);

/** Coerce arbitrary JSON into a valid project, falling back to defaults. */
export function normalizeProject(raw: unknown): ProjectState {
  const base = createDefaultProject();
  if (!isRecord(raw)) {
    return base;
  }

  base.presetId = typeof raw.presetId === 'string' ? raw.presetId : null;
  if (Array.isArray(raw.views)) {
    base.views = raw.views.filter(isCameraView).slice(0, INTERFACE_CONFIG.limits.cameraViews);
  }
  if (isStoneFormId(raw.archetype)) {
    base.archetype = raw.archetype;
  } else if (RETIRED_TOR_ROCKS.has(raw.archetype)) {
    base.archetype = 'granite-tor';
  }
  if (isRockTextureKey(raw.textureKey)) {
    base.textureKey = raw.textureKey;
  }
  const paletteKey = raw.paletteKey;
  if (
    typeof paletteKey === 'string' &&
    Object.prototype.hasOwnProperty.call(STONE_PALETTES, paletteKey)
  ) {
    base.paletteKey = paletteKey as StonePaletteKey;
  }
  const mode = raw.mode;
  if (mode === 'single' || mode === 'cluster' || mode === 'field' || mode === 'walk') {
    base.mode = mode;
  }
  const environment = raw.environment;
  if (
    environment === 'meadow' ||
    environment === 'overcast' ||
    environment === 'studio' ||
    environment === 'gallery'
  ) {
    base.environment = environment;
  }
  base.seed = Math.trunc(rangedNumberOr(raw.seed, base.seed, 'stone', 'seed'));
  base.quality = booleanOr(raw.quality, base.quality);
  base.scale = rangedNumberOr(raw.scale, base.scale, 'stone', 'scale');
  base.valueScale = rangedNumberOr(raw.valueScale, base.valueScale, 'stone', 'valueScale');
  base.formationPair = booleanOr(raw.formationPair, base.formationPair);
  base.wireframe = booleanOr(raw.wireframe, base.wireframe);
  base.turntable = booleanOr(raw.turntable, base.turntable);

  const selected = raw.selectedStageKind;
  if (selected === null) {
    base.selectedStageKind = null;
  } else if (
    typeof selected === 'string' &&
    (STONE_STAGE_ORDER as readonly string[]).includes(selected)
  ) {
    base.selectedStageKind = selected as StoneStageKind;
  }

  if (Array.isArray(raw.stages) || isRecord(raw.stages)) {
    const rawStages = raw.stages;
    base.stages = STONE_STAGE_ORDER.map((kind) => {
      const fallback = createDefaultStage(kind);
      const found = Array.isArray(rawStages)
        ? rawStages.find((entry) => isRecord(entry) && entry.kind === kind)
        : rawStages[kind];
      if (!isRecord(found)) {
        return fallback;
      }
      const definition = STONE_STAGE_DEFINITIONS[kind];
      const stage: StoneStage = {
        kind,
        enabled: definition.locked ? true : booleanOr(found.enabled, fallback.enabled),
        params: { ...fallback.params }
      };
      if (isRecord(found.params)) {
        for (const [key, value] of Object.entries(found.params)) {
          if (key in stage.params && typeof value === 'number' && Number.isFinite(value)) {
            const range = stageParamRange(kind, key);
            stage.params[key] = clamp(value, range.min, range.max);
          }
        }
      }
      return stage;
    });
  }

  if (isRecord(raw.cluster)) {
    for (const key of Object.keys(base.cluster) as (keyof ClusterSettings)[]) {
      const value = rangedNumberOr(raw.cluster[key], base.cluster[key], 'cluster', key);
      base.cluster[key] = key === 'seed' ? Math.trunc(value) : value;
    }
  }
  if (isFormationId(base.archetype)) {
    Object.assign(base.formation, FORMATION_CONFIG.kinds[base.archetype].defaults);
  }
  normalizeRanges(base.formation, raw.formation, 'formation');
  normalizeRanges(base.floor, raw.floor, 'floor');
  normalizeRanges(base.light, raw.light, 'light');
  normalizeRanges(base.brush, raw.brush, 'sculpt');
  normalizeRanges(base.walk, raw.walk, 'walk');
  normalizeChoices(base, raw);
  if (isRecord(raw.field)) {
    for (const key of Object.keys(base.field) as (keyof FieldSettings)[]) {
      const value = rangedNumberOr(raw.field[key], base.field[key], 'field', key);
      base.field[key] = key === 'seed' ? Math.trunc(value) : value;
    }
  }
  return base;
}
