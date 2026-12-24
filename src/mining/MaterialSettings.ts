import { LAB_CONFIG } from '../config/labConfig';
import { isMaterialKey, MATERIAL_CONFIG, type RockMaterial } from '../config/materialConfig';

/** What a rock or a scene is made of, and how much ore runs through it. Lengths are shares of the material's own. */
export interface MaterialSettings {
  /** Key in config/materials.yaml. */
  readonly key: string;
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

/** Coerce JSON into valid settings; no material, or one that is unknown, gives null. */
export function normalizeMaterial(raw: unknown): MaterialSettings | null {
  const source = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : { key: raw };
  if (!isMaterialKey(source.key)) {
    return null;
  }
  const numbers = Object.fromEntries(
    Object.entries(LAB_CONFIG.material).map(([name, { min, max, default: usual }]) => {
      const given = source[name];
      const value = Math.min(max, Math.max(min, typeof given === 'number' && Number.isFinite(given) ? given : usual));
      return [name, name === 'seed' ? Math.round(value) : value];
    })
  ) as unknown as Omit<MaterialSettings, 'key'>;
  return { key: source.key, ...numbers };
}

export function materialOf({ key }: Pick<MaterialSettings, 'key'>): RockMaterial {
  return MATERIAL_CONFIG.materials[key];
}

/** Rock around the ore, or the material itself where it makes up the whole rock. */
export function hostOf(material: RockMaterial): RockMaterial {
  return material.host === undefined ? material : MATERIAL_CONFIG.materials[material.host];
}
