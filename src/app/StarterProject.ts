import { applyPresetToDraft } from './PresetDraft';
import { createDefaultProject, type ProjectState } from './ProjectState';
import { STONE_PRESETS } from '../stones/presets';

/** The scene a first visit opens with. */
export function createStarterProject(): ProjectState {
  const project = createDefaultProject();
  applyPresetToDraft(project, STONE_PRESETS[0]);
  return project;
}
