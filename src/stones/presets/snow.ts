import type { StonePreset } from '../presets';

/** Snow that has settled: whole on top, frayed where steep rock begins. */
const SETTLED_SNOW = {
  enabled: true, params: { amount: 0.62, skirt: 0, wind: 300, thickness: 0.03, tatter: 0.6, patchSize: 1.6, cling: 0.7 }
} as const;

const DRIFTED_GROUND = {
  key: 'snow', apron: 'snow', normalStrength: 0, variation: 0, blendStrength: 1, occlusion: 0.4, brightness: 0.8, hills: 0
} as const;

/** Scenes built round snow itself: carved and sunlit, driven through in the shade, and in a storm. */
export const SNOW_COVER_PRESETS: readonly StonePreset[] = [
  {
    id: 'powder-ridge',
    name: 'Powder ridge',
    description: 'Wind-carved powder in a low winter sun, blue in the shade, with one line of footprints over the drifts.',
    tags: ['formation', 'snow', 'tracks', 'sun', 'scene', 'world'],
    archetype: 'granite-tor',
    paletteKey: 'graniteGrey',
    textureKey: 'crag',
    mode: 'cluster',
    source: { pieces: ['blockWall', 'crackedCliff', 'perchedSlab', 'rustBoulder', 'roundBoulder', 'flatStone', 'wedgeStone'] },
    ambience: 'winter-sun',
    view: { azimuth: 16, elevation: 8, distance: 17, target: [2.2, 1.7, 4], fov: 45 },
    formation: { detail: 0.7, rubble: 0.5, snowpack: 0.45, snowPillow: 0.9, snowSlip: 0.1, moss: 0 },
    snow: { kind: 'drifted', tracks: 'boots', trackDepth: 0.17, trackBearing: 14, trackAside: 0.12, trackBend: 0.5, clumps: 0.7 },
    floor: { ...DRIFTED_GROUND, relief: 1.4, berm: 0.5, bermWidth: 1.6, blendHeight: 0.3, dunes: 4, duneLength: 34, duneSoftness: 0.7, windBearing: 300, drift: 1.4, driftReach: 5 },
    seed: 11,
    stages: {
      texture: { enabled: true, params: { strength: 0.7, tint: 0, normalStrength: 1, size: 3.2, detail: 0.7 } },
      patina: { enabled: true, params: { stain: 0.3, iron: 0.1, streaks: 0.6, crust: 0.1, cavity: 1, zones: 0, grit: 0.5, cracks: 0.4, scale: 2.2 } },
      snow: { ...SETTLED_SNOW, params: { ...SETTLED_SNOW.params, amount: 0.66, wind: 300, cling: 1 } },
      'moss-lichen': { enabled: false }
    }
  },
  {
    id: 'sunrise-drift',
    name: 'Sunrise drift',
    description: 'Powder streams off a rock into a low sunrise, and one trail wades towards the light.',
    tags: ['formation', 'snow', 'tracks', 'sun', 'wind', 'scene', 'world'],
    archetype: 'granite-tor',
    paletteKey: 'alpineSlate',
    textureKey: 'crag',
    mode: 'cluster',
    source: { pieces: ['blockWall', 'crackedCliff', 'perchedSlab', 'rustBoulder', 'roundBoulder', 'flatStone', 'wedgeStone'] },
    ambience: 'snow-sunrise',
    view: { azimuth: 5, elevation: 4, distance: 20, target: [-3, 2.4, 2], fov: 45 },
    formation: { detail: 0.7, rubble: 0.5, snowpack: 0.4, snowPillow: 0.85, snowSlip: 0.12, moss: 0 },
    snow: { kind: 'drifted', tracks: 'trench', streaming: 0.5, trackDepth: 0.24, trackBearing: 14, trackAside: -0.25, trackBend: 0.4, clumps: 0.7 },
    floor: { ...DRIFTED_GROUND, relief: 1.2, berm: 0.5, bermWidth: 1.6, blendHeight: 0.3, dunes: 4, duneLength: 36, duneSoftness: 0.7, windBearing: 118, drift: 1.2, driftReach: 5, trees: 0.35, treeStart: 1.5, treeBearing: 160, treeArc: 90, treeSnow: 0.7 },
    seed: 7,
    valueScale: 1.1,
    stages: {
      texture: { enabled: true, params: { strength: 0.6, tint: 0.1, normalStrength: 0.9, size: 3.2, detail: 0.7 } },
      patina: { enabled: true, params: { stain: 0.2, iron: 0.06, streaks: 0.6, crust: 0.1, cavity: 1, zones: 0, grit: 0.5, cracks: 0.4, scale: 2.2 } },
      snow: { ...SETTLED_SNOW, params: { ...SETTLED_SNOW.params, amount: 0.68, wind: 118, cling: 1 } },
      'moss-lichen': { enabled: false }
    }
  },
  {
    id: 'snowbound-road',
    name: 'Snowbound road',
    description: 'A wagon road churned to slush in the blue shade of a crag, with huts under deep snow beside it.',
    tags: ['formation', 'snow', 'tracks', 'slush', 'homes', 'scene', 'world'],
    archetype: 'cleft-crag',
    paletteKey: 'alpineSlate',
    textureKey: 'crag',
    mode: 'cluster',
    source: { pieces: ['crackedCliff', 'seaCliff', 'jaggedBoulder', 'splitBlocks', 'squareBlock', 'chunkStone', 'brokenStone'] },
    ambience: 'mountain-shade',
    view: { azimuth: 291, elevation: 7, distance: 16.5, target: [0.6, 1.7, 8.7], fov: 45 },
    snow: { kind: 'wet', tracks: 'wagon', tone: 0.82, fluff: 0.7, sparkle: 0.25, sheen: 0.2, trackDepth: 0.24, trackBearing: 256, trackAside: 0.255, trackBend: 0.2, rim: 1, clumps: 1, slush: 0.66 },
    floor: { ...DRIFTED_GROUND, relief: 0.7, berm: 0.45, bermWidth: 1.4, blendHeight: 0.35, windBearing: 318, drift: 0.7, driftReach: 2.5, cover: 1.2, growth: 'frost', trees: 0.55, treeStart: 0.7, treeSize: 1.3, treeBearing: 130, treeArc: 200, treeSnow: 0.6 },
    formation: { detail: 0.7 },
    scene: { size: 1.4 },
    paths: { count: 1, width: 1.4, climb: 0.3, homes: 3, villagers: 2, winding: 0.4, lights: 1, snowed: 0.9 },
    seed: 3,
    valueScale: 1.1,
    stages: {
      texture: { enabled: true, params: { strength: 0.45, tint: 0.2, normalStrength: 0.7, size: 3.4, detail: 0.7 } },
      patina: { enabled: true, params: { stain: 0.12, zones: 0, iron: 0.08, streaks: 0.8, crust: 0.1, cavity: 1, grit: 0.4, cracks: 0.35, scale: 2.4 } },
      snow: { enabled: true, params: { amount: 0.76, skirt: 0, wind: 318, thickness: 0.035, tatter: 0.75, patchSize: 1.9, cling: 0.8 } },
      'moss-lichen': { enabled: false }
    }
  },
  {
    id: 'thaw-road',
    name: 'Thaw road',
    description: 'Late sun on a hamlet in the thaw: roof snow slides off in slabs, icicles drip, and water stands in the ruts of the road.',
    tags: ['formation', 'snow', 'tracks', 'slush', 'homes', 'sun', 'scene', 'world'],
    archetype: 'cleft-crag',
    paletteKey: 'alpineSlate',
    textureKey: 'crag',
    mode: 'cluster',
    source: { pieces: ['crackedCliff', 'seaCliff', 'jaggedBoulder', 'splitBlocks', 'squareBlock', 'chunkStone', 'brokenStone'] },
    ambience: 'snow-thaw',
    view: { azimuth: 273, elevation: 5, distance: 14.5, target: [-0.3, 1.5, 10.3], fov: 45 },
    snow: { kind: 'wet', tracks: 'thawed', tone: 0.74, fluff: 0.6, swell: 1, sparkle: 0.25, sheen: 0.35, trackDepth: 0.26, trackBearing: 256, trackAside: 0.255, trackBend: 0.2, rim: 1, clumps: 1, slush: 0.8, melt: 1 },
    floor: { ...DRIFTED_GROUND, relief: 0.7, berm: 0.45, bermWidth: 1.4, blendHeight: 0.35, windBearing: 318, drift: 0.7, driftReach: 2.5, cover: 1.2, growth: 'frost', trees: 0.55, treeStart: 0.7, treeSize: 1.3, treeBearing: 130, treeArc: 200, treeSnow: 0.6 },
    formation: { detail: 0.7 },
    scene: { size: 1.4 },
    paths: { count: 1, width: 1.4, climb: 0.3, homes: 3, villagers: 2, winding: 0.4, lights: 1, snowed: 0.9, thaw: 0.7 },
    seed: 3,
    valueScale: 1.3,
    stages: {
      texture: { enabled: true, params: { strength: 0.45, tint: 0.2, normalStrength: 0.7, size: 3.4, detail: 0.7 } },
      patina: { enabled: true, params: { stain: 0.12, zones: 0, iron: 0.08, streaks: 0.8, crust: 0.1, cavity: 0.7, grit: 0.4, cracks: 0.35, scale: 2.4 } },
      snow: { enabled: true, params: { amount: 0.72, skirt: 0, wind: 318, thickness: 0.035, tatter: 0.85, patchSize: 1.6, cling: 0.9 } },
      'moss-lichen': { enabled: false }
    }
  },
  {
    id: 'winter-camp',
    name: 'Winter camp',
    description: 'Log cabins huddle under tall bedded cliffs with snow on every ledge; a churned track leads in through the blue shade.',
    tags: ['formation', 'snow', 'tracks', 'slush', 'homes', 'trees', 'scene', 'world'],
    archetype: 'granite-tor',
    paletteKey: 'alpineSlate',
    textureKey: 'crag',
    mode: 'cluster',
    source: { pieces: ['blockWall', 'crackedCliff', 'perchedSlab', 'rustBoulder', 'roundBoulder', 'flatStone', 'wedgeStone'] },
    ambience: 'snow-gulch',
    light: { azimuth: 70, elevation: 22, sun: 2.8, ambient: 1.9, sky: 0.7, exposure: 0.64, shade: 3.4, air: 0.36, airStart: 0.9, airGround: 0.4, airGlow: 0.9, veil: 0.1, veilStart: 1, veilGround: 0.3, rim: 0.6 },
    view: { azimuth: 21, elevation: 1.5, distance: 34, target: [1.9, 6.1, 8], fov: 45 },
    formation: { height: 12, detail: 0.56, benches: 1, gullies: 0.8, cracks: 0.15, rubble: 2, snowpack: 0.18, snowPillow: 0.2, snowSlip: 0.04, snowTidy: 0.4, snowBank: 1, moss: 0 },
    floor: { ...DRIFTED_GROUND, relief: 0.8, berm: 0.6, bermWidth: 2, blendHeight: 0.4, windBearing: 292, drift: 1, driftReach: 3.5, cover: 1.5, coverSize: 1.4, growth: 'thicket', trees: 0.7, treeStart: 0.75, treeSize: 1.3, treeBearing: 199, treeArc: 230, treeSnow: 0.5, front: 1, massif: 24, massifStart: 10, massifBearing: 199, massifArc: 170, massifSnow: 1 },
    snow: { kind: 'wet', tracks: 'thawed', tone: 0.76, fluff: 0.6, swell: 1, sparkle: 0.3, sheen: 0.3, trackDepth: 0.24, trackBearing: 20, trackAside: 0.02, trackBend: 0.55, rim: 1, clumps: 1, slush: 0.8, melt: 0.9 },
    scene: { size: 2.2 },
    paths: { count: 1, width: 1.6, climb: 0.2, homes: 4, villagers: 3, winding: 0.4, lights: 1, snowed: 0.9, thaw: 0.2, aged: 0.75, style: 'valley' },
    seed: 9,
    valueScale: 1.05,
    stages: {
      texture: { enabled: true, params: { strength: 0.9, tint: 0.1, normalStrength: 1, size: 3.6, detail: 0.6 } },
      patina: { enabled: true, params: { stain: 0.7, iron: 0.6, streaks: 0.25, crust: 0, cavity: 1, zones: 0, grit: 0.3, cracks: 0.1, scale: 2.6 } },
      snow: { enabled: true, params: { amount: 0.66, skirt: 0, wind: 292, thickness: 0.05, tatter: 0.1, patchSize: 3.2, cling: 0.5, dust: 0.6 } },
      'moss-lichen': { enabled: false }
    }
  },
  {
    id: 'whiteout',
    name: 'Whiteout',
    description: 'A storm over hard drifts: snow streams along the ground and half fills a waded trench.',
    tags: ['formation', 'snow', 'tracks', 'storm', 'scene', 'world'],
    archetype: 'snowy-knolls',
    paletteKey: 'alpineSlate',
    textureKey: 'granite',
    mode: 'cluster',
    source: { pieces: ['seaCliff', 'crackedCliff', 'roundBoulder', 'splitBlocks', 'wedgeStone', 'chunkStone'] },
    ambience: 'white-storm',
    view: { azimuth: 18, elevation: 8, distance: 15, target: [1.4, 1.2, 3], fov: 45 },
    snow: { kind: 'drifted', tracks: 'trench', streaming: 0.9, carve: 1, trackDepth: 0.32, trackBearing: 18, trackAside: 0.1, snowedIn: 0.35, clumps: 0.4 },
    floor: { ...DRIFTED_GROUND, relief: 1, berm: 0.5, bermWidth: 1.8, blendHeight: 0.22, dunes: 5, duneLength: 34, duneSoftness: 0.8, windBearing: 285, drift: 1, driftReach: 4, trees: 0.8, treeStart: 1.05, treeBearing: 180, treeArc: 190, treeSnow: 0.9 },
    seed: 6,
    valueScale: 0.7,
    stages: {
      texture: { enabled: true, params: { strength: 0.4, tint: 0, normalStrength: 0.5, size: 4, detail: 0.3 } },
      patina: { enabled: true, params: { stain: 0.35, iron: 0, streaks: 1, crust: 0, cavity: 0.8, zones: 0, grit: 0.15, cracks: 0, scale: 2.2 } },
      snow: { ...SETTLED_SNOW, params: { ...SETTLED_SNOW.params, amount: 0.7, wind: 285 } },
      'moss-lichen': { enabled: false }
    }
  }
];

