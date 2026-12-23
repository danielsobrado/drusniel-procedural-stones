import { describe, expect, it } from 'vitest';
import { applyPresetToDraft } from '../src/app/PresetDraft';
import { createDefaultProject, normalizeProject } from '../src/app/ProjectState';
import { FORMATION_CONFIG, isFormationId, torLayoutOf } from '../src/config/formationConfig';
import { resolveSheeting, resolveSnow } from '../src/stones/StoneLayerSettings';
import { createDefaultStages } from '../src/stones/StoneStages';
import { WORLD_PRESETS } from '../src/stones/presets/worlds';
import { stoneLayerDefines, type StoneLayers } from '../src/world/stones/StoneLayerShader';
import { MANTLE_MARK } from '../src/world/stones/StoneMantle';
import { generateFormation } from '../src/world/stones/formation/FormationMesh';

const TRIANGLE_BUDGET = 200_000;

describe('composed worlds', () => {
  it.each(WORLD_PRESETS)('keeps every setting of $id in range', (preset) => {
    const draft = createDefaultProject();
    applyPresetToDraft(draft, preset);
    expect(normalizeProject(draft)).toEqual(draft);
  });

  it.each(WORLD_PRESETS)('builds $id within its triangle budget', ({ archetype, seed }) => {
    if (!isFormationId(archetype)) {
      throw new Error(`${archetype} is not a formation.`);
    }
    const { pieces } = generateFormation(archetype, seed);
    const triangles = pieces.reduce((sum, { mesh }) => sum + mesh.metrics.triangleCount, 0);
    expect(triangles).toBeGreaterThan(0);
    expect(triangles).toBeLessThan(TRIANGLE_BUDGET);
  });

  it('gives each massed kind its own layout and leaves the tor alone', () => {
    expect(torLayoutOf('granite-tor')).toEqual(FORMATION_CONFIG.layout.tor);
    const controls = FORMATION_CONFIG.kinds['leaning-stack'].defaults;
    expect(resolveSheeting('leaning-stack', controls)?.tilt).toEqual(torLayoutOf('leaning-stack').sheeting.tilt);
    expect(resolveSheeting('hero-cliff', controls)).toBeUndefined();
  });

  it.each([
    ['cushion', 'stepped-blocks', MANTLE_MARK.moss],
    ['snowpack', 'cleft-crag', MANTLE_MARK.snow]
  ] as const)('lays a %s over %s as meshes of its own', (control, id, mark) => {
    const controls = { ...FORMATION_CONFIG.kinds[id].defaults, columns: 2, rubble: 0, detail: 0.5 };
    const build = (depth: number) => generateFormation(id, 3, { ...controls, [control]: depth }).pieces;
    const bare = build(0);
    const covered = build(0.1);
    expect(bare.every(({ mesh }) => mesh.mosses.every((moss) => moss >= 0 && moss <= 1))).toBe(true);
    expect(covered.slice(0, bare.length).map(({ mesh }) => mesh.metrics.fingerprint)).toEqual(
      bare.map(({ mesh }) => mesh.metrics.fingerprint)
    );
    const mantles = covered.slice(bare.length);
    expect(mantles.length).toBeGreaterThan(0);
    expect(mantles.every(({ mesh }) => mesh.mosses.every((moss) => moss === mark))).toBe(true);
  });

  it('grows snow from torn patches into pillows on every kind of formation', () => {
    const coverOf = (id: 'cleft-crag' | 'mossy-ledges', snowPillow: number, snowpack: number): number => {
      const { pieces } = generateFormation(id, 3, {
        ...FORMATION_CONFIG.kinds[id].defaults, rubble: 0, detail: 0.4, snowpack, snowPillow
      });
      return pieces
        .filter(({ mesh }) => mesh.mosses[0] === MANTLE_MARK.snow)
        .reduce((sum, { mesh }) => sum + mesh.metrics.triangleCount, 0);
    };
    expect(coverOf('mossy-ledges', 1, 0)).toBe(0);
    expect(coverOf('mossy-ledges', 1, 0.4)).toBeGreaterThan(0);
    expect(coverOf('cleft-crag', 1, 0.4)).toBeGreaterThan(coverOf('cleft-crag', 0, 0.07));
  });

  it('leaves every older formation bare', () => {
    const laid = Object.entries(FORMATION_CONFIG.kinds)
      .filter(([, { defaults }]) => defaults.cushion + defaults.snowpack > 0)
      .map(([id]) => id);
    expect(laid.sort()).toEqual(['cleft-crag', 'ice-blocks', 'snowy-knolls', 'stepped-blocks']);
  });

  it('compiles wind-torn snow only when it is asked for', () => {
    const definesAt = (tatter: number): string => {
      const stages = createDefaultStages().map((stage) =>
        stage.kind === 'snow' ? { ...stage, enabled: true, params: { ...stage.params, tatter } } : stage
      );
      const layers: StoneLayers = {
        style: 'realistic', bands: 3, debugView: 'none', maxSlope: 46, snow: resolveSnow(stages)
      };
      return stoneLayerDefines(layers);
    };
    expect(definesAt(0)).not.toContain('STONE_SNOW_TATTER');
    expect(definesAt(0.5)).toContain('STONE_SNOW_TATTER');
  });
});
