import { describe, expect, it } from 'vitest';
import {
  createStoneRecipeFromPreset,
  generateStoneFromAssetRecipe,
  listStonePresets
} from '../src/library/index';

describe('public presets', () => {
  it('ships some', () => {
    expect(listStonePresets().length).toBeGreaterThan(0);
  });

  it.each(listStonePresets().map(({ id }) => id))('generates %s', (id) => {
    const generated = generateStoneFromAssetRecipe(createStoneRecipeFromPreset(id));
    expect(generated.mesh.metrics.vertexCount).toBeGreaterThan(0);
    expect(Number.isFinite(generated.mesh.metrics.fingerprint)).toBe(true);
  });

  it('returns copies instead of exposing mutable internal preset data', () => {
    const first = listStonePresets();
    const originalTagCount = first[0].tags.length;
    (first[0].tags as string[]).push('consumer-mutation');
    expect(listStonePresets()[0].tags).toHaveLength(originalTagCount);
  });

  it('supports deterministic recipe overrides', () => {
    const recipe = createStoneRecipeFromPreset('mossy-river-boulder', { seed: 99 });
    expect(recipe.seed).toBe(99);
    expect(generateStoneFromAssetRecipe(recipe).assetRecipe).toEqual(recipe);
  });
});
