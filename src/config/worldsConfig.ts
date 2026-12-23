import data from './worlds.generated.json';

/** A shelf of presets that belong to one kind of place. */
export interface World {
  readonly label: string;
  readonly description: string;
  /** Preset ids. */
  readonly presets: readonly string[];
}

export const WORLDS_CONFIG = data as { readonly worlds: readonly World[] };
