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

const NOON = {
  backdrop: 'desert-noon',
  light: { azimuth: 272, elevation: 30, sun: 2.6, ambient: 0.9, sky: 0.7, air: 0.6, airStart: 1.2, airGround: 0.6, airGlow: 0.8, sunGlow: 0.3, veil: 0.5, veilStart: 1.2, veilGround: 0.45, rim: 1, scatter: 0.1, bounce: 0.7 }
} as const satisfies Partial<StonePreset>;

const STORM = {
  backdrop: 'desert-storm',
  floor: { ...DESERT_FLOOR, brightness: 0.6, tintHue: 16, tintDepth: 0.85 },
  light: { azimuth: 174, elevation: 18, sun: 1.9, ambient: 0.8, sky: 0.7, air: 0.55, airStart: 0.6, airGround: 0.25, airGlow: 0.8, sunDisc: 2.4, sunGlow: 0.9, veil: 0.68, veilStart: 0.5, veilGround: 0.35, rim: 1.3, scatter: 0.4, bounce: 0.6 }
} as const satisfies Partial<StonePreset>;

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
    seed: 3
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
