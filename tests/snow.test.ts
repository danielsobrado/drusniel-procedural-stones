import { describe, expect, it } from 'vitest';
import { applyPresetToDraft } from '../src/app/PresetDraft';
import { createDefaultProject, normalizeProject } from '../src/app/ProjectState';
import { DRESSING_CONFIG } from '../src/config/dressingConfig';
import { FORMATION_CONFIG, isFormationId, MANTLES, SNOW_BANK } from '../src/config/formationConfig';
import { sprigGeometry } from '../src/dressing/SprigGeometry';
import { scatterTrees, type TreeSettings } from '../src/dressing/TreeScatter';
import { duneHeight } from '../src/floor/Dunes';
import { shoreDepth } from '../src/floor/Shore';
import { SNOW_PRESETS } from '../src/stones/presets/snow';
import { isSnow } from '../src/world/stones/StoneMantle';
import type { SolidField } from '../src/world/stones/formation/DualContour';
import { bankMantle, MantleField } from '../src/world/stones/formation/MantleField';
import { generateFormation } from '../src/world/stones/formation/FormationMesh';

const TRIANGLE_BUDGET = 200_000;

function finish<T>(work: Generator<void, T>): T {
  for (;;) {
    const step = work.next();
    if (step.done) {
      return step.value;
    }
  }
}

describe('snow scenes', () => {
  it.each(SNOW_PRESETS)('keeps every setting of $id in range', (preset) => {
    const draft = createDefaultProject();
    applyPresetToDraft(draft, preset);
    expect(normalizeProject(draft)).toEqual(draft);
  });

  it.each(SNOW_PRESETS)('builds $id under snow within its triangle budget', ({ archetype, seed, formation }) => {
    if (!isFormationId(archetype)) {
      throw new Error(`${archetype} is not a formation.`);
    }
    const controls = { ...FORMATION_CONFIG.kinds[archetype].defaults, ...formation };
    const { pieces } = generateFormation(archetype, seed, controls);
    expect(pieces.reduce((sum, { mesh }) => sum + mesh.metrics.triangleCount, 0)).toBeLessThan(TRIANGLE_BUDGET);
    expect(pieces.some(({ mesh }) => isSnow(mesh.mosses[0]))).toBe(true);
  });

  it('bares steep sides as snow slips', () => {
    const coverAt = (snowSlip: number): number =>
      generateFormation('snowy-knolls', 3, {
        ...FORMATION_CONFIG.kinds['snowy-knolls'].defaults, rubble: 0, columns: 4, detail: 0.5, snowSlip
      }).pieces
        .filter(({ mesh }) => isSnow(mesh.mosses[0]))
        .reduce((sum, { mesh }) => sum + mesh.metrics.triangleCount, 0);
    expect(coverAt(0.4)).toBeLessThan(coverAt(0));
  });

  it('drops small scraps of snow and leaves the rock as it was', () => {
    const build = (snowTidy: number) => {
      const { pieces } = generateFormation('hero-cliff', 5, {
        ...FORMATION_CONFIG.kinds['hero-cliff'].defaults, moss: 0, cushion: 0, detail: 0.85, snowpack: 0.35, snowTidy
      });
      const lies = ({ mesh }: (typeof pieces)[number]): boolean => isSnow(mesh.mosses[0]);
      const triangles = (some: typeof pieces): number => some.reduce((sum, { mesh }) => sum + mesh.metrics.triangleCount, 0);
      return { snow: triangles(pieces.filter(lies)), rock: triangles(pieces.filter((piece) => !lies(piece))) };
    };
    const [torn, tidy] = [build(0), build(1)];
    expect(tidy.snow).toBeGreaterThan(0);
    expect(tidy.snow).toBeLessThan(torn.snow);
    expect(tidy.rock).toBe(torn.rock);
  });

  it('banks snow in the corner of a ledge and not along an upright crack', () => {
    // A floor below y = 0 that meets a wall beyond x = 0.
    const shape = (x: number, y: number): number => Math.min(y, -x);
    const rock = {
      parts: [0], bounds: { min: [-3, -3, -3], max: [3, 3, 3] }, slack: 0.1,
      boxOf: () => ({ min: [-3, -3, -3], max: [3, 3, 3] }), shape, surface: shape
    } as unknown as SolidField<number>;
    const cover = (x: number, amount: number): number => {
      const layer = new MantleField(rock, shape, bankMantle({ ...MANTLES.snow, lumps: 0, fray: 0 }, SNOW_BANK, amount), 0.2, 3);
      return Array.from({ length: 200 }, (_, step) => step * 0.01).filter((y) => layer.surface(x, y, 0, [0]) < 0).length;
    };
    expect(cover(-0.3, 1)).toBeGreaterThan(cover(-0.3, 0) * 1.2);
    expect(cover(-2.5, 1)).toBe(cover(-2.5, 0));
    const crack = (x: number, _y: number, z: number): number => Math.max(-x, z) * -1;
    const upright = new MantleField({ ...rock, shape: crack, surface: crack } as unknown as SolidField<number>, crack, bankMantle(MANTLES.snow, SNOW_BANK, 1), 0.2, 3);
    expect(upright.surface(0.02, 1, -0.02, [0])).toBeGreaterThan(crack(0.02, 1, -0.02));
  });
});

