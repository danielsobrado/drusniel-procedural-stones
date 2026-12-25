import { FORMATION_CONFIG, isFormationId, type FormationId } from '../config/formationConfig';
import { AMBIENCE_CONFIG, PRESET_AMBIENCE, type Ambience } from '../config/ambienceConfig';
import { BACKDROP_SKYLINE, LOOKS_CONFIG } from '../config/looksConfig';
import type { StoneStyle } from '../world/stones/StoneLayerShader';
import { presetStages, tuneStagesForLook } from '../stones/LookTuning';
import { normalizeLevels } from '../stones/DetailLevels';
import { normalizePaths } from '../settlement/PathSettings';
import { normalizeMaterial } from '../mining/MaterialSettings';
import { SNOW_CONFIG } from '../config/snowConfig';
import { normalizeSnow } from '../snow/SnowSettings';
import { normalizeScene } from '../stones/SceneSize';
import { normalizeRockSource } from '../stones/RockSource';
import { STONE_PRESETS, type StonePreset } from '../stones/presets';
import { createDefaultProject, normalizeProject, type ProjectState } from './ProjectState';

/** Switch the shading style and tune the stages and floor that support it. */
export function applyLook(draft: ProjectState, style: StoneStyle): void {
  draft.surface.style = style;
  Object.assign(draft.floor, LOOKS_CONFIG.looks[style].floor);
  draft.stages = tuneStagesForLook(draft.stages, style);
}

type Setting = Partial<Omit<Ambience, 'label'>>;

/** Sky, light, weather and picture effects; whatever a setting leaves out returns to its default. */
function applySetting(draft: ProjectState, setting: Setting): void {
  const defaults = createDefaultProject();
  draft.surface.backdrop = setting.backdrop ?? defaults.surface.backdrop;
  draft.surface.skyline = setting.skyline ?? BACKDROP_SKYLINE;
  draft.surface.sky = setting.sky ?? defaults.surface.sky;
  draft.environment = setting.environment ?? defaults.environment;
  draft.cave.sky = setting.caveSky ?? defaults.cave.sky;
  draft.cave.lamp = setting.lamp ?? defaults.cave.lamp;
  Object.assign(draft.light, defaults.light, setting.light);
  Object.assign(draft.weather, defaults.weather, setting.weather);
  Object.assign(draft.post, defaults.post, setting.post);
}

/** A preset's own setting, over the ambience it names. */
function settingOf(preset: StonePreset | undefined): Setting {
  const named = preset?.ambience === undefined ? {} : AMBIENCE_CONFIG.ambiences[preset.ambience];
  const { backdrop, skyline, environment, sky, light } = preset ?? {};
  const base: Setting = backdrop === undefined ? named : { ...named, skyline: undefined };
  return {
    ...base,
    ...(backdrop && { backdrop }),
    ...(skyline && { skyline }),
    ...(environment && { environment }),
    ...(sky && { sky }),
    light: { ...base.light, ...light }
  };
}

/** Put an ambience round whatever rock is on stage; `preset` brings the preset's own back. */
export function applyAmbience(draft: ProjectState, key: string): void {
  draft.ambience = key;
  applySetting(
    draft,
    key === PRESET_AMBIENCE
      ? settingOf(STONE_PRESETS.find(({ id }) => id === draft.presetId))
      : AMBIENCE_CONFIG.ambiences[key]
  );
}

/** Load a preset with its floor, light and sky over a project. */
export function applyPresetToDraft(draft: ProjectState, preset: StonePreset): void {
  draft.presetId = preset.id;
  draft.archetype = preset.archetype;
  draft.modelKey = null;
  draft.sculptLayer = null;
  draft.mined = null;
  draft.paletteKey = preset.paletteKey;
  draft.seed = preset.seed;
  if (preset.valueScale !== undefined) {
    draft.valueScale = preset.valueScale;
  }
  if (preset.textureKey !== undefined) {
    draft.textureKey = preset.textureKey;
  }
  Object.assign(draft.cave, createDefaultProject().cave, preset.cave);
  draft.ambience = PRESET_AMBIENCE;
  applySetting(draft, settingOf(preset));
  if (isFormationId(preset.archetype)) {
    startFormation(draft, preset.archetype);
    Object.assign(draft.formation, preset.formation);
  }
  Object.assign(draft.floor, createDefaultProject().floor);
  applyLook(draft, preset.look ?? 'realistic');
  draft.stages = presetStages(preset);
  Object.assign(draft.floor, preset.floor);
  draft.snow = normalizeSnow({ ...SNOW_CONFIG.kinds[preset.snow?.kind ?? '']?.settings, ...preset.snow });
  draft.mode = preset.mode ?? (draft.mode === 'cluster' ? 'single' : draft.mode);
  Object.assign(draft.cluster, preset.cluster);
  draft.material = normalizeMaterial(preset.material);
  draft.scene = normalizeScene(preset.scene);
  draft.paths = normalizePaths(preset.paths);
  if (preset.levels !== undefined) {
    draft.levels = normalizeLevels(preset.levels);
  }
  // The chosen source stays while browsing presets; the kit is the preset's own.
  draft.source = { ...normalizeRockSource(preset.source), kind: preset.source?.kind ?? draft.source.kind, scope: draft.source.scope };
}

const startingPoints = new Map<string, ProjectState>();

/** The untouched project behind a state: its preset and ambience over the defaults, for its kind of rock. */
export function startingPoint({ presetId, archetype, ambience }: ProjectState): ProjectState {
  const formation = isFormationId(archetype) ? archetype : undefined;
  const key = `${presetId}:${formation}:${ambience}`;
  let start = startingPoints.get(key);
  if (start === undefined) {
    const draft = createDefaultProject();
    const preset = STONE_PRESETS.find(({ id }) => id === presetId);
    if (preset !== undefined) {
      applyPresetToDraft(draft, preset);
    }
    if (ambience !== PRESET_AMBIENCE) {
      applyAmbience(draft, ambience);
    }
    if (formation !== undefined && draft.archetype !== formation) {
      draft.archetype = formation;
      startFormation(draft, formation);
    }
    // Projects hold values inside their ranges, so the comparison must too.
    start = normalizeProject(draft);
    startingPoints.set(key, start);
  }
  return start;
}

/** Whether a project still shows the rock of the preset it began with. */
export function isOnPreset(state: ProjectState): boolean {
  const start = startingPoint(state);
  return state.archetype === start.archetype && state.seed === start.seed && state.modelKey === start.modelKey;
}

/** Give a draft the usual numbers of a formation, with nothing carved out of it. */
export function startFormation(draft: ProjectState, id: FormationId): void {
  delete draft.formation.carves;
  Object.assign(draft.formation, FORMATION_CONFIG.kinds[id].defaults);
}
