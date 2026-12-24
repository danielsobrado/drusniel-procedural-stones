import { LAB_CONFIG } from '../config/labConfig';
import { isMaterialKey, MATERIAL_CONFIG, registeredMaterial, registerMaterial, type OwnMaterial, type RockMaterial } from '../config/materialConfig';
import { checkMaterial } from './OwnMaterials';

/** What a rock or a scene is made of, and how much ore runs through it. Lengths are shares of the material's own. */
export interface MaterialSettings {
  /** Key in config/materials.yaml. */
  readonly key: string;
  /** The material itself where it is the host's own, so that it travels with the recipe. */
  readonly own?: OwnMaterial;
  /** Share of the rock that veins reach. */
  readonly amount: number;
  readonly thickness: number;
  /** Size of the whole pattern: distances, widths and pieces alike. */
  readonly size: number;
  /** Purity of a vein; the rest of it is host rock. */
  readonly richness: number;
  /** Width a vein keeps on the weathered skin, as a share of its width inside. */
  readonly exposure: number;
  readonly tarnish: number;
  /** Size of the pieces that stand proud of the skin; 0 leaves them out. */
  readonly growth: number;
  readonly seed: number;
}

/**
 * Coerce JSON into valid settings; no material, or one that is unknown, gives null. One of
 * the host's own comes along in `own`, is checked, and is known by its key from then on.
 */
export function normalizeMaterial(raw: unknown): MaterialSettings | null {
  const source = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : { key: raw };
  const own = source.own === undefined ? registeredMaterial(source.key) : checkMaterial(source.own);
  if (own !== undefined) {
    registerMaterial(own);
  }
  const key = own?.key ?? source.key;
  if (!isMaterialKey(key)) {
    return null;
  }
  const numbers = Object.fromEntries(
    Object.entries(LAB_CONFIG.material).map(([name, { min, max, default: usual }]) => {
      const given = source[name];
      const value = Math.min(max, Math.max(min, typeof given === 'number' && Number.isFinite(given) ? given : usual));
      return [name, name === 'seed' ? Math.round(value) : value];
    })
  ) as unknown as Omit<MaterialSettings, 'key' | 'own'>;
  return { key, ...(own && { own }), ...numbers };
}

export function materialOf({ key, own }: Pick<MaterialSettings, 'key' | 'own'>): RockMaterial {
  return own ?? MATERIAL_CONFIG.materials[key];
}

/** Rock around the ore, or the material itself where it makes up the whole rock. */
export function hostOf(material: RockMaterial): RockMaterial {
  return material.host === undefined ? material : MATERIAL_CONFIG.materials[material.host];
}
