import { CRYSTAL_CONFIG, USUAL_CRYSTAL, type CrystalSpecies } from '../config/crystalConfig';
import type { Crystal } from '../world/crystal/ClusterGrowth';
import { crystalForms, type CrystalForm } from '../world/crystal/CrystalForm';

export { growCluster, SurfaceProbe, type ClusterOptions, type ClusterSite, type Crystal } from '../world/crystal/ClusterGrowth';
export type { CrystalForm } from '../world/crystal/CrystalForm';
export type { CrystalSpecies } from '../config/crystalConfig';

export const CRYSTAL_SPECIES_IDS: readonly string[] = Object.keys(CRYSTAL_CONFIG.species);

export function crystalSpecies(key: string): CrystalSpecies {
  const species = CRYSTAL_CONFIG.species[key];
  if (species === undefined) {
    throw new Error(`Unknown crystal species: ${key}. Known are ${CRYSTAL_SPECIES_IDS.join(', ')}; the usual one is ${USUAL_CRYSTAL}.`);
  }
  return species;
}

/** The crystals that share one form, longest first; each part is one draw. */
export interface CrystalPart {
  readonly form: CrystalForm;
  readonly crystals: readonly Crystal[];
  /** How many forms the habit has. */
  readonly forms: number;
}

/** Sorts crystals by the form that their own number picks from a habit. */
export function crystalParts(crystals: readonly Crystal[], habit: string): CrystalPart[] {
  const forms = crystalForms(CRYSTAL_CONFIG.habits[habit]);
  return forms
    .map((form, index) => ({
      form,
      forms: forms.length,
      crystals: crystals.filter(({ own }) => Math.min(forms.length - 1, Math.floor(own * forms.length)) === index).sort((a, b) => b.length - a.length)
    }))
    .filter((part) => part.crystals.length > 0);
}
