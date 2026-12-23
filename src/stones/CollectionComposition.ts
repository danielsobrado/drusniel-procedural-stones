import { FACETED_ROCK_CONFIG, type FacetedRockId } from '../config/facetedRockConfig';
import { StoneRandom } from '../world/stones/StoneRandom';

const TWO_PI = Math.PI * 2;
const SEED_LIMIT = 999999;
const SIZE_JITTER = 0.14;

export interface CollectionSettings {
  readonly seed: number;
  readonly budget: number;
  readonly radius: number;
  readonly aspect: number;
  /** Number of size steps from heroes down to pebbles. */
  readonly tiers: number;
  /** Size of each tier relative to the one above. */
  readonly tierRatio: number;
  /** Clear space between stones in footprints; negative values pile them up. */
  readonly spacing: number;
}

export interface CollectionStone {
  readonly rock: FacetedRockId;
  readonly seed: number;
  readonly tier: number;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly scale: number;
}

interface Placed extends CollectionStone {
  readonly reach: number;
}

/** Share the budget out so that every tier holds more stones than the one above. */
export function tierCounts(budget: number, tiers: number, heroes: number): number[] {
  const first = Math.min(budget, heroes);
  const rest = Array.from({ length: Math.max(0, tiers - 1) }, (_, index) => index + 1);
  const weight = rest.reduce((sum, value) => sum + value, 0);
  let left = budget - first;
  const counts = rest.map((value, index) => {
    const count =
      index === rest.length - 1 ? left : Math.min(left, Math.round(((budget - first) * value) / weight));
    left -= count;
    return count;
  });
  return rest.length === 0 ? [budget] : [first, ...counts];
}

/** Mesh density of a tier: small stones need fewer triangles. */
export function tierDetail(tier: number): number {
  return FACETED_ROCK_CONFIG.collection.tierDetail ** tier;
}

/** Lay stones out by size: heroes in the middle, smaller tiers around them. */
export function composeCollection(
  hero: FacetedRockId,
  settings: CollectionSettings,
  footprintOf: (rock: FacetedRockId, seed: number, tier: number) => number
): readonly CollectionStone[] {
  const { collection } = FACETED_ROCK_CONFIG;
  const families = Object.values(collection.families);
  const family = families.find(({ heroes }) => heroes.includes(hero)) ?? families[0];
  const random = StoneRandom.fromSeed(settings.seed).fork('collection');
  const tiers = Math.round(settings.tiers);
  const heroes = random.integer(...collection.heroes);
  const placed: Placed[] = [];

  tierCounts(Math.round(settings.budget), tiers, heroes).forEach((count, tier) => {
    const pool =
      tier === 0
        ? family.heroes
        : tier < tiers - 1 || tiers === 2
          ? family.middle
          : family.small;
    const inner = tier === 0 ? 0 : collection.ringStart + ((tier - 1) / Math.max(1, tiers - 1)) * 0.35;
    const outer = tier === 0 ? collection.ringStart : 1;
    for (let index = 0; index < count; index += 1) {
      const stream = random.fork(`tier:${tier}:${index}`);
      const rock = tier === 0 && index === 0 ? hero : pool[stream.integer(0, pool.length - 1)];
      const seed = stream.integer(0, SEED_LIMIT);
      const scale =
        collection.heroScale * settings.tierRatio ** tier * (1 + stream.signed(SIZE_JITTER));
      const reach = footprintOf(rock, seed, tier) * scale;
      const yaw = stream.range(0, TWO_PI);

      let best: Placed | undefined;
      let bestClearance = -Infinity;
      for (let attempt = 0; attempt < collection.attempts; attempt += 1) {
        const distance =
          placed.length === 0 ? 0 : (inner + (outer - inner) * Math.sqrt(stream.next())) * settings.radius;
        const angle = stream.range(0, TWO_PI);
        const x = Math.cos(angle) * distance;
        const z = Math.sin(angle) * distance * settings.aspect;
        const clearance = placed.reduce(
          (least, other) =>
            Math.min(
              least,
              Math.hypot(x - other.x, z - other.z) -
                (reach + other.reach) * (1 + settings.spacing)
            ),
          Infinity
        );
        if (clearance > bestClearance) {
          bestClearance = clearance;
          best = { rock, seed, tier, x, z, yaw, scale, reach };
        }
        if (clearance >= 0) {
          break;
        }
      }
      if (best !== undefined) {
        placed.push(best);
      }
    }
  });
  return placed;
}
