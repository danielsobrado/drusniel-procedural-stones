import { describe, expect, it } from 'vitest';
import { FRACTURED_ROCK_CONFIG, fracturedRocksInFamily } from '../src/config/fracturedRockConfig';
import { ROCK_TEXTURE_CONFIG, ROCK_TEXTURE_KEYS } from '../src/config/rockTextureConfig';
import {
  FACETED_ROCK_IDS,
  FORMATION_IDS,
  FRACTURED_ROCK_IDS,
  STONE_ARCHETYPE_IDS,
  STONE_FORM_IDS,
  createStoneRecipeFromPreset,
  generateStone,
  generateStoneFromAssetRecipe,
  listStonePresets,
  normalizeStoneAssetRecipe
} from '../src/library/index';
import { composeTor } from '../src/stones/TorComposition';
import { normalizeProject } from '../src/app/ProjectState';

const SHIPPED_TEXTURES = Object.keys(import.meta.glob('../public/textures/rocks/*.webp'));
const ICOSAHEDRON_FACES = 20;

function triangles(detail: number): number {
  return ICOSAHEDRON_FACES * (detail + 1) ** 2;
}

function edgeUses(indices: ArrayLike<number>): number[] {
  const uses = new Map<string, number>();
  for (let index = 0; index < indices.length; index += 1) {
    const from = indices[index];
    const to = indices[index % 3 === 2 ? index - 2 : index + 1];
    const key = from < to ? `${from}:${to}` : `${to}:${from}`;
    uses.set(key, (uses.get(key) ?? 0) + 1);
  }
  return [...uses.values()];
}

describe('configuration', () => {
  it('defines exactly the rocks and scans the code names', () => {
    expect(Object.keys(FRACTURED_ROCK_CONFIG.rocks)).toEqual([...FRACTURED_ROCK_IDS]);
    expect(Object.keys(ROCK_TEXTURE_CONFIG.surfaces)).toEqual([...ROCK_TEXTURE_KEYS]);
  });
});

describe('fractured rocks', () => {
  it('extends the stone forms without touching the clipped archetypes', () => {
    expect(STONE_ARCHETYPE_IDS).toHaveLength(6);
    expect(STONE_FORM_IDS).toEqual([
      ...STONE_ARCHETYPE_IDS,
      ...FRACTURED_ROCK_IDS,
      ...FACETED_ROCK_IDS,
      ...FORMATION_IDS
    ]);
  });

  it.each(FRACTURED_ROCK_IDS)('generates a grounded watertight %s', (archetype) => {
    const { mesh } = generateStone({ archetype, seed: 77 });
    expect(mesh.positions.every(Number.isFinite)).toBe(true);
    expect(mesh.normals.every(Number.isFinite)).toBe(true);
    expect(edgeUses(mesh.indices).every((uses) => uses === 2)).toBe(true);
    const heights = mesh.positions.filter((_, index) => index % 3 === 1);
    expect(Math.min(...heights)).toBeCloseTo(0, 5);
    for (const stream of [mesh.tones, mesh.wears, mesh.mosses, mesh.minerals, mesh.cavities]) {
      expect(stream).toHaveLength(mesh.metrics.vertexCount);
      expect(stream.every((value) => value >= 0 && value <= 1)).toBe(true);
    }
  });

  it('keeps the dimensions authored in drusniel-world-builder at seed 0', () => {
    const { metrics } = generateStone({
      archetype: 'alpine-granite-block',
      seed: 0,
      detail: 5
    }).mesh;
    expect(metrics.vertexCount).toBe(362);
    expect(metrics.height).toBeCloseTo(1.79077, 4);
    expect(metrics.footprintRadius).toBeCloseTo(1.56254, 4);
  });

  it('is deterministic per seed and varies between seeds', () => {
    const fingerprint = (seed: number): number =>
      generateStone({ archetype: 'crag-massif', seed }).mesh.metrics.fingerprint;
    expect(fingerprint(12)).toBe(fingerprint(12));
    expect(fingerprint(12)).not.toBe(fingerprint(13));
  });

  it('honours and bounds the requested level of detail', () => {
    const count = (detail: number): number =>
      generateStone({ archetype: 'crag-slab', seed: 1, detail }).mesh.metrics.triangleCount;
    expect(count(3)).toBe(triangles(3));
    expect(count(1000)).toBe(triangles(FRACTURED_ROCK_CONFIG.mesh.maxDetail));
  });

  it('applies the shape stages', () => {
    const recipe = normalizeStoneAssetRecipe({ archetype: 'crag-cleft', seed: 3 });
    const tall = normalizeStoneAssetRecipe({
      ...recipe,
      stages: [{ kind: 'shape', params: { heightScale: 2 } }]
    });
    expect(generateStoneFromAssetRecipe(tall).mesh.metrics.height).toBeCloseTo(
      generateStoneFromAssetRecipe(recipe).mesh.metrics.height * 2,
      4
    );
    const smooth = normalizeStoneAssetRecipe({
      ...recipe,
      stages: ['cuts', 'chips', 'indentation', 'fracture-relief'].map((kind) => ({
        kind,
        enabled: false
      }))
    });
    expect(generateStoneFromAssetRecipe(smooth).mesh.positions.every(Number.isFinite)).toBe(true);
  });
});

describe('rock textures', () => {
  it.each(ROCK_TEXTURE_KEYS)('ships every map of %s', (key) => {
    const { file: name } = ROCK_TEXTURE_CONFIG.surfaces[key];
    for (const file of ['color', 'normal', 'arm'].map((map) => `${name}-${map}.webp`)) {
      expect(SHIPPED_TEXTURES).toContain(
        `../public/${ROCK_TEXTURE_CONFIG.directory.replace('./', '')}/${file}`
      );
    }
  });

  it('leaves projects and recipes saved before the texture stage untextured', () => {
    const stages = [{ kind: 'cuts', enabled: true, params: {} }];
    for (const saved of [normalizeProject({ stages }), normalizeStoneAssetRecipe({ stages })]) {
      expect(saved.stages.find((stage) => stage.kind === 'texture')?.enabled).toBe(false);
    }
  });

  it('carries the preset scan into the recipe', () => {
    expect(createStoneRecipeFromPreset('sandstone-ledge').textureKey).toBe('crag');
    expect(listStonePresets().every((preset) => STONE_FORM_IDS.includes(preset.archetype))).toBe(true);
  });
});

describe('tors', () => {
  const settings = { seed: 11, budget: 12, radius: 14, aspect: 0.75 };

  it('composes one family deterministically within reach', () => {
    const tor = composeTor('sandstone-strata-block', settings);
    expect(tor).toEqual(composeTor('sandstone-strata-block', settings));
    expect(tor.filter((stone) => !stone.debris)).toHaveLength(settings.budget);
    const family = fracturedRocksInFamily('sedimentarySandstone');
    const reach = settings.radius * FRACTURED_ROCK_CONFIG.tor.screeReach[1];
    for (const stone of tor) {
      expect(family).toContain(stone.rock);
      expect(Math.hypot(stone.x, stone.z)).toBeLessThanOrEqual(reach);
    }
  });
});
