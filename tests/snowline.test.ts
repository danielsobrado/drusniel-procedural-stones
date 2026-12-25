import { describe, expect, it } from 'vitest';
import { FORMATION_CONFIG } from '../src/config/formationConfig';
import { heightOver } from '../src/world/stones/formation/DrawnRock';
import { generateFormation } from '../src/world/stones/formation/FormationMesh';
import { measureBluff } from '../src/world/stones/StoneBluff';
import { FRAYED, MANTLE_MARK } from '../src/world/stones/StoneMantle';

/** A step of rock 1 m wide: a wall, a level tread and another wall, with corners of its own on each face. */
const STEP = {
  positions: [0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1, 0, 1, 1, 1, 1, 1, 1, 1, 0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 2, 0, 0, 2, 0],
  normals: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1],
  indices: [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7, 8, 9, 10, 8, 10, 11]
};

describe('where snow ends on rock', () => {
  it('takes a level face among steep ones for steeper than it is', () => {
    const bluff = measureBluff(STEP.positions, STEP.normals, STEP.indices);
    expect(Math.min(...bluff.slice(4, 8))).toBeGreaterThan(0.2);
    expect(Math.max(...bluff.slice(0, 4), ...bluff.slice(8))).toBe(0);
  });

  it('leaves level ground as it is', () => {
    const bluff = measureBluff(STEP.positions.slice(12, 24), STEP.normals.slice(12, 24), [0, 1, 2, 0, 2, 3]);
    expect(Math.max(...bluff)).toBeCloseTo(0);
  });

  it('measures the height over drawn faces on both sides', () => {
    const height = heightOver([STEP], 0.2);
    expect(height(0.5, 1.05, 0.5)).toBeCloseTo(0.05);
    expect(height(0.5, 0.95, 0.5)).toBeCloseTo(-0.05);
    expect(height(0.5, 1.6, 0.5)).toBe(0.2);
  });

  it('marks layers of snow that thin out, and no others', () => {
    const controls = { ...FORMATION_CONFIG.kinds['granite-tor'].defaults, detail: 0.4, snowpack: 0.2, cushion: 0.05 };
    const { pieces } = generateFormation('granite-tor', 3, controls);
    const marks = (kind: 'snow' | 'moss'): number[] => pieces.filter(({ grid }) => grid?.mantle === kind).flatMap(({ mesh }) => [...mesh.mosses]);
    const snow = marks('snow');
    expect(Math.max(...snow.slice(0, 5000))).toBe(MANTLE_MARK.snow);
    expect(snow.every((mark) => mark >= MANTLE_MARK.snow - FRAYED && mark <= MANTLE_MARK.snow)).toBe(true);
    expect(snow.filter((mark) => mark < MANTLE_MARK.snow - 0.5).length).toBeGreaterThan(20);
    expect(marks('moss').every((mark) => mark === MANTLE_MARK.moss)).toBe(true);
  });
});
