import { FORMATION_CONFIG, isFormationId } from '../config/formationConfig';
import { BACKDROP_SKYLINE, LOOKS_CONFIG } from '../config/looksConfig';
import type { StoneStyle } from '../world/stones/StoneLayerShader';
import { presetStages, tuneStagesForLook } from '../stones/LookTuning';
import { STONE_PRESETS, type StonePreset } from '../stones/presets';
import { createDefaultProject, normalizeProject, type ProjectState } from './ProjectState';

/** Switch the shading style and tune the stages and floor that support it. */
export function applyLook(draft: ProjectState, style: StoneStyle): void {
  draft.surface.style = style;
  Object.assign(draft.floor, LOOKS_CONFIG.looks[style].floor);
  draft.stages = tuneStagesForLook(draft.stages, style);
}

/** Load a preset with its floor, light and sky over a project. */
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
  draft.surface.backdrop = preset.backdrop ?? 'sky';
  draft.surface.skyline = preset.skyline ?? BACKDROP_SKYLINE;
  draft.environment = preset.environment ?? 'gallery';
  const defaults = createDefaultProject();
  draft.surface.sky = preset.sky ?? defaults.surface.sky;
  Object.assign(draft.light, defaults.light, preset.light);
  if (isFormationId(preset.archetype)) {
    Object.assign(draft.formation, FORMATION_CONFIG.kinds[preset.archetype].defaults, preset.formation);
  }
  Object.assign(draft.floor, defaults.floor);
  applyLook(draft, preset.look ?? 'realistic');
  draft.stages = presetStages(preset);
  Object.assign(draft.floor, preset.floor);
  draft.mode = preset.mode ?? (draft.mode === 'cluster' ? 'single' : draft.mode);
  Object.assign(draft.cluster, preset.cluster);
}

const startingPoints = new Map<string, ProjectState>();

/** The untouched project behind a state: its preset over the defaults, for its kind of rock. */
export function startingPoint({ presetId, archetype }: ProjectState): ProjectState {
  const formation = isFormationId(archetype) ? archetype : undefined;
  const key = `${presetId}:${formation}`;
  let start = startingPoints.get(key);
  if (start === undefined) {
    const draft = createDefaultProject();
    const preset = STONE_PRESETS.find(({ id }) => id === presetId);
    if (preset !== undefined) {
      applyPresetToDraft(draft, preset);
    }
    if (formation !== undefined && draft.archetype !== formation) {
      draft.archetype = formation;
      Object.assign(draft.formation, FORMATION_CONFIG.kinds[formation].defaults);
    }
    // Projects hold values inside their ranges, so the comparison must too.
    start = normalizeProject(draft);
    startingPoints.set(key, start);
  }
  return start;
}
