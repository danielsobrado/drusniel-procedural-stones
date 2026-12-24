import type { StonePreset } from '../presets';

const CAVE = {
  archetype: 'ice-cave',
  paletteKey: 'coolBlue',
  textureKey: 'ice',
  mode: 'cluster',
  source: { kind: 'procedural' }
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
    seed: 7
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
    cave: { dirt: 0.35, frost: 0.35, cloud: 0.7, fractures: 1.4, bubbles: 1.4 },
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
    cave: { dirt: 1.5, frost: 0.8, cloud: 1.3, fibres: 0.7, depth: 0.85 },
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
  }
];
