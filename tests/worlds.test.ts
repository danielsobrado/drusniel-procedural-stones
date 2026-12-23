import { describe, expect, it } from 'vitest';
import { applyPresetToDraft } from '../src/app/PresetDraft';
import { createDefaultProject, normalizeProject } from '../src/app/ProjectState';
import { FORMATION_CONFIG, isFormationId, torLayoutOf } from '../src/config/formationConfig';
import { resolveSheeting, resolveSnow } from '../src/stones/StoneLayerSettings';
import { createDefaultStages } from '../src/stones/StoneStages';
import { WORLD_PRESETS } from '../src/stones/presets/worlds';
import { stoneLayerDefines, type StoneLayers } from '../src/world/stones/StoneLayerShader';
import { generateFormation } from '../src/world/stones/formation/FormationMesh';

const TRIANGLE_BUDGET = 350_000;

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
