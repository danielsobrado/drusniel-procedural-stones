import type { StonePreset } from '../presets';

/** Scenes composed as one picture: rock, ground, sky and camera. */
export const WORLD_PRESETS: readonly StonePreset[] = [
  {
    id: 'snow-pass',
    name: 'Snow pass',
    description: 'Dark cleaved crag in a mountain pass, with wind-torn snow on its ledges and drifts at its feet.',
    tags: ['formation', 'snow', 'alpine', 'scene', 'world'],
    archetype: 'cleft-crag',
    paletteKey: 'alpineSlate',
    textureKey: 'crag',
    mode: 'cluster',
    source: { pieces: ['crackedCliff', 'seaCliff', 'jaggedBoulder', 'splitBlocks', 'squareBlock', 'chunkStone', 'brokenStone'] },
    backdrop: 'overcast-snow',
    environment: 'cold',
    sky: 'night',
    light: { azimuth: 326, elevation: 32, sun: 1.4, ambient: 2.1, sky: 1.2, exposure: 1.05, air: 0.5, airStart: 0.9, airGround: 0.5, airGlow: 0.3, veil: 0.35, veilStart: 1.1, veilGround: 0.4, rim: 0.4 },
    floor: { key: 'snow', apron: 'snow', relief: 0.5, berm: 0.45, bermWidth: 1.4, blendHeight: 0.35, blendStrength: 0.95, occlusion: 0.4, brightness: 0.72, cover: 0.9, growth: 'frost', hills: 0, windBearing: 318, drift: 0.7, driftReach: 2.5, scoop: 0.35, scoopWidth: 0.7, crust: 0.8 },
    snow: { kind: 'crusted', tone: 0.84, glow: 0.7, tracks: 'party', trackDepth: 0.16, trackBearing: 10, trackAside: -0.1, clumps: 0.7 },
    seed: 3,
    valueScale: 1.3,
    stages: {
      texture: { enabled: true, params: { strength: 0.45, tint: 0.2, normalStrength: 0.7, size: 3.4, detail: 0.7 } },
      patina: { enabled: true, params: { stain: 0.12, zones: 0, iron: 0.08, streaks: 0.8, crust: 0.1, cavity: 1, grit: 0.4, cracks: 0.35, scale: 2.4 } },
      snow: { enabled: true, params: { amount: 0.76, skirt: 0, wind: 318, thickness: 0.035, tatter: 0.75, patchSize: 1.9, cling: 0.8 } },
      'moss-lichen': { enabled: false }
    }
  },
  {
    id: 'moss-terrace',
    name: 'Moss terrace',
    description: 'Broad pale stones stacked in steps, each under a thick moss cushion that rolls over the edge.',
    tags: ['formation', 'moss', 'levels', 'walkable', 'scene', 'world'],
    archetype: 'stepped-blocks',
    paletteKey: 'weatheredTaupe',
    textureKey: 'crag',
    mode: 'cluster',
    source: { pieces: ['layeredFace', 'blockWall', 'longSlab', 'squareBlock', 'flatStone', 'wedgeStone'] },
    backdrop: 'woodland',
    skyline: 'treeline',
    environment: 'overcast',
    light: { azimuth: 330, elevation: 42, sun: 1.3, ambient: 1.05, sky: 1.1, exposure: 1.7, haze: 0.6, veil: 0.75, veilStart: 1.3, veilGround: 0.15 },
    floor: { key: 'grass', apron: 'grass', relief: 0.4, berm: 0.25, bermWidth: 0.9, blendHeight: 0.2, brightness: 0.17, cover: 1, growth: 'meadow', hills: 0 },
    seed: 4,
    valueScale: 0.7,
    stages: {
      texture: { enabled: true, params: { strength: 0.5, tint: 0, normalStrength: 0.45, size: 3.6, detail: 0.6 } },
      patina: { enabled: true, params: { stain: 0.3, iron: 0.03, streaks: 0.5, crust: 0.1, cavity: 1, grit: 0.25, cracks: 0.2, scale: 2.2 } },
      'moss-lichen': {
        enabled: true,
        params: { moss: 0.45, mossCoverage: 0, lichen: 0.05, thickness: 0.06, patchiness: 0.3, patchSize: 1.2, freshness: 0.3, brightness: 0.4 }
      }
    }
  },
  {
    id: 'amber-valley',
    name: 'Amber valley',
    description: 'Tan beds tilted and stacked under a leaning monolith, lit from behind in a golden valley.',
    tags: ['formation', 'sandstone', 'strata', 'scene', 'world'],
    archetype: 'leaning-stack',
    paletteKey: 'dryTan',
    textureKey: 'beddedLimestone',
    mode: 'cluster',
    source: { pieces: ['layeredFace', 'beddedWall', 'longSlab', 'squareBlock', 'flatStone', 'brokenStone'] },
    ambience: 'amber-evening',
    floor: { key: 'grass', apron: 'dryEarth', relief: 0.4, berm: 0.25, bermWidth: 0.8, blendHeight: 0.25, brightness: 0.6, wear: 1, cover: 1, growth: 'amber', hills: 1 },
    seed: 2,
    valueScale: 0.85,
    stages: {
      texture: { enabled: true, params: { strength: 0.8, tint: 0.25, normalStrength: 1.2, size: 3, detail: 0.7 } },
      patina: { enabled: true, params: { stain: 0.5, zones: 0, iron: 0.35, streaks: 0.4, crust: 0.1, cavity: 0.9, grit: 0.6, cracks: 0.12, scale: 2.4 } },
      'moss-lichen': { enabled: true, params: { moss: 0.25, mossCoverage: 0, lichen: 0, thickness: 0.01, freshness: 0, brightness: 0.5 } }
    }
  }
];
