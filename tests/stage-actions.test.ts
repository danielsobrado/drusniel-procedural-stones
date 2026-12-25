import { describe, expect, it } from 'vitest';
import { MATERIAL_CONFIG } from '../src/config/materialConfig';
import { mineObstacle, type StageRock } from '../src/mine/mineObstacle';
import { toolFor, weakness } from '../src/mine/toolStrength';
import { STONE_PRESETS } from '../src/stones/presets';
import { PRESET_WORLDS } from '../src/ui/LibraryPanel';

const cliff: StageRock = { breadth: 20, triangles: 60000, solid: true };
const boulder: StageRock = { breadth: 2, triangles: 4000, solid: false };
const generated = { formation: true, scanned: false };

describe('what can be mined', () => {
  it('is any generated cliff, and any rock of a size to break', () => {
    expect(mineObstacle([cliff], generated)).toBeUndefined();
    expect(mineObstacle([boulder], { formation: false, scanned: false })).toBeUndefined();
    expect(mineObstacle([{ ...cliff, solid: false }, boulder], { formation: true, scanned: true })).toBeUndefined();
  });

  it('is not a scanned cliff, packed columns or a giant boulder, and says why', () => {
    expect(mineObstacle([cliff], { formation: true, scanned: true })).toBe('scanned');
    expect(mineObstacle([{ ...cliff, solid: false }], generated)).toBe('packed');
    expect(mineObstacle([cliff], { formation: false, scanned: false })).toBe('large');
  });

  it.each(Object.keys(MATERIAL_CONFIG.materials))('has a tool for %s', (material) => {
    for (const tool of Object.keys(MATERIAL_CONFIG.tools)) {
      expect(weakness(toolFor(material, tool), material)).toBeUndefined();
    }
  });

  it('keeps a tool that is strong enough', () => {
    expect(toolFor('granite', 'hammer')).toBe('hammer');
    expect(toolFor('diamond', 'hammer')).toBe('beam');
  });
});

it('every preset stands in the menu of worlds', () => {
  const listed = new Set(PRESET_WORLDS.flatMap(({ presets }) => presets.map(({ id }) => id)));
  expect(STONE_PRESETS.filter(({ id }) => !listed.has(id)).map(({ id }) => id)).toEqual([]);
});
