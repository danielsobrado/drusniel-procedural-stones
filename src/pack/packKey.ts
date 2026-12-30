import { GENERATOR_VERSION } from '../config/generatorVersion.generated';
import { PACK_CONFIG } from '../config/packConfig';
import { normalizeRockRecipe } from '../library/RockRecipe';

/** What a pack is baked with. */
export interface PackOptions {
  /** Metres that the nearest level may move when triangles are dropped. */
  readonly simplify?: number;
  /** Rays spent on the occlusion of each level. */
  readonly rays?: number;
  /** Add the surface that can be walked on. */
  readonly walkable?: boolean;
  /** Steepest walkable ground in degrees. */
  readonly maxSlope?: number;
}

/** Text of a value that does not depend on the order its fields were written in. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonical).join()}]`;
  }
  if (typeof value === 'object' && value !== null) {
    const fields = Object.entries(value).filter(([, field]) => field !== undefined).sort(([a], [b]) => (a < b ? -1 : 1));
    return `{${fields.map(([name, field]) => `${JSON.stringify(name)}:${canonical(field)}`).join()}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/** Name for everything a pack comes from, the code that bakes it included, to look it up by before it is baked. */
export async function rockPackKey(recipe: unknown, options: PackOptions = {}): Promise<string> {
  const text = canonical([PACK_CONFIG.version, GENERATOR_VERSION, normalizeRockRecipe(recipe), { ...PACK_CONFIG.defaults, ...options }]);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest).subarray(0, 16), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
