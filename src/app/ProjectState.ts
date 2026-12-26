import type { FloorSettings } from '../floor/FloorSystem';
import { isSculptLayer } from '../sculpt/SculptCodec';
import { SCULPT_TOOLS, type SculptTool } from '../sculpt/SculptBrush';
import type { SculptLayer } from '../sculpt/SculptMesh';
import { STONE_DEBUG_VIEWS, type StoneDebugView, type StoneStyle } from '../world/stones/StoneLayerShader';
import { DRESSING_CONFIG, GROUND_GROWTH, QUALITY_LEVELS, USUAL_MESH, type QualityLevel } from '../config/dressingConfig';
import { AMBIENCE_CONFIG, PRESET_AMBIENCE } from '../config/ambienceConfig';
import { BACKDROP_SKYLINE, LOOKS_CONFIG } from '../config/looksConfig';
import { INTERFACE_CONFIG } from '../config/interfaceConfig';
import { LAB_CONFIG } from '../config/labConfig';
import {
  DEFAULT_ROCK_TEXTURE_KEY,
  isRockTextureKey,
  ROCK_TEXTURE_CONFIG,
  type RockTextureKey
} from '../config/rockTextureConfig';
import { CRYSTAL_CONFIG } from '../config/crystalConfig';
import { CAVE_CONFIG, CAVE_LOOK, type CaveLook } from '../config/caveConfig';
import { CAVE_KEYS, FORMATION_CONFIG, isCaveId, isFormationId, type FormationControls } from '../config/formationConfig';
import { normalizeStages } from '../library/StoneAssetRecipe';
import { isMaterialKey, type OwnMaterial } from '../config/materialConfig';
import { normalizeMaterial, type MaterialSettings } from '../mining/MaterialSettings';
import { checkMaterial } from '../mining/OwnMaterials';
import { normalizeCarves } from '../world/stones/carve/Carve';
import { normalizeFormationDamage } from '../mining/cliffs/damage';
import type { FormationDamage } from '../mining/cliffs/MinedFormation';
import { normalizeRockSource, type RockSource } from '../stones/RockSource';
import { normalizeLevels, type LevelSpec } from '../stones/DetailLevels';
import { normalizeSplats, type SplatSettings } from '../splatting/SplatSettings';
import { normalizeSnow, type SnowSettings } from '../snow/SnowSettings';
import { normalizePaths, type PathSettings } from '../settlement/PathSettings';
import { normalizeScene, type SceneSettings } from '../stones/SceneSize';
import { savedStoneForm, type StoneFormId } from '../stones/StoneForm';
import { STONE_PALETTES, type StonePaletteKey } from '../world/stones/StonePalette';
import {
  createDefaultStages,
  STONE_STAGE_ORDER,
  type StoneStage,
  type StoneStageKind
} from '../stones/StoneStages';

export type LabMode = 'single' | 'cluster' | 'field' | 'walk';

export type EnvironmentPreset = 'meadow' | 'overcast' | 'studio' | 'gallery' | 'cold' | 'golden' | 'frost' | 'winter';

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
  /** Haze that gathers near the ground and takes the sun's colour; 0 is off. */
  air: number;
  /** Clear distance before that haze, in scene radii. */
  airStart: number;
  airGround: number;
  airGlow: number;
  /** Dust between the rocks, which parts near from far; 0 is off. */
  veil: number;
  /** Clear distance before it, in scene radii. */
  veilStart: number;
  /** How much of it settles near the ground. */
  veilGround: number;
  /** Sunlit edges, sunlight scattered into shadow, and light off the ground; 0 is off. */
  rim: number;
  scatter: number;
  bounce: number;
  /** Height in metres up to which a ridge out of the picture shades the scene; 0 is off. */
  shade: number;
  /** Radius of the sun in a painted sky, in degrees. */
  sunDisc: number;
  sunGlow: number;
  skylineHeight: number;
  /** Night lights of a painted sky; 0 is off. */
  stars: number;
  aurora: number;
  auroraHue: number;
}

