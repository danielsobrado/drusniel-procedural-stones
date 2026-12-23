import { LOOKS_CONFIG } from '../config/looksConfig';
import type { StoneStyle } from '../world/stones/StoneStyle';
import type { StonePreset } from './presets';
import { createDefaultStages, type StoneStage, type StoneStageKind } from './StoneStages';

/** Changes to some stages, by kind; everything left out stays as it is. */
export type StageOverrides = Readonly<
  Partial<
    Record<StoneStageKind, { readonly enabled?: boolean; readonly params?: Readonly<Record<string, number>> }>
  >
>;

export function overrideStages(stages: readonly StoneStage[], overrides: StageOverrides): StoneStage[] {
  return stages.map(({ kind, enabled, params }) => {
    const override = overrides[kind];
    const known = Object.entries(override?.params ?? {}).filter(
      ([key, value]) => key in params && Number.isFinite(value)
    );
    return {
      kind,
      enabled: override?.enabled ?? enabled,
      params: { ...params, ...Object.fromEntries(known) }
    };
  });
}

/** Stages with the settings that support a look. */
export function tuneStagesForLook(stages: readonly StoneStage[], look: StoneStyle): StoneStage[] {
  return overrideStages(stages, LOOKS_CONFIG.looks[look].stages);
}

/** The stages a preset stands for: defaults, then its look, then its own values. */
export function presetStages(preset: Pick<StonePreset, 'look' | 'stages'>): StoneStage[] {
  return overrideStages(
    tuneStagesForLook(createDefaultStages(), preset.look ?? 'realistic'),
    preset.stages ?? {}
  );
}