describe('snowy ground', () => {
  it('rolls crests over without moving or lowering them', () => {
    const dunes = { height: 5, length: 40, bearing: 1 };
    const alongWind = (softness: number): number[] =>
      Array.from({ length: 400 }, (_, step) => {
        const away = 200 + step * 0.1;
        return duneHeight(-Math.sin(1) * away, -Math.cos(1) * away, { ...dunes, softness }, 5);
      });
    const bend = (heights: number[]): number =>
      Math.max(...heights.slice(1, -1).map((height, at) => 2 * height - heights[at] - heights[at + 2]));
    expect(Math.max(...alongWind(1))).toBeCloseTo(Math.max(...alongWind(0)), 0);
    expect(bend(alongWind(1))).toBeLessThan(bend(alongWind(0)) / 3);
  });

  it('sinks the ground only beyond the shore', () => {
    const shore = { depth: 2, bearing: 0, start: 8 };
    expect(shoreDepth(0, 0, shore)).toBe(0);
    expect(shoreDepth(0, -30, shore)).toBe(0);
    expect(shoreDepth(0, 30, shore)).toBeGreaterThan(0.4);
    expect(shoreDepth(0, 30, { ...shore, depth: 0 })).toBe(0);
  });
});

describe('conifers', () => {
  const settings: TreeSettings = { amount: 1, size: 1, start: 1.2, bearing: Math.PI, arc: Math.PI, snow: 1 };
  const ground = { reach: 10, shoreAt: 0, heightAt: (x: number) => (x < 0 ? 1 : -1), lightAt: () => 1, clearanceAt: () => 50 };

  it('stand behind the stage, on dry ground and clear of each other', () => {
    const { near, far } = finish(scatterTrees(ground, settings));
    expect(near.count + far.count).toBeGreaterThan(10);
    expect(near.count + far.count).toBeLessThanOrEqual(DRESSING_CONFIG.trees.count);
    for (const { roots } of [near, far]) {
      for (let at = 0; at < roots.length; at += 4) {
        expect(roots[at]).toBeLessThan(0);
        expect(roots[at + 2]).toBeLessThan(0.01);
        expect(Math.hypot(roots[at], roots[at + 2])).toBeGreaterThanOrEqual(12);
      }
    }
    expect(finish(scatterTrees(ground, settings)).near.roots).toEqual(near.roots);
  });

  it('cost far less at a distance', () => {
    const cost = (shape: 'fir' | 'farFir'): number => sprigGeometry(shape).indices.length / 3;
    expect(cost('farFir') * 4).toBeLessThan(cost('fir'));
  });
});