/** Flakes or dust in the air; an amount of 0 leaves it clear. */
export interface WeatherSettings {
  kind: string;
  amount: number;
  size: number;
  speed: number;
  /** Strength; the floor sets where it comes from. */
  wind: number;
  sway: number;
  /** Snow dust the wind takes off crests and open ground. */
  powder: number;
  /** Loose sand or snow that runs off ledges. */
  falls: number;
}

/** Effects on the finished picture. */
export interface PostSettings {
  bloom: number;
  bloomThreshold: number;
  bloomSpread: number;
  shafts: number;
  shaftLength: number;
  blur: number;
  /** Sharpest distance, as a multiple of the distance to the subject. */
  focus: number;
  focusRange: number;
  contrast: number;
  saturation: number;
  temperature: number;
  shadowTint: number;
  shadowHue: number;
  highlightTint: number;
  highlightHue: number;
  vignette: number;
  aberration: number;
  grain: number;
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
  /** Land on the horizon of a painted sky, or `backdrop` for the one it comes with. */
  skyline: string;
  debugView: StoneDebugView;
  sky: string;
  /** How much fine detail to draw. */
  quality: QualityLevel;
  /** Density of the meshes of rock and snow, by a key of `meshes` in config/dressing.yaml. */
  mesh: string;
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
  /** What the rocks are made of, and the detail pieces chosen for them. */
  source: Mutable<RockSource>;
  /** What the rocks are made of or bear as ore; null for plain rock. */
  material: Mutable<MaterialSettings> | null;
  /** Materials of the project's own, to choose from beside the built-in ones. */
  materials: OwnMaterial[];
  /** What was mined out of the formation, and the formation it belongs to; another one starts whole. */
  mined: { readonly key: string; readonly damage: FormationDamage } | null;
  /** Size of a composed scene as a multiple of the authored one. */
  scene: Mutable<SceneSettings>;
  /** Trails up a formation, and the homes beside them. */
  paths: Mutable<PathSettings>;
  /** Levels of detail that exports and games get, nearest first. */
  levels: LevelSpec[];
  surface: SurfaceSettings;
  floor: Mutable<FloorSettings>;
  /** How the snow looks and what has walked through it. */
  snow: Mutable<SnowSettings>;
  light: LightSettings;
  /** Ambience last picked, or `preset` for the preset's own. */
  ambience: string;
  weather: WeatherSettings;
  post: PostSettings;
  /** Look and light of an ice cave; other scenes ignore it. */
  cave: Mutable<CaveLook>;
  sculpt: SculptSettings;
  brush: BrushSettings;
  sculptLayer: SculptLayer | null;
  walk: WalkSettings;
  arena: { place: WalkPlace };
  /** Whether the scene is drawn by its shader or as splats, and the file of splats in its place. */
  splats: Mutable<SplatSettings>;
}

