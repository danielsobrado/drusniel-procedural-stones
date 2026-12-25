import type { FormationControls, FormationView } from '../config/formationConfig';
import type { CaveLook } from '../config/caveConfig';
import type { RockTextureKey } from '../config/rockTextureConfig';
import type { StoneStyle } from '../world/stones/StoneStyle';
import type { StoneFormId } from './StoneForm';
import type { StonePaletteKey } from '../world/stones/StonePalette';
import type { LevelSpec } from './DetailLevels';
import type { MaterialSettings } from '../mining/MaterialSettings';
import type { SceneSettings } from './SceneSize';
import type { SnowSettings } from '../snow/SnowSettings';
import type { PathSettings } from '../settlement/PathSettings';
import type { RockSource } from './RockSource';
import type { StoneStageKind } from './StoneStages';
import { DESERT_PRESETS } from './presets/desert';
import { MINING_PRESETS } from './presets/mining';
import { CAVE_PRESETS } from './presets/caves';
import { HAMLET_PRESETS } from './presets/hamlets';
import { SNOW_COVER_PRESETS, SNOW_PRESETS } from './presets/snow';
import { WORLD_PRESETS } from './presets/worlds';

export interface StonePresetStageOverride {
  readonly enabled?: boolean;
  readonly params?: Record<string, number>;
}

export interface StonePreset {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly tags: readonly string[];
  readonly archetype: StoneFormId;
  readonly paletteKey: StonePaletteKey;
  readonly seed: number;
  readonly valueScale?: number;
  readonly textureKey?: RockTextureKey;
  /** Floor surfaces the Lab shows the stone on. */
  readonly floor?: Readonly<Record<string, string | number>>;
  /** Kind of snow and what has gone through it; the plain cover when absent. */
  readonly snow?: Readonly<Partial<SnowSettings>>;
  readonly look?: StoneStyle;
  readonly backdrop?: string;
  /** Land on the horizon; the backdrop's own when absent. */
  readonly skyline?: string;
  readonly environment?: 'meadow' | 'overcast' | 'studio' | 'gallery' | 'cold' | 'golden' | 'frost' | 'winter';
  /** Sky map behind and over the stone. */
  readonly sky?: string;
  /** Named sky, light, weather and picture effects; whatever else the preset sets goes on top. */
  readonly ambience?: string;
  /** Sun, fill and exposure; anything left out returns to its default. */
  readonly light?: Readonly<Record<string, number>>;
  /** Overrides of a formation's own values. */
  readonly formation?: Readonly<Partial<FormationControls>>;
  /** Look of the ice of a cave, where it differs from the usual. */
  readonly cave?: Readonly<Partial<Omit<CaveLook, 'sky' | 'lamp'>>>;
  /** Material of the rock, with settings that differ from the usual; plain rock when absent. */
  readonly material?: Readonly<Partial<MaterialSettings>>;
  /** Trails and homes; none when absent. */
  readonly paths?: Readonly<Partial<PathSettings>>;
  /** Composed camera, instead of the one that suits its kind. */
  readonly view?: FormationView;
  readonly mode?: 'single' | 'cluster';
  readonly cluster?: Readonly<Record<string, number>>;
  readonly stages?: Partial<Record<StoneStageKind, StonePresetStageOverride>>;
  /** Detail pieces, and how they are laid, when the rock is built from scans. */
  readonly source?: Readonly<Partial<RockSource>>;
  /** Size of the scene; as designed when absent. */
  readonly scene?: SceneSettings;
  /** Levels of detail; the usual ones when absent. */
  readonly levels?: readonly LevelSpec[];
}

/** Formations carry their own moss mask, so the shader's colonies stay in the background. */
const FORMATION_STAGES: StonePreset['stages'] = {
  texture: { enabled: true, params: { strength: 0.24, tint: 0.08, normalStrength: 0.45, size: 2.6 } },
  'moss-lichen': {
    enabled: true,
    params: { moss: 0.85, mossCoverage: 0, lichen: 0, thickness: 0.02, patchiness: 0.8, patchSize: 0.9, freshness: 0, brightness: 1.1 }
  },
  patina: { params: { crust: 0.05, stain: 0.2, streaks: 0.8, grit: 0.2, cracks: 0.1, cavity: 0.7 } },
  grain: { enabled: true, params: { growthDetail: 0.25 } }
};

