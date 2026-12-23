import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { applyPresetToDraft } from '../src/app/PresetDraft';
import { createDefaultProject, normalizeProject } from '../src/app/ProjectState';
import { DRESSING_CONFIG, type SprigShape } from '../src/config/dressingConfig';
import { LOOKS_CONFIG } from '../src/config/looksConfig';
import { ROCK_TEXTURE_CONFIG } from '../src/config/rockTextureConfig';
import { scatterCover } from '../src/dressing/GroundScatter';
import { scatterMoss } from '../src/dressing/MossScatter';
import { bakeOcclusion } from '../src/dressing/RockOcclusion';
import { sprigGeometry } from '../src/dressing/SprigGeometry';
import { STONE_PRESETS } from '../src/stones/presets';
import { FORMATION_CONFIG } from '../src/config/formationConfig';
import { sampleSheets } from '../src/world/stones/StoneSheeting';
import { generateFormation } from '../src/world/stones/formation/FormationMesh';
import { torSheeting } from '../src/world/stones/formation/TorLayout';
import { resolveCarpet } from '../src/stones/StoneLayerSettings';
import { createDefaultStages } from '../src/stones/StoneStages';
import { mossAmount } from '../src/world/stones/StoneMossField';

const BUDGET = 4000;

function finish<T>(work: Generator<void, T>): T {
  for (;;) {
    const step = work.next();
    if (step.done) {
      return step.value;
    }
  }
}

function sphere(moss: number): { geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 } {
  const geometry = new THREE.SphereGeometry(1, 24, 16);
  const count = geometry.getAttribute('position').count;
  const fill = (value: number): THREE.BufferAttribute =>
    new THREE.BufferAttribute(new Float32Array(count).fill(value), 1);
  geometry.setAttribute('stoneMoss', fill(moss));
  geometry.setAttribute('stoneGrowthSeed', fill(0.2));
  return { geometry, matrix: new THREE.Matrix4().makeTranslation(0, 1.5, 0) };
}

function carpet() {
  const result = resolveCarpet(createDefaultStages(), 'realistic');
  if (result === undefined) {
    throw new Error('Moss is on by default.');
  }
  return { ...result, cover: 0.6 };
}

describe('moss', () => {
  const growth = { cover: 0.5, patchiness: 0.7, patchSize: 0.7, ledges: 0, lip: 0, layered: 0 };
  const share = (up: number, cover: number): number => {
    let sum = 0;
    for (let index = 0; index < 400; index += 1) {
      const site = { x: index * 0.37, y: index * 0.11, z: index * 0.23, up, occlusion: 0 };
      sum += mossAmount(site, { ...growth, cover }) / 400;
    }
    return sum;
  };

  it('prefers ledges to overhangs and spreads with cover', () => {
    expect(share(1, 0.5)).toBeGreaterThan(share(0, 0.5));
    expect(share(0, 0.5)).toBeGreaterThan(share(-1, 0.5));
    expect(share(1, 0.7)).toBeGreaterThan(share(1, 0.3));
    expect(share(1, 0)).toBe(0);
  });

  it('plants the same fronds each time, within budget and on the stone', () => {
    const first = finish(scatterMoss([sphere(1)], carpet(), BUDGET));
    const second = finish(scatterMoss([sphere(1)], carpet(), BUDGET));
    const { count, roots } = first.cushion;
    expect(count).toBeGreaterThan(100);
    expect(count + first.fringe.count).toBeLessThanOrEqual(BUDGET);
    expect(second.cushion.roots).toEqual(roots);
    expect(second.fringe.roots).toEqual(first.fringe.roots);
    for (let index = 0; index < count; index += 1) {
      const [x, y, z] = roots.slice(index * 4, index * 4 + 3);
      expect(Math.hypot(x, y - 1.5, z)).toBeGreaterThan(0.95);
      expect(Math.hypot(x, y - 1.5, z)).toBeLessThan(1.1);
    }
  });

  it('leaves a stone without moss bare', () => {
    expect(finish(scatterMoss([sphere(0)], carpet(), BUDGET)).cushion.count).toBe(0);
  });

  it('plants nothing when the budget could only sprinkle', () => {
    expect(finish(scatterMoss([sphere(1)], carpet(), 20)).cushion.count).toBe(0);
  });
});

