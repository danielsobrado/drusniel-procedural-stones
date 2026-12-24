import { LAB_CONFIG } from '../config/labConfig';
import { LIBRARY_CONFIG, type LevelSpec } from '../config/libraryConfig';

export type { LevelSpec };

function held(value: unknown, key: keyof LevelSpec, fallback: number): number {
  const { min, max } = LAB_CONFIG.levels[key];
  return Math.min(max, Math.max(min, typeof value === 'number' && Number.isFinite(value) ? value : fallback));
}

/** Coerce JSON into levels, nearest first: each is lighter than the one before and starts farther away. */
export function normalizeLevels(raw: unknown): LevelSpec[] {
  const { levels: usual, mostLevels } = LIBRARY_CONFIG;
  const entries: readonly unknown[] = Array.isArray(raw) && raw.length > 0 ? raw : usual;
  const levels: LevelSpec[] = [];
  for (const entry of entries.slice(0, mostLevels)) {
    const { detail, reach } = (entry ?? {}) as Partial<LevelSpec>;
    const nearer = levels.at(-1);
    levels.push({
      detail: Math.min(held(detail, 'detail', LAB_CONFIG.levels.detail.default), nearer?.detail ?? Infinity),
      reach: nearer === undefined ? 0 : Math.max(held(reach, 'reach', nearer.reach), nearer.reach)
    });
  }
  return levels;
}

/** Change one level; its neighbours stay, so it stops where they are. */
export function withLevel(levels: readonly LevelSpec[], index: number, change: Partial<LevelSpec>): LevelSpec[] {
  const wanted = { ...levels[index], ...change };
  const [nearer, farther] = [levels[index - 1], levels[index + 1]];
  const level = {
    detail: Math.min(nearer?.detail ?? Infinity, Math.max(farther?.detail ?? 0, wanted.detail)),
    reach: Math.max(nearer?.reach ?? 0, Math.min(farther?.reach ?? Infinity, wanted.reach))
  };
  return levels.map((present, at) => (at === index ? level : present));
}

/** Add a lighter level beyond the last one, while there is room. */
export function withAddedLevel(levels: readonly LevelSpec[]): LevelSpec[] {
  const { addedLevel } = LIBRARY_CONFIG;
  const last = levels[levels.length - 1];
  const reach = last.reach === 0 ? addedLevel.first : last.reach * addedLevel.reach;
  return normalizeLevels([...levels, { detail: last.detail * addedLevel.detail, reach: Math.round(reach) }]);
}

/** Key of the level set that equals these levels. */
export function levelSetOf(levels: readonly LevelSpec[]): string | undefined {
  const text = JSON.stringify(normalizeLevels(levels));
  return Object.entries(LIBRARY_CONFIG.levelSets).find(([, set]) => JSON.stringify(normalizeLevels(set.levels)) === text)?.[0];
}

/** The level a viewer sees at a distance, given in multiples of the scene's size. */
export function levelAt(levels: readonly LevelSpec[], distance: number): number {
  return levels.reduce((seen, { reach }, index) => (distance >= reach ? index : seen), 0);
}
