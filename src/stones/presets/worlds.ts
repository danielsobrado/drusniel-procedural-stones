import type { StonePreset } from '../presets';

/** Scenes composed as one picture: rock, ground, sky and camera. */
export const WORLD_PRESETS: readonly StonePreset[] = [
  {
    id: 'snow-pass',
    name: 'Snow pass',
    description: 'Dark cleaved crag in a mountain pass, with wind-torn snow on its ledges and drifts at its feet.',
    tags: ['formation', 'snow', 'alpine', 'scene', 'world'],
    archetype: 'cleft-crag',
    paletteKey: 'graniteGrey',
    textureKey: 'crag',
    mode: 'cluster',
    backdrop: 'storm',
    environment: 'studio',
    sky: 'night',
    light: { azimuth: 318, elevation: 40, sun: 0.55, ambient: 1.6, sky: 3, exposure: 0.8, haze: 0.9 },
    floor: { key: 'snow', apron: 'snow', relief: 0.5, berm: 0.45, bermWidth: 1.4, blendHeight: 0.35, blendStrength: 0.95, occlusion: 0.4, brightness: 0.55, cover: 0, hills: 0 },
    seed: 3,
    valueScale: 0.75,
    stages: {
      texture: { enabled: true, params: { strength: 0.8, tint: 0.12, normalStrength: 1.2, size: 2.2, detail: 0.7 } },
      patina: { enabled: true, params: { stain: 0.55, zones: 0.2, iron: 0.35, streaks: 0.5, crust: 0.15, cavity: 1, grit: 0.7, cracks: 0.6, scale: 1.6 } },
      snow: { enabled: true, params: { amount: 0.62, skirt: 0, wind: 318, thickness: 0.035, tatter: 0.75, patchSize: 1.3, cling: 1 } },
      'moss-lichen': { enabled: false }
    }
  },
  {
    id: 'moss-terrace',
    name: 'Moss terrace',
    description: 'Broad pale stones stacked in steps, each under a thick moss cushion that rolls over the edge.',
    tags: ['formation', 'moss', 'levels', 'walkable', 'scene', 'world'],
    archetype: 'mossy-ledges',
    paletteKey: 'limestone',
    textureKey: 'crag',
    mode: 'cluster',
    backdrop: 'woodland',
    environment: 'overcast',
    light: { azimuth: 330, elevation: 58, sun: 0.7, ambient: 1.4, sky: 1.2, exposure: 1.7, haze: 0.6 },
    floor: { key: 'grass', apron: 'grass', relief: 0.4, berm: 0.25, bermWidth: 0.9, blendHeight: 0.2, brightness: 0.4, cover: 1.5, coverSize: 1.7, hills: 0 },
    view: { azimuth: 16, elevation: 6, distance: 13, target: [0, 1.3, 0.5], fov: 45 },
    formation: {
      columns: 3, height: 3.9, heightVariation: 0.6, columnWidth: 2.5, taper: 0.05, lean: 0, fluting: 0.02, crown: 0.1, spread: 1.05,
      ledgeLevels: 3, ledgeHeight: 0.95, ledgeDepth: 1.9, paving: 0, rubble: 0.35, cracks: 0.1, erosion: 0.4, moss: 1, mossLip: 0.3
    },
    seed: 4,
    valueScale: 0.85,
    stages: {
      texture: { enabled: true, params: { strength: 0.7, tint: 0, normalStrength: 1, size: 2.4, detail: 0.6 } },
      patina: { enabled: true, params: { stain: 0.4, iron: 0.05, streaks: 0.35, crust: 0.2, cavity: 0.9, grit: 0.45, cracks: 0.3, scale: 1.4 } },
      'moss-lichen': {
        enabled: true,
        params: { moss: 1, mossCoverage: 0.35, lichen: 0.1, thickness: 0.06, patchiness: 0.35, patchSize: 0.9, freshness: 0.35, brightness: 0.8, lip: 1.1 }
      }
    }
  },
  {
    id: 'amber-valley',
    name: 'Amber valley',
    description: 'Tan beds tilted and stacked under a leaning monolith, lit from behind in a golden valley.',
    tags: ['formation', 'sandstone', 'strata', 'scene', 'world'],
    archetype: 'leaning-stack',
    paletteKey: 'steppeTan',
    textureKey: 'beddedLimestone',
    mode: 'cluster',
    backdrop: 'amber',
    environment: 'meadow',
    sky: 'sunset',
    light: { azimuth: 52, elevation: 26, sun: 2.2, ambient: 1.3, sky: 0.8, exposure: 0.95, haze: 0.8 },
    floor: { key: 'dryEarth', apron: 'soil', relief: 0.4, berm: 0.25, bermWidth: 0.8, blendHeight: 0.25, brightness: 0.6, cover: 1.4, coverSize: 1.4, hills: 0 },
    seed: 2,
    valueScale: 0.85,
    stages: {
      texture: { enabled: true, params: { strength: 0.8, tint: 0.25, normalStrength: 1.2, size: 3, detail: 0.7 } },
      patina: { enabled: true, params: { stain: 0.5, zones: 0, iron: 0.35, streaks: 0.4, crust: 0.1, cavity: 0.9, grit: 0.6, cracks: 0.4, scale: 1.8 } },
      'moss-lichen': { enabled: true, params: { moss: 0.25, mossCoverage: 0, lichen: 0.15, thickness: 0.01, freshness: 0, brightness: 0.5 } }
    }
  }
];
