import type { StonePreset } from '../presets';
import { DESERT_PRESETS } from './desert';
import { SNOW_PRESETS } from './snow';
import { WORLD_PRESETS } from './worlds';

function basedOn(presets: readonly StonePreset[], id: string): StonePreset {
  const found = presets.find((preset) => preset.id === id);
  if (found === undefined) {
    throw new Error(`There is no preset "${id}" to build on.`);
  }
  return found;
}

const canyon = basedOn(DESERT_PRESETS, 'red-basin');
const mountain = basedOn(SNOW_PRESETS, 'high-country');
const valley = basedOn(WORLD_PRESETS, 'amber-valley');

/** Rock with people living on it: trails to climb and homes beside them. */
export const HAMLET_PRESETS: readonly StonePreset[] = [
  {
    ...canyon,
    id: 'canyon-hamlet',
    name: 'Canyon hamlet',
    description: 'Mud-brick homes at the foot of banded sandstone, with trails climbing to a lookout.',
    tags: ['formation', 'desert', 'sandstone', 'trail', 'homes', 'walkable', 'scene'],
    view: { azimuth: 6, elevation: 11, distance: 47, target: [-1, 5.5, 3], fov: 45 },
    scene: { size: 1.9 },
    paths: { count: 2, width: 1.6, climb: 0.55, homes: 5, villagers: 6, winding: 0.5, lights: 0.8 }
  },
  {
    ...mountain,
    id: 'mountain-hamlet',
    name: 'Mountain hamlet',
    description: 'Stone huts under hides and snow, beside a trodden trail up a frost-split mountain.',
    tags: ['formation', 'snow', 'alpine', 'trail', 'homes', 'walkable', 'scene'],
    ambience: 'blue-hour',
    backdrop: undefined,
    skyline: undefined,
    environment: undefined,
    light: { exposure: 0.6 },
    snow: { kind: 'powder', tone: 0.8 },
    view: { azimuth: 24, elevation: 11, distance: 43, target: [1, 3.6, 3], fov: 45 },
    scene: { size: 1.6 },
    paths: { count: 2, width: 1.5, climb: 0.7, homes: 5, villagers: 6, winding: 0.4, lights: 1, snowed: 0.7 }
  },
  {
    ...valley,
    id: 'valley-hamlet',
    name: 'Valley hamlet',
    description: 'Log houses under a leaning monolith in evening light, with a path up to its shoulder.',
    tags: ['formation', 'sandstone', 'trail', 'homes', 'walkable', 'scene'],
    view: { azimuth: 6, elevation: 12, distance: 40, target: [0, 3.4, 2], fov: 45 },
    formation: { ...valley.formation, detail: 0.85 },
    scene: { size: 1.7 },
    paths: { count: 2, width: 1.5, climb: 0.7, homes: 5, villagers: 6, winding: 0.6, lights: 1 }
  }
];
