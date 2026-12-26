import type { StonePreset } from '../presets';

const CAVE = {
  archetype: 'ice-cave',
  paletteKey: 'coolBlue',
  textureKey: 'ice',
  mode: 'cluster',
  source: { kind: 'procedural' }
} as const satisfies Partial<StonePreset>;

const DELVE = {
  ...CAVE,
  archetype: 'crystal-cave',
  paletteKey: 'basalt',
  textureKey: 'caveRock',
  stages: { texture: { enabled: true, params: { strength: 0.9, tint: 0.2, normalStrength: 1.3, size: 2.4, detail: 0.8 } } }
} as const satisfies Partial<StonePreset>;

/** Tunnels melted through a glacier, seen from within. */
export const CAVE_PRESETS: readonly StonePreset[] = [
  {
    ...CAVE,
    id: 'blue-tunnel',
    name: 'Blue tunnel at sunset',
    description: 'A scalloped vault of clear blue ice over a shallow stream, with the low sun in its mouth.',
    tags: ['formation', 'ice', 'cave', 'water', 'scene', 'world'],
    ambience: 'cave-golden',
    seed: 7,
    formation: { caveSculpt: 1, caveMouth: 7.4, height: 4.4, caveLayers: 0.7 },
    light: { azimuth: 189 },
    view: { azimuth: 10.8, elevation: -0.7, distance: 7, target: [-0.81, 1.48, -0.28], fov: 56 }
  },
  {
    ...CAVE,
    id: 'crystal-skylight',
    name: 'Crystal cave with a skylight',
    description: 'Glass-clear ice round a shaft that lets the noon light down onto the gravel.',
    tags: ['formation', 'ice', 'cave', 'water', 'scene', 'world'],
    ambience: 'cave-noon',
    seed: 23,
    formation: { height: 4.4, caveWidth: 10.4, caveMouth: 3.6, caveSkylight: 2.4, caveScallops: 1.3, caveScallopDepth: 0.28, caveRibs: 0.12, caveLayers: 0.4, caveChambers: 2, caveBulges: 2, caveRoof: 3, caveStream: 0.8, caveIcicles: 1.6 },
    cave: { dirt: 0.35, frost: 0.35, cloud: 0.7, fractures: 1.4, bubbles: 1.4, depth: 0.8 },
    view: { azimuth: 6, elevation: 1, distance: 7, target: [0.2, 1.75, -0.6], fov: 56 }
  },
  {
    ...CAVE,
    id: 'dirty-ice-gallery',
    name: 'Banded cave at the glacier edge',
    description: 'A low gallery with beds of ash and grit in thin old ice, and fallen blocks on the gravel.',
    tags: ['formation', 'ice', 'cave', 'scene', 'world'],
    ambience: 'cave-noon',
    seed: 41,
    formation: { height: 3.6, caveLength: 20, caveWidth: 10, caveMouth: 7.5, caveBend: 0.5, caveChambers: 0, caveScallops: 0.8, caveScallopDepth: 0.2, caveRibs: 0.08, caveLayers: 2, caveBulges: 2, caveBlocks: 2.4, caveRoof: 3.6, caveStream: 0.45, caveStones: 1.6, caveIcicles: 1.4 },
    cave: { dirt: 1.5, frost: 0.8, cloud: 1.3, fibres: 0.7, depth: 0.7 },
    view: { azimuth: -8, elevation: 0, distance: 6, target: [0.5, 1.4, -1.6], fov: 56 }
  },
  {
    ...CAVE,
    id: 'pillared-ice-hall',
    name: 'Hall of ice pillars',
    description: 'Columns of blue ice left standing where several streams met, with a lantern on the bank.',
    tags: ['formation', 'ice', 'cave', 'water', 'scene', 'world'],
    ambience: 'cave-lantern',
    seed: 12,
    formation: { height: 4.2, caveLength: 28, caveWidth: 13, caveMouth: 5, caveBend: 1.2, cavePillars: 5, caveChambers: 2, caveBulges: 1, caveRibs: 0.16, caveRoof: 4, caveStream: 0.8 },
    view: { azimuth: -4, elevation: 0, distance: 7, target: [0.6, 1.6, -1], fov: 56 }
  },
  {
    ...CAVE,
    id: 'snowy-ice-hall',
    name: 'Snowy ice hall',
    description: 'Banded walls with snow on their ledges, spires, steps of ice and a frozen pool with slabs adrift.',
    tags: ['formation', 'ice', 'cave', 'snow', 'scene', 'world'],
    ambience: 'cave-overcast',
    seed: 31,
    light: { exposure: 1.45 },
    formation: { height: 5.4, caveLength: 27, caveWidth: 13.5, caveMouth: 5.5, caveBend: 0.5, caveChambers: 1, caveBulges: 1, caveScallops: 1.2, caveScallopDepth: 0.2, caveRibs: 0.1, caveLayers: 1, caveIcicles: 0.8, caveRoof: 4.4, caveStream: 1.3, caveStones: 0.25, caveBlocks: 0.7, caveSpires: 7, caveSteps: 5, caveSnow: 0.85, caveFrozen: 1 },
    cave: { dirt: 0.15, frost: 0.5 },
    view: { azimuth: -7.3, elevation: 1.8, distance: 7, target: [-0.21, 1.88, -0.04], fov: 56 }
  },
  {
    ...CAVE,
    id: 'flooded-ice-tunnel',
    name: 'Flooded ice tunnel',
    description: 'Dark water from wall to wall under melted masses of ice, and a white opening at the end.',
    tags: ['formation', 'ice', 'cave', 'water', 'scene', 'world'],
    ambience: 'cave-overcast',
    seed: 52,
    light: { exposure: 1.2 },
    formation: { height: 5, caveLength: 26, caveWidth: 9.5, caveMouth: 6.2, caveBend: 0.7, caveChambers: 1, caveBulges: 3, caveScallops: 0.75, caveScallopDepth: 0.24, caveRibs: 0.1, caveLayers: 0.4, caveIcicles: 0.6, caveRoof: 5.5, caveStream: 2, caveStones: 0.15, caveBlocks: 0.4, caveTeeth: 9, caveShelf: 1.5, cavePillars: 0 },
    cave: { dirt: 0.1, frost: 0.4, fibres: 1.6, depth: 0.9 },
    view: { azimuth: -1.8, elevation: -0.4, distance: 7, target: [-0.08, 1.45, -0.2], fov: 56 }
  },
  {
    ...DELVE,
    id: 'azure-lake',
    name: 'Azure crystal lake',
    description: 'Great blue crystals glow over a black lake deep under the rock, with their light in mist and water.',
    tags: ['formation', 'crystal', 'cave', 'underground', 'water', 'glow', 'scene', 'world'],
    ambience: 'cave-deep',
    seed: 3,
    formation: { height: 9, caveWidth: 16, caveLength: 38, caveStream: 1.7, caveBulges: 0, caveRoute: 2, caveLamps: 0.7, caveLampMix: 0.2, caveArches: 3, cavePillars: 3, caveTeeth: 0, caveCrystals: 0.9, caveCrystalSize: 3, caveCrystalGirth: 0.78, caveSockets: 1.4, caveFolds: 1, caveDrips: 1, caveCrystalRoof: 0.35, caveCrystalMix: 0.14, caveCoat: 0.1, caveStones: 0.6, detail: 0.56 },
    cave: { crystal: 'azure', second: 'amethyst', glow: 1.5, rim: 0.7, mist: 0.0012, haze: 0.008, fill: 0.16, temper: 0.12, rich: 1, ripples: 0.2, motes: 1 }
  },
  {
    ...DELVE,
    id: 'amethyst-hollow',
    name: 'Amethyst hollow',
    description: 'A lamp stands in a hollow whose walls are crusted with violet points.',
    tags: ['formation', 'crystal', 'cave', 'underground', 'mine', 'scene', 'world'],
    ambience: 'cave-delve',
    seed: 5,
    formation: { height: 4.6, caveWidth: 10, caveStream: 0.7, caveCrystals: 1.4, caveCrystalSize: 0.9, caveCrystalRoof: 0.35, caveCoat: 1.4, caveCrystalMix: 0.2 },
    cave: { crystal: 'amethyst', second: 'quartz', glow: 0.7, mist: 0.01, motes: 0.4 },
    view: { azimuth: 0, elevation: 0, distance: 6, target: [0, 1.6, 0], fov: 55 }
  },
  {
    ...DELVE,
    id: 'giant-beams',
    name: 'Hall of giant beams',
    description: 'Pale beams of selenite as thick as trees lie across a hot, still hall.',
    tags: ['formation', 'crystal', 'cave', 'underground', 'scene', 'world'],
    ambience: 'cave-delve',
    seed: 19,
    formation: { height: 7.5, caveWidth: 14, caveStream: 0, caveCrystals: 1.6, caveCrystalSize: 1.3, caveCrystalRoof: 0.35, caveCoat: 0.8, caveBeams: 13, caveTeeth: 2 },
    cave: { crystal: 'selenite', second: 'citrine', glow: 0.55, mist: 0.008, motes: 0.2 },
    view: { azimuth: 0, elevation: 0, distance: 7, target: [-0.4, 2, -2], fov: 55 }
  },
  {
    ...DELVE,
    id: 'dusk-warren',
    name: 'Dusk warren',
    description: 'Magenta and teal crystals are the only light in a low black passage.',
    tags: ['formation', 'crystal', 'cave', 'underground', 'water', 'glow', 'scene', 'world'],
    ambience: 'cave-deep',
    seed: 29,
    formation: { height: 5.2, caveWidth: 11, caveBend: 1.6, caveStream: 0.8, cavePillars: 3, caveCrystals: 1.5, caveCrystalSize: 1.1, caveCrystalRoof: 0.4, caveCrystalMix: 0.45, caveCoat: 0.5, caveSpires: 5, caveTeeth: 8 },
    cave: { crystal: 'dusk', second: 'azure', glow: 1.2, mist: 0.01, motes: 1 },
    view: { azimuth: 0, elevation: 0, distance: 6, target: [0, 1.6, 0], fov: 55 }
  }
];