/** Scenes under deep snow: a drawn far north, its glacier, and real mountains. */
export const SNOW_PRESETS: readonly StonePreset[] = [
  {
    id: 'frozen-shore',
    name: 'Frozen shore',
    description: 'Round knolls under deep pillows of snow, dark water in front and laden firs behind.',
    tags: ['formation', 'snow', 'north', 'water', 'trees', 'scene', 'world'],
    archetype: 'snowy-knolls',
    paletteKey: 'alpineSlate',
    textureKey: 'granite',
    mode: 'cluster',
    source: { pieces: ['seaCliff', 'crackedCliff', 'roundBoulder', 'splitBlocks', 'wedgeStone', 'chunkStone'] },
    ambience: 'northern-day',
    floor: {
      key: 'snow', apron: 'snow', relief: 1.1, normalStrength: 0.35, variation: 0.3, berm: 0.5, bermWidth: 1.8, blendHeight: 0.22, blendStrength: 1,
      occlusion: 0.3, brightness: 0.85, cover: 0.7, coverSize: 0.6, growth: 'frost', dunes: 5, duneLength: 34, duneSoftness: 1, windBearing: 300,
      drift: 0.8, driftReach: 3.5, crust: 0.2, water: 1.6, waterLevel: -0.55, waterBearing: 8, waterStart: 5.5, waterIce: 0.34, waterHue: 204, waterTone: 0.07,
      trees: 1, treeStart: 1.05, treeBearing: 180, treeArc: 190, treeSnow: 0.8
    },
    snow: { kind: 'powder', tone: 0.92, sparkle: 0.6, grain: 0.4, tracks: 'paws', trackDepth: 0.09, trackBearing: 24, trackAside: 0.2, trackBend: 0.9, clumps: 0.15 },
    seed: 6,
    valueScale: 0.7,
    stages: {
      texture: { enabled: true, params: { strength: 0.4, tint: 0, normalStrength: 0.5, size: 4, detail: 0.3 } },
      patina: { enabled: true, params: { stain: 0.35, iron: 0, streaks: 1, crust: 0, cavity: 0.8, zones: 0, grit: 0.15, cracks: 0, scale: 2.2 } },
      snow: SETTLED_SNOW,
      'moss-lichen': { enabled: false }
    }
  },
  {
    id: 'glacier-field',
    name: 'Glacier field',
    description: 'Blue blocks of a broken glacier, cracked through and rising from drifted snow.',
    tags: ['formation', 'ice', 'snow', 'north', 'scene', 'world'],
    archetype: 'ice-blocks',
    paletteKey: 'coolBlue',
    textureKey: 'ice',
    mode: 'cluster',
    source: { pieces: ['crackedCliff', 'saddleRock', 'leaningTooth', 'wedgeStone', 'brokenStone'] },
    backdrop: 'overcast-snow',
    environment: 'cold',
    sky: 'sky',
    light: { azimuth: 304, elevation: 22, sun: 2.4, ambient: 0.8, sky: 0.5, exposure: 0.8, air: 0.45, airStart: 1, airGround: 0.45, airGlow: 0.7, veil: 0.25, veilStart: 1.1, veilGround: 0.4, rim: 0.9 },
    floor: {
      key: 'snow', apron: 'snow', relief: 0.7, normalStrength: 0.4, variation: 0.3, berm: 0.4, bermWidth: 1.2, blendHeight: 0.35, blendStrength: 1,
      occlusion: 0.35, brightness: 0.85, dunes: 4, duneLength: 38, duneSoftness: 0.8, windBearing: 304, drift: 0.8, driftReach: 3, scoop: 0.2, crust: 0.5
    },
    view: { azimuth: 10, elevation: 9, distance: 13, target: [0, 1.5, 3], fov: 45 },
    snow: { kind: 'glacial', tone: 0.8, tracks: 'boots', trackDepth: 0.14, trackBearing: 12, trackAside: 0.05, clumps: 0.6 },
    seed: 4,
    stages: {
      texture: { enabled: true, params: { strength: 0.55, tint: 0, normalStrength: 0.6, size: 3.4, detail: 0.5 } },
      patina: { enabled: true, params: { stain: 0, iron: 0, streaks: 0, crust: 0, cavity: 0.8, zones: 0, grit: 0.1, cracks: 0.2, scale: 2 } },
      ice: { enabled: true, params: { amount: 1, depth: 1, cracks: 0.6, rim: 0.7, rock: 0.3, hue: 201 } },
      snow: { ...SETTLED_SNOW, params: { ...SETTLED_SNOW.params, amount: 0.5, cling: 0.4 } },
      'moss-lichen': { enabled: false }
    }
  },
  {
    id: 'high-country',
    name: 'High country',
    description: 'Granite outcrops in deep mountain snow under a low pale sun, with dead grass and pines.',
    tags: ['formation', 'snow', 'granite', 'mountain', 'trees', 'scene', 'world'],
    archetype: 'granite-tor',
    paletteKey: 'graniteGrey',
    textureKey: 'crag',
    mode: 'cluster',
    source: { pieces: ['blockWall', 'crackedCliff', 'perchedSlab', 'rustBoulder', 'roundBoulder', 'flatStone', 'wedgeStone'] },
    backdrop: 'overcast-snow',
    skyline: 'peaks',
    environment: 'overcast',
    sky: 'sky',
    formation: { detail: 0.78, rubble: 0.6, snowpack: 0.3, snowPillow: 0.75, snowSlip: 0.12, moss: 0 },
    light: { azimuth: 292, elevation: 15, sun: 2.6, ambient: 1, sky: 0.55, exposure: 0.82, air: 0.45, airStart: 1.2, airGround: 0.5, airGlow: 0.8, veil: 0.2, veilStart: 1.2, veilGround: 0.4, rim: 0.8, bounce: 0.4 },
    floor: {
      key: 'snow', apron: 'snow', relief: 0.8, berm: 0.45, bermWidth: 1.4, blendHeight: 0.4, blendStrength: 1, occlusion: 0.4, brightness: 0.75,
      cover: 0.85, growth: 'winter', dunes: 5, duneLength: 48, duneSoftness: 0.8, windBearing: 292, drift: 1, driftReach: 3.5, crust: 0.6,
      trees: 0.7, treeStart: 1.05, treeBearing: 180, treeArc: 200, treeSize: 1.2, treeSnow: 0.45
    },
    view: { azimuth: 14, elevation: 8, distance: 16, target: [0, 2.1, 5], fov: 45 },
    snow: { kind: 'drifted', tone: 0.8, streaming: 0.15, tracks: 'hooves', trackDepth: 0.16, trackBearing: 16, trackAside: 0.08, trackBend: 0.5, clumps: 0.15 },
    seed: 7,
    stages: {
      texture: { enabled: true, params: { strength: 0.7, tint: 0, normalStrength: 1, size: 3.2, detail: 0.7 } },
      patina: { enabled: true, params: { stain: 0.3, iron: 0.12, streaks: 0.6, crust: 0.15, cavity: 1, zones: 0, grit: 0.5, cracks: 0.4, scale: 2.2 } },
      snow: { ...SETTLED_SNOW, params: { ...SETTLED_SNOW.params, amount: 0.6, wind: 292, cling: 1 } },
      'moss-lichen': { enabled: false }
    }
  }
];
