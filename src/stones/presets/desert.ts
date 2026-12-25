import type { StonePreset } from '../presets';

/** Dusty sandstone: bedding comes from the mesh, so the shader adds only grain, streaks and sand. */
const DESERT_STAGES: StonePreset['stages'] = {
  texture: { enabled: true, params: { strength: 0.32, tint: 0, normalStrength: 1, size: 3, detail: 0.7 } },
  patina: {
    enabled: true,
    params: { stain: 0.14, iron: 0.15, streaks: 0.5, crust: 0, cavity: 0.7, zones: 0, grit: 0.35, cracks: 0.25, scale: 2.4 }
  },
  dust: { enabled: true, params: { amount: 0.45, coverage: 0.45 } },
  'moss-lichen': { enabled: false }
};

const DESERT_FLOOR = {
  key: 'sand', apron: 'sand', normalStrength: 0.6, tint: 0.85, tintHue: 22, tintDepth: 0.75, brightness: 0.8, tile: 4, relief: 0.3,
  dunes: 6, duneLength: 55, windBearing: 322, ripples: 0.5, rippleSize: 0.26, drift: 1.1, driftReach: 6,
  berm: 0.2, bermWidth: 2, apronWidth: 2, growth: 'desert', cover: 0.6, blendHeight: 0.5, blendStrength: 0.9
} as const satisfies StonePreset['floor'];

/** Bedded faces with worn blocks at their feet. */
const BEDDED_KIT = {
  pieces: ['layeredFace', 'beddedWall', 'rustBoulder', 'squareBlock', 'longSlab', 'wedgeStone', 'flatStone', 'brokenStone']
} as const satisfies StonePreset['source'];

/** The same beds broken by upright joints. */
const JOINTED_KIT = { pieces: ['crackedCliff', ...BEDDED_KIT.pieces] } as const satisfies StonePreset['source'];

const NOON = {
  ambience: 'desert-noon'
} as const satisfies Partial<StonePreset>;

const STORM = {
  ambience: 'dust-storm',
  snow: { kind: 'sand', streaming: 0.9 },
  floor: { ...DESERT_FLOOR, brightness: 0.6, tintHue: 16, tintDepth: 0.85 }
} as const satisfies Partial<StonePreset>;

const DESERT_BASE = {
  paletteKey: 'ironSandstone',
  textureKey: 'crag',
  mode: 'cluster',
  sky: 'sky',
  floor: DESERT_FLOOR,
  snow: { kind: 'sand' },
  stages: DESERT_STAGES,
  source: BEDDED_KIT
} as const satisfies Partial<StonePreset>;

export const DESERT_PRESETS: readonly StonePreset[] = [
  {
    ...DESERT_BASE,
    ...NOON,
    id: 'red-basin',
    name: 'Red basin',
    description: 'A leaning spire over stepped sandstone shelves, eaten back bed by bed.',
    tags: ['formation', 'desert', 'sandstone', 'spire', 'scene'],
    archetype: 'red-basin',
    seed: 7
  },
  {
    ...DESERT_BASE,
    ...STORM,
    id: 'desert-pillars',
    name: 'Desert pillars',
    description: 'Tall bedded pillars standing apart in the sand, one with a balanced head.',
    tags: ['formation', 'desert', 'sandstone', 'pillars', 'scene'],
    archetype: 'desert-pillars',
    seed: 11
  },
  {
    ...DESERT_BASE,
    ...NOON,
    id: 'wind-arches',
    name: 'Wind arches',
    description: 'A bedded sandstone roof carried on thick legs over blown sand.',
    tags: ['formation', 'desert', 'sandstone', 'arch', 'scene'],
    archetype: 'wind-arches',
    seed: 5
  },
  {
    ...DESERT_BASE,
    ...NOON,
    id: 'canyon-wall',
    name: 'Canyon wall',
    description: 'Fluted, bedded buttresses with a pierced fin running out into the sand.',
    tags: ['formation', 'desert', 'sandstone', 'cliff', 'arch', 'scene'],
    archetype: 'canyon-wall',
    seed: 3,
    source: JOINTED_KIT
  },
  {
    ...DESERT_BASE,
    ...NOON,
    floor: { ...DESERT_FLOOR, drift: 0.65, driftReach: 4 },
    id: 'mushroom-rocks',
    name: 'Mushroom rocks',
    description: 'Hard caps balanced on necks that blown sand has worn thin.',
    tags: ['formation', 'desert', 'sandstone', 'mushroom', 'scene'],
    archetype: 'mushroom-rocks',
    seed: 9
  }
];
