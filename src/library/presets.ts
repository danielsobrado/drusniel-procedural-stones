import { LAB_CONFIG } from '../config/labConfig';
import { LOOKS_CONFIG } from '../config/looksConfig';
import { overrideStages, presetStages, type StageOverrides } from '../stones/LookTuning';
import type { RockSource } from '../stones/RockSource';
import { createDefaultStages, type StoneStage } from '../stones/StoneStages';
import {
  STONE_PRESETS,
  type StonePreset,
  type StonePresetStageOverride
} from '../stones/presets';
import {
  normalizeStoneAssetRecipe,
  type StoneAssetRecipeV1
} from './StoneAssetRecipe';
import { normalizeRockRecipe, type RockCluster, type RockGroundSettings, type RockRecipe } from './RockRecipe';

export type StoneAssetRecipeOverrides = Partial<Omit<StoneAssetRecipeV1, 'version'>>;
export type { StonePreset, StonePresetStageOverride };

function clonePreset(preset: StonePreset): StonePreset {
  const stages = preset.stages === undefined
    ? undefined
    : Object.fromEntries(
        Object.entries(preset.stages).map(([kind, override]) => [
          kind,
          override === undefined
            ? undefined
            : {
                ...override,
                params: override.params === undefined ? undefined : { ...override.params }
              }
        ])
      ) as StonePreset['stages'];
  return {
    ...preset,
    tags: [...preset.tags],
    stages
  };
}

function applyStageOverrides(
  stages: readonly StoneStage[],
  overrides: StonePreset['stages']
): StoneStage[] {
  return stages.map((stage) => {
    const override = overrides?.[stage.kind];
    return {
      kind: stage.kind,
      enabled: override?.enabled ?? stage.enabled,
      params: { ...stage.params, ...override?.params }
    };
  });
}

export function listStonePresets(): readonly StonePreset[] {
  return STONE_PRESETS.map(clonePreset);
}

export function getStonePreset(id: string): StonePreset | undefined {
  const preset = STONE_PRESETS.find((candidate) => candidate.id === id);
  return preset === undefined ? undefined : clonePreset(preset);
}

export function createStoneRecipeFromPreset(
  id: string,
  overrides: StoneAssetRecipeOverrides = {}
): StoneAssetRecipeV1 {
  const preset = getStonePreset(id);
  if (preset === undefined) {
    throw new Error(`Unknown stone preset "${id}".`);
  }
  const stages = applyStageOverrides(createDefaultStages(), preset.stages);
  return normalizeStoneAssetRecipe({
    version: 1,
    archetype: preset.archetype,
    seed: preset.seed,
    quality: true,
    paletteKey: preset.paletteKey,
    valueScale: preset.valueScale ?? 1,
    textureKey: preset.textureKey,
    stages,
    ...overrides
  });
}

/** Changes to a preset; anything left out keeps the preset's value. */
export interface RockRecipeOverrides
  extends Partial<Omit<RockRecipe, 'format' | 'version' | 'stages' | 'cluster' | 'formation' | 'paths' | 'ground' | 'source' | 'material'>> {
  /** Changes to the preset's material; `null` for plain rock. */
  readonly material?: Partial<RockRecipe['material'] & object> | null;
  readonly source?: Partial<RockSource>;
  readonly stages?: StageOverrides;
  readonly cluster?: Partial<RockCluster>;
  readonly formation?: Partial<RockRecipe['formation']>;
  readonly paths?: Partial<RockRecipe['paths']>;
  readonly ground?: Partial<RockGroundSettings>;
}

/** The recipe of a preset, as the Lab shows it. */
export function createRockRecipe(presetId: string, overrides: RockRecipeOverrides = {}): RockRecipe {
  const preset = STONE_PRESETS.find(({ id }) => id === presetId);
  if (preset === undefined) {
    throw new RangeError(
      `Unknown rock preset "${presetId}". Expected one of: ${STONE_PRESETS.map(({ id }) => id).join(', ')}.`
    );
  }
  const { look = 'realistic', mode, archetype, seed, paletteKey, valueScale, textureKey } = preset;
  const { stages = {}, cluster, formation, paths, ground, source, material, ...rest } = overrides;
  const floor = Object.fromEntries(
    Object.entries(LAB_CONFIG.floor).map(([key, range]) => [key, range.default])
  );
  return normalizeRockRecipe({
    layout: mode ?? 'single',
    archetype,
    seed,
    look,
    paletteKey,
    valueScale,
    textureKey,
    scene: preset.scene,
    levels: preset.levels,
    ...rest,
    stages: overrideStages(presetStages(preset), stages),
    cluster: { ...preset.cluster, ...cluster },
    formation: { ...preset.formation, ...formation },
    paths: { ...preset.paths, ...paths },
    source: { ...preset.source, ...source },
    material: material === null ? null : { ...preset.material, ...material },
    ground: { ...floor, ...LOOKS_CONFIG.looks[look].floor, ...preset.floor, ...ground }
  });
}