/** Upright cliffs clad as if their joints were closed, with whole blocks at the foot. */
const JOINTED_CLIFF = {
  pieces: ['crackedCliff', 'seaCliff', 'blockWall', 'squareBlock', 'splitBlocks', 'wedgeStone', 'flatStone'],
  bridge: 0.7
} as const satisfies StonePreset['source'];

/** Whole blocks for painted looks, which the patchy colour of a scan would spoil. */
const SMOOTH_BLOCKS = {
  pieces: ['squareBlock', 'rustBoulder', 'splitBlocks', 'longSlab'], colour: 0.1
} as const satisfies StonePreset['source'];

export const STONE_PRESETS: readonly StonePreset[] = [
  {
    id: 'cracked-collection',
    name: 'Cracked rock collection',
    description: 'Hand-painted heroes, boulders and pebbles laid out by size.',
    tags: ['carved', 'painted', 'cracks', 'scene'],
    archetype: 'carved-monolith',
    paletteKey: 'chalk',
    look: 'painted',
    backdrop: 'teal',
    mode: 'cluster',
    source: SMOOTH_BLOCKS,
    cluster: { seed: 21, budget: 24, radius: 6, aspect: 0.85, tiers: 4, tierRatio: 0.52, spacing: 0.05 },
    environment: 'gallery',
    floor: { key: 'checker', apron: 'checker', relief: 0, berm: 0, variation: 0, tile: 5, occlusion: 1 },
    light: { azimuth: 306, elevation: 44 },
    seed: 21,
    valueScale: 0.84,
    stages: {
      shape: { params: { embedScale: 1.7 } },
      fissures: {
        params: { count: 5, rings: 0, length: 0.7, branches: 0.85, wander: 0.8, width: 0.011, pits: 0.4 }
      },
      paint: {
        params: { edges: 0.6, gradient: 0.12, warmth: 0.8, brush: 0.15, facets: 0.8, mottle: 0.9, chips: 0.9, scratches: 0.7, breaks: 0.35 }
      }
    }
  },
  {
    id: 'painted-boulder',
    name: 'Painted boulder',
    description: 'One carved boulder with bright edges and forked cracks.',
    tags: ['carved', 'painted', 'cracks', 'boulder'],
    archetype: 'carved-boulder',
    paletteKey: 'chalk',
    look: 'painted',
    backdrop: 'brown',
    mode: 'single',
    source: SMOOTH_BLOCKS,
    environment: 'gallery',
    floor: { key: 'plain', apron: 'plain', relief: 0, berm: 0, variation: 0, brightness: 0.16 },
    seed: 7,
    stages: {
      fissures: { params: { count: 3, rings: 0.3, wander: 0.75, width: 0.01, pits: 0.4 } },
      paint: { params: { edges: 0.55, gradient: 0.25, warmth: 0.6, brush: 0.4, facets: 0.15, mottle: 1, chips: 1 } }
    }
  },
  {
    id: 'split-columns',
    name: 'Split columns',
    description: 'Upright blocks parted by joints, with broken pieces around them.',
    tags: ['carved', 'blocks', 'columns', 'walkable', 'scene'],
    archetype: 'carved-column',
    paletteKey: 'limestone',
    valueScale: 0.88,
    look: 'painted',
    backdrop: 'charcoal',
    mode: 'cluster',
    source: SMOOTH_BLOCKS,
    cluster: { seed: 9, budget: 16, radius: 8.5, aspect: 0.65, tiers: 4, tierRatio: 0.45, spacing: 0.6 },
    environment: 'gallery',
    floor: { key: 'plain', apron: 'plain', relief: 0, berm: 0, variation: 0, brightness: 0.1 },
    light: { azimuth: 306, elevation: 42, ambient: 1.7, sky: 1 },
    seed: 9,
    stages: {
      fissures: { params: { count: 1, rings: 0.1, wander: 0.5, width: 0.008, pits: 0.2 } },
      paint: {
        params: { edges: 0.45, gradient: 0.2, warmth: 0.4, brush: 0.2, facets: 0.6, mottle: 1, chips: 0.8, scratches: 0.7, breaks: 0.85, tooling: 0.8 }
      }
    }
  },
  {
    id: 'blue-rock-pile',
    name: 'Blue rock pile',
    description: 'Merged cool-toned masses on pale ground.',
    tags: ['carved', 'painted', 'scene'],
    archetype: 'carved-pile',
    paletteKey: 'coolBlue',
    look: 'stylised',
    backdrop: 'ice',
    environment: 'gallery',
    mode: 'cluster',
    source: SMOOTH_BLOCKS,
    cluster: { seed: 24, budget: 14, radius: 6, aspect: 0.9, tiers: 4, tierRatio: 0.6, spacing: 0.05 },
    floor: { key: 'plain', apron: 'plain', relief: 0, berm: 0, variation: 0, brightness: 1.5, occlusion: 0.9 },
    seed: 9,
    stages: {
      'moss-lichen': { enabled: false },
      fissures: { enabled: true, params: { count: 1, rings: 0.2, width: 0.008, pits: 0.1 } },
      paint: { params: { edges: 0.4, mottle: 0.8, chips: 0.6, scratches: 0.3 } }
    }
  },
  {
    id: 'dusk-trio',
    name: 'Dusk trio',
    description: 'Three close boulders lit in jade and gold.',
    tags: ['carved', 'painted', 'scene'],
    archetype: 'carved-boulder',
    paletteKey: 'jadeDusk',
    look: 'painted',
    backdrop: 'charcoal',
    mode: 'cluster',
    source: SMOOTH_BLOCKS,
    cluster: { seed: 2, budget: 4, radius: 6, aspect: 1, tiers: 3, tierRatio: 0.62, spacing: -0.12 },
    environment: 'gallery',
    floor: { key: 'plain', apron: 'plain', relief: 0, berm: 0, variation: 0, brightness: 0.09 },
    light: { azimuth: 62, elevation: 38, ambient: 1.4 },
    seed: 2,
    stages: {
      fissures: { params: { count: 1, rings: 0, width: 0.008, pits: 0.3 } },
      paint: { params: { edges: 0.2, gradient: 0.6, mottle: 1.1, chips: 0.55, breaks: 1, scratches: 0.5 } }
    }
  },
  {
    id: 'walkable-terrace',
    name: 'Walkable terrace',
    description: 'Stacked levels with broad flat tops made for climbing.',
    tags: ['carved', 'levels', 'walkable'],
    archetype: 'carved-terrace',
    paletteKey: 'chalk',
    look: 'stylised',
    backdrop: 'sky',
    mode: 'single',
    floor: { key: 'grass', apron: 'grass' },
    seed: 2,
    stages: {
      shape: { params: { embedScale: 1.6 } },
      paint: { params: { mottle: 0.5, chips: 0.6, scratches: 0.4 } }
    }
  },
  {
    id: 'hero-cliff',
    name: 'Hero cliff',
    description: 'Fluted columns over mossy ledges and cracked paving at sunset.',
    tags: ['formation', 'cliff', 'moss', 'walkable', 'scene'],
    archetype: 'hero-cliff',
    paletteKey: 'weatheredTaupe',
    textureKey: 'crag',
    mode: 'cluster',
    source: { ...JOINTED_CLIFF, size: 1.4 },
    sky: 'sky',
    backdrop: 'dusk',
    valueScale: 0.85,
    light: { azimuth: 306, elevation: 36, sun: 1.6, ambient: 1.2, sky: 1, exposure: 0.86 },
    floor: { key: 'gravel', apron: 'gravel', relief: 0, berm: 0.03, brightness: 0.4, blendHeight: 0.07 },
    seed: 34,
    stages: FORMATION_STAGES
  },
  {
    id: 'spire-group',
    name: 'Spire group',
    description: 'Tall tapering pinnacles on a broken base.',
    tags: ['formation', 'spire', 'scene'],
    archetype: 'spire-group',
    paletteKey: 'graniteGrey',
    textureKey: 'basalt',
    mode: 'cluster',
    sky: 'sky',
    valueScale: 0.62,
    backdrop: 'haze',
    light: { azimuth: 62, elevation: 30, sun: 1.5, sky: 0.8 },
    floor: { key: 'grass', apron: 'gravel', relief: 0.5, berm: 0.6, bermWidth: 2, apronWidth: 1.6, blendHeight: 0.6, blendStrength: 0.9, brightness: 0.5 },
    seed: 12,
    stages: FORMATION_STAGES
  },
  {
    id: 'basalt-columns',
    name: 'Basalt columns',
    description: 'Packed polygonal columns broken off at stepped heights.',
    tags: ['formation', 'columns', 'basalt', 'walkable', 'scene'],
    archetype: 'basalt-columns',
    paletteKey: 'basalt',
    textureKey: 'basalt',
    mode: 'cluster',
    source: { pieces: ['blockWall', 'seaCliff', 'squareBlock', 'splitBlocks', 'chunkStone'], bridge: 1.1 },
    backdrop: 'haze',
    light: { azimuth: 304, elevation: 34, sun: 1.9, ambient: 1.4, sky: 0.9 },
    floor: { key: 'gravel', apron: 'gravel', relief: 0, brightness: 0.35, blendHeight: 0.07 },
    seed: 7,
    stages: FORMATION_STAGES
  },
  {
    id: 'mossy-ledges',
    name: 'Mossy ledges',
    description: 'Low walkable terraces with thick moss on every top.',
    tags: ['formation', 'levels', 'moss', 'walkable', 'scene'],
    archetype: 'mossy-ledges',
    paletteKey: 'weatheredTaupe',
    textureKey: 'crag',
    mode: 'cluster',
    source: { ...JOINTED_CLIFF, size: 1.4 },
    backdrop: 'charcoal',
    light: { azimuth: 306, elevation: 42 },
    floor: { key: 'gravel', apron: 'gravel', relief: 0, brightness: 0.3, blendHeight: 0.07 },
    seed: 4,
    stages: FORMATION_STAGES
  },
  {
    id: 'alpine-granite-block',
    name: 'Alpine granite block',
    description: 'Cleaved granite with stepped shelves and lichen on the crown.',
    tags: ['alpine', 'granite', 'fractured'],
    archetype: 'alpine-granite-block',
    paletteKey: 'alpineSlate',
    textureKey: 'basalt',
    floor: { key: 'grass', apron: 'grass', berm: 0.2, bermWidth: 0.5 },
    seed: 0,
    valueScale: 1.12,
    light: { azimuth: 318, elevation: 38 },
    stages: {
      shape: { params: { embedScale: 2 } },
      texture: { enabled: true, params: { strength: 1.1, normalStrength: 1.5, detail: 0.8 } },
      'moss-lichen': {
        enabled: true,
        params: { moss: 0.5, mossCoverage: 0.35, lichen: 0.75, thickness: 0.022, freshness: 0.45, patchiness: 1 }
      }
    }
  },
  {
    id: 'frost-massif',
    name: 'Frost massif',
    description: 'Frost-shattered mass, deeply cracked and bare.',
    tags: ['alpine', 'fractured', 'anchor'],
    archetype: 'crag-massif',
    paletteKey: 'alpineSlate',
    textureKey: 'basalt',
    floor: { key: 'gravel', apron: 'snow' },
    seed: 0,
    stages: {
      texture: { enabled: true },
      'moss-lichen': { enabled: false }
    }
  },
  {
    id: 'sandstone-ledge',
    name: 'Sandstone ledge',
    description: 'Banded canyon ledge with strong bedding.',
    tags: ['sandstone', 'fractured', 'dry'],
    archetype: 'sandstone-strata-block',
    paletteKey: 'sandstone',
    textureKey: 'crag',
    floor: { key: 'sand', apron: 'dryEarth' },
    seed: 0,
    stages: {
      texture: { enabled: true },
      'moss-lichen': { enabled: false }
    }
  },
  {
    id: 'limestone-kopje',
    name: 'Limestone kopje',
    description: 'Soft-edged pale boulder from open grassland.',
    tags: ['limestone', 'fractured', 'meadow'],
    archetype: 'limestone-kopje-block',
    paletteKey: 'limestone',
    textureKey: 'dryBoulder',
    floor: { key: 'dryEarth', apron: 'gravel' },
    seed: 0,
    stages: {
      texture: { enabled: true },
      'moss-lichen': { enabled: true, params: { moss: 0.35, mossCoverage: 0.1, lichen: 0.3 } }
    }
  },
  {
    id: 'mossy-basalt',
    name: 'Mossy basalt',
    description: 'Dark riverbank basalt, wet at the foot and thick with moss.',
    tags: ['basalt', 'fractured', 'moss', 'wet', 'river'],
    archetype: 'basalt-river-boulder',
    paletteKey: 'basalt',
    textureKey: 'caveRock',
    floor: { key: 'moss', apron: 'leafLitter', hills: 0.35, tile: 2, bank: 3, shade: 0.7 },
    sky: 'forest',
    light: { azimuth: 325, elevation: 56, sun: 1.3, sky: 0.35, haze: 0.8 },
    seed: 0,
    stages: {
      texture: { enabled: true },
      'moss-lichen': {
        enabled: true,
        params: { moss: 0.9, mossCoverage: 0.5, lichen: 0.25, thickness: 0.045, freshness: 0.75 }
      },
      wetness: { enabled: true, params: { waterline: 0.12, strength: 0.6 } }
    }
  },
  {
    id: 'moss-blanket',
    name: 'Moss-blanketed boulder',
    description: 'Woodland boulder under a deep feathery moss cap, bare only where it overhangs.',
    tags: ['fractured', 'moss', 'forest', 'boulder'],
    archetype: 'basalt-river-boulder',
    paletteKey: 'sandstone',
    textureKey: 'crag',
    floor: {
      key: 'moss', apron: 'leafLitter', apronWidth: 0, hills: 0.35, tile: 1.6, berm: 0.22, bermWidth: 0.6, relief: 0.6, blendStrength: 0.2, bank: 8, shade: 0.72, wear: 0.45, brightness: 0.6
    },
    sky: 'forest',
    light: { azimuth: 345, elevation: 56, sun: 0.95, sky: 1.7, haze: 0.25, exposure: 1.05 },
    seed: 0,
    valueScale: 1,
    stages: {
      shape: { params: { embedScale: 2.2, heightScale: 1.15 } },
      strata: { params: { depth: 0.2, foot: 0, detail: 22 } },
      indentation: { enabled: false },
      cuts: { params: { depthScale: 1.4 } },
      'fracture-relief': { params: { strength: 0.08 } },
      texture: { enabled: true, params: { normalStrength: 1.4, detail: 0.8 } },
      patina: { enabled: true, params: { stain: 0.7, iron: 0.5 } },
      'moss-lichen': {
        enabled: true,
        params: { moss: 1, ledges: 0, mossCoverage: 0.5, lichen: 0.2, thickness: 0.055, freshness: 0.6, patchiness: 0.25 }
      }
    }
  },
  {
    id: 'moorland-tor',
    name: 'Moorland tor',
    description: 'Massive granite dome cut by sheet joints, with a split shoulder, broken blocks and half-buried slabs.',
    tags: ['tor', 'granite', 'formation', 'scene', 'moor'],
    archetype: 'granite-tor',
    paletteKey: 'limestone',
    textureKey: 'crag',
    mode: 'cluster',
    floor: { key: 'grass', apron: 'soil', apronWidth: 0.35, berm: 0.5, bermWidth: 1.2, relief: 0.45, tile: 2.4, blendHeight: 0.8, coverSize: 1, cover: 1, hills: 0, mound: 5, wear: 0.7, brightness: 0.8 },
    light: { azimuth: 322, elevation: 44, sun: 1.6, sky: 1.4, haze: 0.3, exposure: 1.35 },
    seed: 4,
    valueScale: 0.8,
    stages: {
      weathering: { params: { strength: 0.4 } },
      texture: { enabled: true, params: { size: 2.6, tint: 0, strength: 0.7, normalStrength: 0.9, detail: 0.6 } },
      patina: {
        enabled: true,
        params: { stain: 0.3, zones: 0.6, iron: 0, streaks: 0.4, crust: 0.12, cavity: 0.7, grit: 0.55, cracks: 0.35, scale: 3 }
      },
      'moss-lichen': {
        enabled: true,
        params: {
          moss: 0.62, mossCoverage: 0.2, lichen: 0.1, thickness: 0.018, freshness: 0, brightness: 0.52, patchiness: 0.8, patchSize: 4,
          ledges: 0.8, layered: 0.3, rosetteSize: 0.14
        }
      }
    }
  },
  {
    id: 'lichen-garden',
    name: 'Lichen garden',
    description: 'Rust-stained stone crowded with pale rosettes, black crust and ochre dots.',
    tags: ['fractured', 'lichen', 'closeup', 'dry'],
    archetype: 'limestone-kopje-block',
    paletteKey: 'sandstone',
    textureKey: 'dryBoulder',
    floor: { key: 'gravel', apron: 'gravel' },
    seed: 3,
    stages: {
      shape: { params: { embedScale: 1.6 } },
      texture: { enabled: true, params: { size: 1.2, normalStrength: 1.4, detail: 0.9 } },
      patina: { enabled: true, params: { stain: 0.5, iron: 0.9, streaks: 0.2, crust: 0.2 } },
      'moss-lichen': {
        enabled: true,
        params: { moss: 0, mossCoverage: 0, lichen: 1, rosetteSize: 0.17 }
      }
    }
  },
  {
    id: 'umbral-crystal',
    name: "Umbra'kor crystal rock",
    description: 'Dark columnar basalt with glowing veins.',
    tags: ['basalt', 'fractured', 'glow', 'anchor'],
    archetype: 'crag-cleft',
    paletteKey: 'basalt',
    textureKey: 'umbralBasalt',
    floor: { key: 'gravel', apron: 'mud' },
    seed: 31,
    stages: {
      texture: { enabled: true, params: { strength: 0.9, tint: 0.6 } },
      minerals: {
        enabled: true,
        params: { amount: 0.7, scale: 1.3, width: 0.07, hue: 174, saturation: 0.75, lightness: 0.5, glow: 2.6 }
      },
      'moss-lichen': { enabled: false }
    }
  },
  {
    id: 'winter-crag',
    name: 'Winter crag',
    description: 'Slate crag capped with snow, drifts banked in its lee.',
    tags: ['alpine', 'fractured', 'snow', 'anchor'],
    archetype: 'alpine-slate-crag',
    paletteKey: 'alpineSlate',
    textureKey: 'slateCliff',
    floor: { key: 'snow', apron: 'gravel' },
    snow: { kind: 'powder', tone: 0.72, tracks: 'paws', trackDepth: 0.07, trackBearing: 40, trackAside: 0.5, clumps: 0 },
    seed: 0,
    stages: {
      texture: { enabled: true },
      snow: { enabled: true, params: { amount: 0.75 } },
      'moss-lichen': { enabled: false }
    }
  },
  {
    id: 'quartz-granite',
    name: 'Quartz-veined granite',
    description: 'Speckled granite crossed by pale quartz.',
    tags: ['granite', 'fractured', 'veins'],
    archetype: 'crag-stratified',
    paletteKey: 'graniteGrey',
    textureKey: 'granite',
    floor: { key: 'needleLitter', apron: 'moss' },
    seed: 12,
    stages: {
      texture: { enabled: true, params: { size: 1.6, tint: 0.7 } },
      minerals: { enabled: true, params: { amount: 0.55, scale: 1, width: 0.06 } }
    }
  },
  {
    id: 'meadow-boulder',
    name: 'Meadow boulder',
    description: 'Weathered sage-toned boulder with a broad tilted crown.',
    tags: ['boulder', 'meadow', 'mossy'],
    archetype: 'boulder',
    paletteKey: 'meadowSage',
    seed: 5,
    stages: {
      'moss-lichen': { enabled: true, params: { moss: 0.55, mossCoverage: 0.3, lichen: 0 } }
    }
  },
  {
    id: 'mossy-river-boulder',
    name: 'Mossy river boulder',
    description: 'Deep moss and a wet waterline, as if pulled from a stream.',
    tags: ['boulder', 'moss', 'wet', 'river'],
    archetype: 'boulder',
    paletteKey: 'mossy',
    seed: 913,
    stages: {
      'moss-lichen': { enabled: true, params: { moss: 0.85, mossCoverage: 0.55, lichen: 0.1 } },
      wetness: { enabled: true, params: { waterline: 0.38, strength: 1 } }
    }
  },
  {
    id: 'granite-shard',
    name: 'Granite shard',
    description: 'Sharp leaning splinter of cold grey granite.',
    tags: ['shard', 'granite', 'sharp'],
    archetype: 'shard',
    paletteKey: 'graniteGrey',
    seed: 274,
    stages: {
      'moss-lichen': { enabled: true, params: { moss: 0.1, mossCoverage: 0, lichen: 0.35 } },
      weathering: { enabled: true, params: { strength: 0.7, edgeWearScale: 1.2, bias: -0.1 } }
    }
  },
  {
    id: 'desert-slab',
    name: 'Desert slab',
    description: 'Low tan slab, dry and dusted, with strong bedding seams.',
    tags: ['slab', 'steppe', 'dry'],
    archetype: 'slab',
    paletteKey: 'steppeTan',
    seed: 88,
    stages: {
      'moss-lichen': { enabled: false },
      weathering: { enabled: true, params: { strength: 1.35, edgeWearScale: 1, bias: 0.2 } },
      grain: { enabled: true, params: { strength: 0.12, normalStrength: 0.08, size: 2.2, growthDetail: 0.4 } }
    }
  },
  {
    id: 'capstone-outcrop',
    name: 'Capstone outcrop',
    description: 'Wide anchored outcrop with a flat geological cap.',
    tags: ['outcrop', 'capstone', 'anchor'],
    archetype: 'outcrop',
    paletteKey: 'graniteGrey',
    seed: 421,
    stages: {
      shape: { params: { heightScale: 0.9, depthScale: 1.25, taperScale: 1, topScale: 1.15, topTiltScale: 0.8, leanScale: 1, embedScale: 1.3 } },
      'moss-lichen': { enabled: true, params: { moss: 0.35, mossCoverage: 0.2, lichen: 0.2 } }
    }
  },
  {
    id: 'garden-pebble',
    name: 'Garden pebble',
    description: 'Small rounded pebble, softly jittered and lightly worn.',
    tags: ['pebble', 'small', 'smooth'],
    archetype: 'pebble',
    paletteKey: 'meadowSage',
    seed: 12,
    stages: {
      cuts: { enabled: false },
      indentation: { enabled: false },
      weathering: { enabled: true, params: { strength: 0.5, edgeWearScale: 0.6, bias: 0 } },
      'moss-lichen': { enabled: true, params: { moss: 0.25, mossCoverage: 0.1, lichen: 0 } }
    }
  },
  {
    id: 'quarry-block',
    name: 'Quarry block',
    description: 'Blocky cut mass with fresh fracture planes and chips.',
    tags: ['block', 'cut', 'masonry'],
    archetype: 'block',
    paletteKey: 'steppeTan',
    seed: 733,
    stages: {
      cuts: { enabled: true, params: { extraCuts: 1, depthScale: 1.3 } },
      chips: { enabled: true, params: { extraChips: 2, depthScale: 1.4 } },
      'moss-lichen': { enabled: false },
      weathering: { enabled: true, params: { strength: 0.4, edgeWearScale: 1.5, bias: -0.25 } }
    }
  },
  {
    id: 'lichen-block',
    name: 'Lichen block',
    description: 'Old block crusted with pale lichen colonies.',
    tags: ['block', 'lichen', 'old'],
    archetype: 'block',
    paletteKey: 'graniteGrey',
    seed: 156,
    stages: {
      'moss-lichen': { enabled: true, params: { moss: 0.1, mossCoverage: 0, lichen: 0.7 } },
      weathering: { enabled: true, params: { strength: 1.5, edgeWearScale: 1, bias: 0.3 } }
    }
  },
  ...DESERT_PRESETS,
  ...MINING_PRESETS,
  ...WORLD_PRESETS,
  ...SNOW_COVER_PRESETS,
  ...SNOW_PRESETS,
  ...HAMLET_PRESETS,
  ...CAVE_PRESETS
];