describe('granite tor', () => {
  const controls = { ...FORMATION_CONFIG.kinds['granite-tor'].defaults, detail: 0.35 };

  it('repeats by seed and follows its controls', () => {
    const shape = (changes = {}): number[] =>
      generateFormation('granite-tor', 4, { ...controls, ...changes }).pieces.map(
        ({ mesh }) => mesh.metrics.fingerprint
      );
    const first = shape();
    expect(shape()).toEqual(first);
    expect(shape({ ledgeHeight: 0.9 })).not.toEqual(first);
    expect(shape({ columns: 2, rubble: 0 })).toHaveLength(2);
  });

  it('steps sheets back only below open joints', () => {
    const sheets = torSheeting(controls);
    const sample = { recess: 0, below: 0, open: 0 };
    let stepped = 0;
    for (let index = 0; index < 400; index += 1) {
      const [x, y, z] = [(index % 20) * 0.7, index * 0.02, (index % 7) * 0.9];
      sampleSheets(x, y, z, { ...sheets, open: 0 }, sample);
      expect(sample.recess).toBe(0);
      sampleSheets(x, y, z, { ...sheets, open: 1 }, sample);
      stepped += sample.recess > 0.05 ? 1 : 0;
      expect(sample.recess).toBeLessThanOrEqual(1.25);
    }
    expect(stepped).toBeGreaterThan(100);
  });
});

describe('ground cover', () => {
  it('never grows beneath a stone', () => {
    const list = finish(
      scatterCover(
        DRESSING_CONFIG.cover.grass[0],
        {
          reach: 1,
          heightAt: () => 0,
          lightAt: () => 1,
          clearanceAt: (x, z) => Math.max(0, Math.hypot(x, z) - 1)
        },
        { amount: 0.1, size: 1 },
        0
      )
    );
    expect(list.count).toBeGreaterThan(50);
    for (let index = 0; index < list.count; index += 1) {
      expect(Math.hypot(list.roots[index * 4], list.roots[index * 4 + 2])).toBeGreaterThan(1);
    }
  });

  it('builds every configured shape and names real grounds', () => {
    for (const [ground, layers] of Object.entries(DRESSING_CONFIG.cover)) {
      expect(ROCK_TEXTURE_CONFIG.grounds).toHaveProperty(ground);
      for (const shape of new Set<SprigShape>(layers.map((layer) => layer.shape))) {
        const { positions, rises, indices } = sprigGeometry(shape);
        expect(positions).toHaveLength(rises.length * 3);
        expect(positions.every(Number.isFinite)).toBe(true);
        expect(Math.max(...indices)).toBeLessThan(rises.length);
      }
    }
  });
});

describe('baked occlusion', () => {
  it('darkens the underside near the ground and leaves the crown open', () => {
    const source = sphere(1);
    const [values] = finish(
      bakeOcclusion([source], { rays: 20000, reach: 1, groundAt: () => 0.45 })
    );
    const last = values.length - 1;
    expect(values[0]).toBeLessThan(0.05);
    expect(values[last]).toBeGreaterThan(0.4);
  });
});

describe('scene settings', () => {
  it('leaves projects saved without them as they were', () => {
    const { floor, stages, surface } = normalizeProject({ version: 1 });
    expect(floor.cover).toBe(0);
    expect(floor.hills).toBe(0);
    expect(surface.quality).toBe('auto');
    expect(stages.find(({ kind }) => kind === 'patina')?.enabled).toBe(false);
  });

  it('opens projects saved with the retired tor rocks as the granite tor', () => {
    const project = normalizeProject({ archetype: 'tor-dome', mode: 'cluster' });
    expect(project.archetype).toBe('granite-tor');
    expect(project.formation.height).toBe(FORMATION_CONFIG.kinds['granite-tor'].defaults.height);
  });

  it('only names known skies and controls in presets', () => {
    for (const preset of STONE_PRESETS) {
      const draft = createDefaultProject();
      const lightKeys = Object.keys(draft.light);
      applyPresetToDraft(draft, preset);
      expect(ROCK_TEXTURE_CONFIG.skies).toHaveProperty(draft.surface.sky);
      expect(Object.keys(draft.light)).toEqual(lightKeys);
      const { floor, light, stages, surface } = normalizeProject(draft);
      expect({ floor, light, stages, surface }).toEqual({
        floor: draft.floor,
        light: draft.light,
        stages: draft.stages,
        surface: draft.surface
      });
    }
    expect(LOOKS_CONFIG.looks.realistic.stages.patina?.enabled).toBe(true);
  });
});
