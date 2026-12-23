import { createDefaultStages } from '../stones/StoneStages';
import { LOOKS_CONFIG } from '../config/looksConfig';
import type { StoneStyle } from '../world/stones/StoneLayerShader';
import { STONE_PRESETS, type StonePreset } from '../stones/presets';
import { createDefaultProject, normalizeProject, type ProjectState } from './ProjectState';

/** Switch the shading style and tune the stages and floor that support it. */
export function applyLook(draft: ProjectState, style: StoneStyle): void {
  const { stages, floor } = LOOKS_CONFIG.looks[style];
  draft.surface.style = style;
  Object.assign(draft.floor, floor);
  for (const stage of draft.stages) {
    const tuning = stages[stage.kind];
    stage.enabled = tuning?.enabled ?? stage.enabled;
    Object.assign(stage.params, tuning?.params);
  }
}

/** Load a preset over a project, keeping the scene around the stone. */
export function applyPresetToDraft(draft: ProjectState, preset: StonePreset): void {
  draft.presetId = preset.id;
  draft.archetype = preset.archetype;
  draft.modelKey = null;
  draft.sculptLayer = null;
  draft.paletteKey = preset.paletteKey;
  draft.seed = preset.seed;
  if (preset.valueScale !== undefined) {
    draft.valueScale = preset.valueScale;
  }
  if (preset.textureKey !== undefined) {
    draft.textureKey = preset.textureKey;
  }
  draft.stages = createDefaultStages();
  draft.surface.backdrop = preset.backdrop ?? 'sky';
  draft.environment = preset.environment ?? 'gallery';
  Object.assign(draft.floor, createDefaultProject().floor);
  applyLook(draft, preset.look ?? 'realistic');
  Object.assign(draft.floor, preset.floor);
  draft.mode = preset.mode ?? (draft.mode === 'cluster' ? 'single' : draft.mode);
  Object.assign(draft.cluster, preset.cluster);
  if (preset.stages === undefined) {
    return;
  }
  for (const [kind, override] of Object.entries(preset.stages)) {
    const stage = draft.stages.find((entry) => entry.kind === kind);
    if (stage === undefined || override === undefined) {
      continue;
    }
    if (override.enabled !== undefined) {
      stage.enabled = override.enabled;
    }
    if (override.params !== undefined) {
      for (const [key, value] of Object.entries(override.params)) {
        if (key in stage.params && Number.isFinite(value)) {
          stage.params[key] = value;
        }
      }
    }
  }
}

const startingPoints = new Map<string | null, ProjectState>();

/** The untouched project behind a state: its preset over the defaults. */
export function startingPoint({ presetId }: ProjectState): ProjectState {
  let start = startingPoints.get(presetId);
  if (start === undefined) {
    start = createDefaultProject();
    const preset = STONE_PRESETS.find(({ id }) => id === presetId);
    if (preset !== undefined) {
      applyPresetToDraft(start, preset);
    }
    // Projects hold values inside their ranges, so the comparison must too.
    start = normalizeProject(start);
    startingPoints.set(presetId, start);
  }
  return start;
}
