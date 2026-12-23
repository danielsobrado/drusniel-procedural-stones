import { applyPresetToDraft } from './PresetDraft';
import { createDefaultProject, type ProjectState } from './ProjectState';
import { INTERFACE_CONFIG } from '../config/interfaceConfig';
import { STONE_PRESETS } from '../stones/presets';

/** The scene a first visit opens with. */
export function createStarterProject(): ProjectState {
  const project = createDefaultProject();
  const starter = STONE_PRESETS.find(({ id }) => id === INTERFACE_CONFIG.starter);
  applyPresetToDraft(project, starter ?? STONE_PRESETS[0]);
  return project;
}
