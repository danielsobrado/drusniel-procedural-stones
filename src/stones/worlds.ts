import type { World } from '../config/worldsConfig';
import type { StonePreset } from './presets';

export interface PresetWorld {
  readonly label: string;
  readonly description: string;
  readonly presets: readonly StonePreset[];
}

/** Look up the presets of every world; an id that no preset has is an error. */
export function resolveWorlds(
  worlds: readonly World[],
  presets: readonly StonePreset[]
): PresetWorld[] {
  const byId = new Map(presets.map((preset) => [preset.id, preset]));
  return worlds.map(({ label, description, presets: ids }) => ({
    label,
    description,
    presets: ids.map((id) => {
      const preset = byId.get(id);
      if (preset === undefined) {
        throw new Error(`World "${label}" in config/worlds.yaml names "${id}", which is not a preset.`);
      }
      return preset;
    })
  }));
}
