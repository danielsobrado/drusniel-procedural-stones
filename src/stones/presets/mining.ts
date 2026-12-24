import type { StonePreset } from '../presets';

/** Bare rock with an even age: the ore is the ornament. */
const BARE: StonePreset['stages'] = {
  texture: { enabled: true, params: { strength: 0.7, tint: 0.1, normalStrength: 1, size: 2.6, detail: 0.7 } },
  patina: {
    enabled: true,
    params: { stain: 0.3, iron: 0.05, streaks: 0.5, crust: 0.08, cavity: 0.8, zones: 0, grit: 0.45, cracks: 0.3, scale: 2.2 }
  },
  'moss-lichen': { enabled: false }
};

const LIGHT_MOSS = {
  enabled: true,
  params: { moss: 0.4, mossCoverage: 0.1, lichen: 0.12, thickness: 0.018, freshness: 0.3, brightness: 0.6, patchiness: 1, patchSize: 1.4 }
} as const;

const MEADOW_FLOOR = {
  key: 'grass', apron: 'soil', apronWidth: 0.5, relief: 0.4, berm: 0.25, bermWidth: 0.8, blendHeight: 0.25, brightness: 0.6, cover: 0.9, wear: 0.6
} as const satisfies StonePreset['floor'];

/** Places to dig: each shows from afar what lies inside. */
export const MINING_PRESETS: readonly StonePreset[] = [
  {
    id: 'copper-outcrop',
    name: 'Copper outcrop',
    description: 'Pale limestone split by copper: green where rain has reached it, bright metal inside.',
    tags: ['mining', 'ore', 'metal', 'copper', 'fractured', 'scene'],
    archetype: 'limestone-kopje-block',
    paletteKey: 'limestone',
    textureKey: 'crag',
    mode: 'cluster',
    cluster: { seed: 5, budget: 9, radius: 2.6 },
    material: { key: 'copper', amount: 0.75, thickness: 1.3 },
    light: { azimuth: 318, elevation: 36, sun: 2, sky: 1.1, exposure: 0.9 },
    floor: MEADOW_FLOOR,
    seed: 3,
    stages: { ...BARE, 'moss-lichen': LIGHT_MOSS }
  },
  {
    id: 'crystal-hollow',
    name: 'Crystal hollow',
    description: 'Tall clear crystals crowding out of split granite in the last blue light.',
    tags: ['mining', 'ore', 'crystal', 'precious', 'formation', 'scene'],
    archetype: 'granite-tor',
    paletteKey: 'graniteGrey',
    textureKey: 'crag',
    mode: 'cluster',
    source: { pieces: ['blockWall', 'crackedCliff', 'perchedSlab', 'roundBoulder', 'flatStone', 'wedgeStone'] },
    material: { key: 'crystal', amount: 0.75, size: 1.5, growth: 1.3 },
    ambience: 'blue-hour',
    floor: { ...MEADOW_FLOOR, key: 'gravel', apron: 'gravel', cover: 0.5 },
    seed: 5,
    stages: BARE
  },
  {
    id: 'iron-foot',
    name: 'Iron foot',
    description: 'Banded cliff foot with rust-red iron beds that bleed down the sandstone.',
    tags: ['mining', 'ore', 'metal', 'iron', 'cliff', 'formation', 'scene'],
    archetype: 'leaning-stack',
    paletteKey: 'dryTan',
    textureKey: 'crag',
    mode: 'cluster',
    source: { pieces: ['layeredFace', 'beddedWall', 'longSlab', 'squareBlock', 'flatStone', 'brokenStone'] },
    material: { key: 'iron', amount: 0.8, size: 1.7, thickness: 1.1 },
    light: { azimuth: 312, elevation: 32, sun: 2.1, sky: 1, exposure: 0.85 },
    floor: { ...MEADOW_FLOOR, key: 'dryEarth', apron: 'gravel', cover: 0.5, brightness: 0.55 },
    seed: 6,
    stages: BARE
  },
  {
    id: 'obsidian-field',
    name: 'Obsidian field',
    description: 'Black glass broken into blades that mirror the sky, on a bed of dark gravel.',
    tags: ['mining', 'glass', 'obsidian', 'precious', 'volcanic', 'scene'],
    archetype: 'shard',
    paletteKey: 'basalt',
    textureKey: 'basalt',
    mode: 'cluster',
    cluster: { seed: 9, budget: 14, radius: 3.2, formationChance: 0.4 },
    material: { key: 'obsidian' },
    ambience: 'amber-evening',
    floor: { ...MEADOW_FLOOR, key: 'gravel', apron: 'gravel', cover: 0, brightness: 0.3 },
    seed: 14,
    valueScale: 0.7,
    stages: BARE
  },
  {
    id: 'blue-ice-block',
    name: 'Blue ice block',
    description: 'A clear block out of a glacier, with bubbles, flaws and old grit frozen in.',
    tags: ['mining', 'ice', 'north', 'snow', 'special'],
    archetype: 'crag-massif',
    paletteKey: 'coolBlue',
    textureKey: 'ice',
    material: { key: 'ice' },
    ambience: 'northern-day',
    floor: { key: 'snow', apron: 'snow', relief: 0.4, berm: 0.35, bermWidth: 0.9, blendHeight: 0.25, blendStrength: 1, brightness: 0.85, windBearing: 300, drift: 0.4, crust: 0.4 },
    seed: 2,
    stages: { ...BARE, texture: { enabled: true, params: { strength: 0.3, tint: 0, normalStrength: 0.5, size: 2.4, detail: 0.3 } } }
  },
  {
    id: 'ember-sands',
    name: 'Ember sands',
    description: 'Glittering orange sand grown into crusts and blades on wind-worn sandstone.',
    tags: ['mining', 'ore', 'desert', 'sand', 'special', 'scene'],
    archetype: 'sandstone-strata-block',
    paletteKey: 'ironSandstone',
    textureKey: 'crag',
    mode: 'cluster',
    cluster: { seed: 3, budget: 8, radius: 3 },
    material: { key: 'emberSand', amount: 0.85, thickness: 1.3 },
    ambience: 'desert-noon',
    floor: {
      key: 'sand', apron: 'sand', normalStrength: 0.6, tint: 0.85, tintHue: 24, tintDepth: 0.6, brightness: 0.8, tile: 4, relief: 0.3,
      dunes: 4, duneLength: 45, windBearing: 322, ripples: 0.5, rippleSize: 0.26, drift: 0.5, driftReach: 3,
      berm: 0.2, bermWidth: 1, apronWidth: 1, growth: 'desert', cover: 0.4, blendHeight: 0.3, blendStrength: 0.9
    },
    seed: 4,
    stages: { ...BARE, dust: { enabled: true, params: { amount: 0.35, coverage: 0.35 } } }
  },
  {
    id: 'quarry-granite',
    name: 'Granite boulder',
    description: 'A plain granite boulder: weathered grey outside, pale and grainy where it breaks.',
    tags: ['mining', 'granite', 'common', 'boulder'],
    archetype: 'alpine-erratic-slab',
    paletteKey: 'graniteGrey',
    textureKey: 'crag',
    material: { key: 'granite' },
    light: { azimuth: 318, elevation: 38, sun: 1.8, exposure: 0.9 },
    floor: MEADOW_FLOOR,
    seed: 3,
    stages: { ...BARE, 'moss-lichen': LIGHT_MOSS }
  },
  {
    id: 'quarry-sandstone',
    name: 'Sandstone boulder',
    description: 'A bedded sandstone boulder that comes apart in slabs.',
    tags: ['mining', 'sandstone', 'common', 'boulder'],
    archetype: 'sandstone-strata-block',
    paletteKey: 'dryTan',
    textureKey: 'crag',
    material: { key: 'sandstone' },
    light: { azimuth: 318, elevation: 38, sun: 1.8, exposure: 0.9 },
    floor: { ...MEADOW_FLOOR, key: 'dryEarth', apron: 'dryEarth', cover: 0.5 },
    seed: 5,
    stages: BARE
  }
];