type Mutable<T> = { -readonly [Key in keyof T]: T[Key] };
type RangeTable = 'stone' | 'cluster' | 'formation' | 'field' | 'floor' | 'light' | 'weather' | 'post' | 'cave' | 'sculpt' | 'walk';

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
    source: normalizeRockSource({}),
    material: null,
    materials: [],
    mined: null,
    scene: normalizeScene({}),
    paths: normalizePaths({}),
    levels: normalizeLevels(undefined),
    surface: { style: 'realistic', debugView: 'none', sky: 'sky', backdrop: 'sky', skyline: BACKDROP_SKYLINE, quality: 'auto', mesh: USUAL_MESH, figure: true },
    floor: { key: 'grass', apron: 'soil', growth: GROUND_GROWTH, ...tableDefaults<Omit<FloorSettings, 'key' | 'apron' | 'growth'>>('floor') },
    snow: normalizeSnow({}),
    light: tableDefaults<LightSettings>('light'),
    ambience: PRESET_AMBIENCE,
    weather: { ...tableDefaults<Omit<WeatherSettings, 'kind'>>('weather'), kind: 'square' },
    post: tableDefaults<PostSettings>('post'),
    cave: { ...CAVE_LOOK },
    sculpt: { active: false, tool: 'mass', symmetry: false },
    brush: tableDefaults<BrushSettings>('sculpt'),
    sculptLayer: null,
    walk: tableDefaults<WalkSettings>('walk'),
    arena: { place: 'course' },
    splats: normalizeSplats({})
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
    base.floor.growth = choice(
      raw.floor.growth,
      { ...DRESSING_CONFIG.growths, [GROUND_GROWTH]: true },
      base.floor.growth
    );
  }
  base.ambience = choice(
    raw.ambience,
    { ...AMBIENCE_CONFIG.ambiences, [PRESET_AMBIENCE]: true },
    base.ambience
  );
  if (isRecord(raw.weather)) {
    base.weather.kind = choice(raw.weather.kind, AMBIENCE_CONFIG.weather.kinds, base.weather.kind);
  }
  if (isRecord(raw.surface)) {
    base.surface = {
      style: choice(raw.surface.style, LOOKS_CONFIG.looks, base.surface.style),
      backdrop: choice(raw.surface.backdrop, LOOKS_CONFIG.backdrops, base.surface.backdrop),
      skyline: choice(
        raw.surface.skyline,
        { ...LOOKS_CONFIG.skylines, [BACKDROP_SKYLINE]: true },
        base.surface.skyline
      ),
      debugView: choice(raw.surface.debugView, byId(STONE_DEBUG_VIEWS), base.surface.debugView),
      sky: choice(raw.surface.sky, skies, base.surface.sky),
      quality: choice(
        raw.surface.quality,
        Object.fromEntries(QUALITY_LEVELS.map((level) => [level, true])),
        base.surface.quality
      ),
      mesh: choice(raw.surface.mesh, DRESSING_CONFIG.meshes, base.surface.mesh),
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

/** Controls that came after the first saved damage: at their usual value they leave a key as it was. */
const LATER_KEYS = [
  'snowTidy', 'snowBank', 'caveRock', 'caveCrystals', 'caveCrystalSize', 'caveCrystalRoof', 'caveCrystalMix', 'caveCoat', 'caveBeams',
  'cavePillarRibs', 'caveSockets', 'caveFolds', 'caveDrips', 'caveArches', 'caveCrystalGirth', 'caveRoute', 'caveLamps', 'caveLampMix', 'terraces', 'gullies', 'benches'
] as const satisfies readonly (keyof FormationControls)[];

/** Tells formations apart that a damage would fit differently. */
export function minedKey({ archetype, seed, formation, paths, scene, source, floor }: ProjectState): string {
  const { lights, villagers, snowed, thaw, aged, ...rest } = paths;
  void [lights, villagers, aged];
  const laid = { ...rest, ...(snowed > 0 && { snowed }), ...(thaw > 0 && { thaw }) };
  const { detail, ...shape } = formation;
  void detail;
  const usual = isFormationId(archetype) ? FORMATION_CONFIG.kinds[archetype].defaults : undefined;
  LATER_KEYS.filter((key) => usual === undefined || shape[key] === usual[key]).forEach((key) => Reflect.deleteProperty(shape, key));
  if (!isCaveId(archetype)) {
    // Keys of formations that were mined before there were caves stay valid.
    CAVE_KEYS.forEach((key) => Reflect.deleteProperty(shape, key));
  }
  return JSON.stringify([archetype, seed, shape, paths.count > 0 && [laid, floor.key], scene, source.kind]);
}

function normalizeMined(raw: unknown): ProjectState['mined'] {
  const damage = isRecord(raw) ? normalizeFormationDamage(raw.damage) : null;
  return isRecord(raw) && typeof raw.key === 'string' && damage !== null ? { key: raw.key, damage } : null;
}

/** Own materials are listed once each; the one in use carries a copy, which follows the list. */
function normalizeMaterials(base: ProjectState, raw: Record<string, unknown>): void {
  const settings = isRecord(raw.material) ? raw.material : {};
  const listed = Array.isArray(raw.materials) ? raw.materials : [];
  const { ownMaterials } = INTERFACE_CONFIG.limits;
  for (const entry of [...listed, settings.own]) {
    try {
      const material = checkMaterial(entry);
      if (base.materials.length < ownMaterials && base.materials.every(({ key }) => key !== material.key)) {
        base.materials.push(material);
      }
    } catch {
      // A material that cannot be read is left out, like any other setting.
    }
  }
  const key = isRecord(raw.material) ? settings.key : raw.material;
  const own = base.materials.find((material) => material.key === key);
  base.material = isMaterialKey(key) || own !== undefined ? normalizeMaterial({ ...settings, key, own }) : null;
  if (own === undefined && base.material?.own !== undefined) {
    base.material = null;
  }
}

/** Whether a composed scene is on stage, and not a single stone, a field or a walking course. */
export function hasSceneSize({ mode, arena }: ProjectState): boolean {
  return mode === 'cluster' || (mode === 'walk' && arena.place === 'scene');
}

/** Size of what is on stage as a multiple of its design. */
export function stageSize(state: ProjectState): number {
  return hasSceneSize(state) ? state.scene.size : 1;
}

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
  base.archetype = savedStoneForm(raw.archetype) ?? base.archetype;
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
    environment === 'cold' ||
    environment === 'golden' ||
    environment === 'frost' ||
    environment === 'winter' ||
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

  if (isRecord(raw.stages)) {
    base.stages = normalizeStages(raw.stages);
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
  const carves = isFormationId(base.archetype) && !isCaveId(base.archetype) && isRecord(raw.formation) ? normalizeCarves(raw.formation.carves) : [];
  if (carves.length > 0) {
    base.formation.carves = carves;
  }
  normalizeRanges(base.floor, raw.floor, 'floor');
  base.snow = normalizeSnow(raw.snow);
  normalizeRanges(base.light, raw.light, 'light');
  normalizeRanges(base.weather, raw.weather, 'weather');
  normalizeRanges(base.post, raw.post, 'post');
  normalizeRanges(base.cave, raw.cave, 'cave');
  if (isRecord(raw.cave) && typeof raw.cave.sky === 'string' && raw.cave.sky in CAVE_CONFIG.skies) {
    base.cave.sky = raw.cave.sky;
  }
  for (const key of ['crystal', 'second'] as const) {
    const chosen = isRecord(raw.cave) ? raw.cave[key] : undefined;
    if (typeof chosen === 'string' && chosen in CRYSTAL_CONFIG.species) {
      base.cave[key] = chosen;
    }
  }
  normalizeRanges(base.brush, raw.brush, 'sculpt');
  normalizeRanges(base.walk, raw.walk, 'walk');
  normalizeChoices(base, raw);
  base.source = normalizeRockSource(raw.source);
  normalizeMaterials(base, raw);
  base.scene = normalizeScene(raw.scene);
  base.paths = normalizePaths(raw.paths);
  base.mined = normalizeMined(raw.mined);
  base.levels = normalizeLevels(raw.levels);
  base.splats = normalizeSplats(raw.splats);
  if (isRecord(raw.field)) {
    for (const key of Object.keys(base.field) as (keyof FieldSettings)[]) {
      const value = rangedNumberOr(raw.field[key], base.field[key], 'field', key);
      base.field[key] = key === 'seed' ? Math.trunc(value) : value;
    }
  }
  if (base.mined !== null && base.mined.key !== minedKey(base)) {
    base.mined = null;
  }
  return base;
}
