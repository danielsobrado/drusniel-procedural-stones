import type { StonePreset } from '../presets';

/** Dusty sandstone: bedding comes from the mesh, so the shader adds only grain, streaks and sand. */
const DESERT_STAGES: StonePreset['stages'] = {
  texture: { enabled: true, params: { strength: 0.32, tint: 0, normalStrength: 1, size: 3, detail: 0.7 } },
  patina: {
    enabled: true,
    params: { stain: 0.2, iron: 0.1, streaks: 0.85, crust: 0, cavity: 0.7, zones: 0, grit: 0.35, cracks: 0.25, scale: 2.4 }
  },
  dust: { enabled: true, params: { amount: 0.45, coverage: 0.45 } },
  'moss-lichen': { enabled: false }
};

const DESERT_FLOOR: StonePreset['floor'] = {
  key: 'sand', apron: 'sand', relief: 0.5, berm: 0.5, bermWidth: 2, apronWidth: 2, blendHeight: 0.5, blendStrength: 0.8, tile: 4, brightness: 0.62
};

const DESERT_BASE = {
  paletteKey: 'ironSandstone',
  textureKey: 'crag',
  mode: 'cluster',
  sky: 'sky',
  floor: DESERT_FLOOR,
  stages: DESERT_STAGES
} as const satisfies Partial<StonePreset>;

export const DESERT_PRESETS: readonly StonePreset[] = [
  {
    ...DESERT_BASE,
    id: 'red-basin',
    name: 'Red basin',
    description: 'A leaning spire over stepped sandstone shelves, eaten back bed by bed.',
    tags: ['formation', 'desert', 'sandstone', 'spire', 'scene'],
    archetype: 'red-basin',
    light: { azimuth: 288, elevation: 30, sun: 2, ambient: 0.8, sky: 0.8, haze: 0.8 },
    seed: 7
  },
  {
    ...DESERT_BASE,
    id: 'desert-pillars',
    name: 'Desert pillars',
    description: 'Tall bedded pillars standing apart in the sand, one with a balanced head.',
    tags: ['formation', 'desert', 'sandstone', 'pillars', 'scene'],
    archetype: 'desert-pillars',
    light: { azimuth: 300, elevation: 24, sun: 2, ambient: 0.8, sky: 0.8, haze: 0.8 },
    seed: 11
  },
  {
    ...DESERT_BASE,
    id: 'wind-arches',
    name: 'Wind arches',
    description: 'A bedded sandstone roof carried on thick legs over blown sand.',
    tags: ['formation', 'desert', 'sandstone', 'arch', 'scene'],
    archetype: 'wind-arches',
    light: { azimuth: 310, elevation: 32, sun: 2, ambient: 0.8, sky: 0.8, haze: 0.8 },
    seed: 5
  },
  {
    ...DESERT_BASE,
    id: 'canyon-wall',
    name: 'Canyon wall',
    description: 'Fluted, bedded buttresses with a pierced fin running out into the sand.',
    tags: ['formation', 'desert', 'sandstone', 'cliff', 'arch', 'scene'],
    archetype: 'canyon-wall',
    light: { azimuth: 306, elevation: 32, sun: 2, ambient: 0.8, sky: 0.8, haze: 0.8 },
    seed: 3
  },
  {
    ...DESERT_BASE,
    id: 'mushroom-rocks',
    name: 'Mushroom rocks',
    description: 'Hard caps balanced on necks that blown sand has worn thin.',
    tags: ['formation', 'desert', 'sandstone', 'mushroom', 'scene'],
    archetype: 'mushroom-rocks',
    light: { azimuth: 300, elevation: 32, sun: 2, ambient: 0.8, sky: 0.8, haze: 0.8 },
    seed: 9
  }
];
