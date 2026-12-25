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

/** Half buried, as a boulder lies that nobody has moved. */
const SUNK = { shape: { params: { embedScale: 3 } } } as const;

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
    tags: ['mining', 'ore', 'metal', 'copper', 'formation', 'scene'],
    archetype: 'cleft-crag',
    paletteKey: 'limestone',
    textureKey: 'crag',
    mode: 'cluster',
    source: { pieces: ['crackedCliff', 'jaggedBoulder', 'splitBlocks', 'squareBlock', 'chunkStone', 'brokenStone'] },
    material: { key: 'copper', amount: 0.75, size: 2.6, thickness: 1.5 },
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
    material: { key: 'crystal', amount: 0.7, size: 2.6, growth: 1.2 },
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
    material: { key: 'iron', amount: 0.62, size: 2.8 },
    light: { azimuth: 312, elevation: 32, sun: 2.1, sky: 1, exposure: 0.85 },
    floor: { ...MEADOW_FLOOR, key: 'dryEarth', apron: 'gravel', cover: 0.5, brightness: 0.55 },
    seed: 6,
    stages: BARE
  },
  {
    id: 'obsidian-field',
    name: 'Obsidian field',
    description: 'Blades of black glass that mirror the evening sky, standing in dark gravel.',
    tags: ['mining', 'glass', 'obsidian', 'precious', 'volcanic', 'carved', 'scene'],
    archetype: 'carved-tooth',
    view: { azimuth: 24, elevation: 9, distance: 8.3, target: [0.15, 1.3, 0.2], fov: 45 },
    paletteKey: 'basalt',
    textureKey: 'basalt',
    mode: 'cluster',
    source: { pieces: ['leaningTooth', 'wedgeStone', 'brokenStone', 'chunkStone'] },
    cluster: { seed: 4, budget: 11, radius: 3.4 },
    material: { key: 'obsidian' },
    ambience: 'amber-evening',
    floor: { ...MEADOW_FLOOR, key: 'gravel', apron: 'gravel', cover: 0, brightness: 0.3 },
    seed: 6,
    valueScale: 0.7,
    stages: BARE
  },
  {
    id: 'blue-ice-block',
    name: 'Blue ice block',
    description: 'A clear block out of a glacier, with bubbles, flaws and old grit frozen in.',
    tags: ['mining', 'ice', 'north', 'snow', 'special'],
    archetype: 'block',
    view: { azimuth: 28, elevation: 8, distance: 2.25, target: [0, 0.52, 0], fov: 45 },
    paletteKey: 'coolBlue',
    textureKey: 'ice',
    material: { key: 'ice' },
    ambience: 'northern-day',
    floor: { key: 'snow', apron: 'snow', relief: 0.4, berm: 0.35, bermWidth: 0.9, blendHeight: 0.12, blendStrength: 1, brightness: 0.85, windBearing: 300, drift: 0.3, crust: 0.4 },
    seed: 2,
    stages: { ...BARE, shape: { params: { heightScale: 1.6, embedScale: 1.5 } }, texture: { enabled: true, params: { strength: 0.3, tint: 0, normalStrength: 0.5, size: 2.4, detail: 0.3 } } }
  },
  {
    id: 'ember-sands',
    name: 'Ember sands',
    description: 'Glittering orange sand grown into crusts and blades on wind-worn sandstone.',
    tags: ['mining', 'ore', 'desert', 'sand', 'special', 'formation', 'scene'],
    archetype: 'mushroom-rocks',
    paletteKey: 'ironSandstone',
    textureKey: 'crag',
    mode: 'cluster',
    source: { pieces: ['layeredFace', 'beddedWall', 'rustBoulder', 'squareBlock', 'longSlab', 'flatStone', 'brokenStone'] },
    material: { key: 'emberSand', amount: 0.85, size: 2.6, thickness: 1.4 },
    ambience: 'desert-noon',
    floor: {
      key: 'sand', apron: 'sand', normalStrength: 0.6, tint: 0.85, tintHue: 24, tintDepth: 0.6, brightness: 0.8, tile: 4, relief: 0.3,
      dunes: 4, duneLength: 45, windBearing: 322, ripples: 0.5, rippleSize: 0.26, drift: 0.5, driftReach: 3,
      berm: 0.2, bermWidth: 1, apronWidth: 1, growth: 'desert', cover: 0.4, blendHeight: 0.3, blendStrength: 0.9
    },
    snow: { kind: 'sand' },
    seed: 9,
    stages: { ...BARE, dust: { enabled: true, params: { amount: 0.35, coverage: 0.35 } } }
  },
  {
    id: 'quarry-granite',
    name: 'Granite boulder',
    description: 'A plain granite boulder: weathered grey outside, pale and grainy where it breaks.',
    tags: ['mining', 'granite', 'common', 'boulder'],
    archetype: 'alpine-erratic-slab',
    view: { azimuth: 26, elevation: 11, distance: 4.4, target: [0.12, 0.5, 0], fov: 45 },
    paletteKey: 'graniteGrey',
    textureKey: 'crag',
    material: { key: 'granite' },
    light: { azimuth: 318, elevation: 38, sun: 1.8, exposure: 0.9 },
    floor: MEADOW_FLOOR,
    seed: 3,
    stages: { ...BARE, ...SUNK, 'moss-lichen': LIGHT_MOSS }
  },
  {
    id: 'quarry-sandstone',
    name: 'Sandstone boulder',
    description: 'A bedded sandstone boulder that comes apart in slabs.',
    tags: ['mining', 'sandstone', 'common', 'boulder'],
    archetype: 'sandstone-strata-block',
    view: { azimuth: 32, elevation: 11, distance: 4.3, target: [0.15, 0.5, 0], fov: 45 },
    paletteKey: 'dryTan',
    textureKey: 'crag',
    material: { key: 'sandstone' },
    light: { azimuth: 318, elevation: 38, sun: 1.8, exposure: 0.9 },
    floor: { ...MEADOW_FLOOR, key: 'dryEarth', apron: 'dryEarth', cover: 0.5 },
    seed: 5,
    stages: { ...BARE, ...SUNK }
  }
];
