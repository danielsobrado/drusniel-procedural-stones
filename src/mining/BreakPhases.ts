import { MATERIAL_CONFIG } from '../config/materialConfig';
import { RUBBLE_CONFIG } from '../config/rubbleConfig';
import type { Impact } from './BreakAnimator';
import type { Point, RockShard, Strike } from './MiningTypes';
import { raise } from '../world/raise';

/** How a piece behaves once it is loose. */
export interface Settling {
  readonly friction: number;
  /** Share of its speed that a knock gives back. */
  readonly bounce: number;
  readonly linearDamping: number;
  readonly angularDamping: number;
}

/** The steps of a break, each of which can be replaced: `{ ...DEFAULT_PHASES, part: mine }`. */
export interface BreakPhases {
  /** What a tool brings to a material; `speed` is that of its head if the host knows it. */
  contact(tool: string, material: string, speed?: number): Impact;
  /**
   * How far cracks have run after some seconds more: from `reached` towards `goal`, shares of the
   * longest way through a rock of this breadth in metres.
   */
  crack(reached: number, goal: number, seconds: number, breadth: number): number;
  /** Speed that the blow gives each piece, in the space of the solid that broke. */
  part(shards: readonly RockShard[], strike: Strike, impact: Impact): readonly Point[];
  settle(material: string): Settling;
}

function contact(tool: string, material: string, speed?: number): Impact {
  const { tools, contact: { rebound, most, bite } } = RUBBLE_CONFIG;
  const { mass, speed: usual } = tools[tool] ?? tools.pickaxe;
  const { hardness } = MATERIAL_CONFIG.materials[material];
  const fast = speed ?? usual;
  const back = Math.min(most, rebound * hardness);
  return { speed: fast, energy: 0.5 * mass * fast * fast, momentum: mass * fast * (1 + back), rebound: back, bite: Math.min(0.06, bite / hardness ** 2) };
}

function crack(reached: number, goal: number, seconds: number, breadth: number): number {
  return Math.min(goal, reached + (RUBBLE_CONFIG.crack.speed * seconds) / Math.max(breadth, 0.05));
}

/** Pieces of a chunk that is prised out of a cliff: outwards all together, the front ones ahead of those behind. */
function levered(shards: readonly RockShard[], facing: Point): readonly Point[] {
  const { speed, open, lift, spread } = RUBBLE_CONFIG.pry;
  const level = Math.hypot(facing[0], facing[2]);
  // From a roof or a floor the way out is not up or down but wherever there is room.
  const out: Point = level > 0.2 ? [facing[0] / level, 0, facing[2] / level] : [0, 0, 0];
  const along = shards.map(({ center }) => center[0] * facing[0] + center[1] * facing[1] + center[2] * facing[2]);
  const [least, most] = [Math.min(...along), Math.max(...along)];
  const middle = [0, 1, 2].map((axis) => shards.reduce((sum, { center }) => sum + center[axis], 0) / shards.length);
  return shards.map(({ center }, index): Point => {
    const front = most - least > 1e-6 ? (along[index] - least) / (most - least) : 1;
    const fast = speed * (1 + open * front);
    return [
      out[0] * fast + (center[0] - middle[0]) * spread,
      facing[1] < -0.5 ? 0 : lift * (1 + front),
      out[2] * fast + (center[2] - middle[2]) * spread
    ];
  });
}

/** Where the pieces that a list names as neighbours are in it, though some may have dropped off before. */
function pairsOf(shards: readonly RockShard[]): readonly (readonly [number, number])[] {
  const places = new Map(shards.map(({ id }, place) => [Number(id.slice(id.lastIndexOf('.') + 1)), place]));
  return shards.flatMap(({ touching }, first) =>
    touching.flatMap((index) => {
      const second = places.get(index);
      return second !== undefined && second > first ? [[first, second] as const] : [];
    })
  );
}

/**
 * Two things move the pieces apart. The blow goes on into those that lie near, as momentum shared by nearness.
 * And the rock lets go of the strain that all the blows have wedged into it: every pair of neighbours pushes off
 * each other, alike and opposite, so that a heavy block hardly stirs while a small one beside it jumps clear.
 * The rest is left to weight and friction.
 */
function part(shards: readonly RockShard[], { point, direction, facing }: Strike, { momentum }: Impact): readonly Point[] {
  if (facing !== undefined) {
    return levered(shards, facing);
  }
  const { momentum: weight, reach, fastest, away, lift } = RUBBLE_CONFIG.break;
  const breadth = Math.max(Math.cbrt(shards.reduce((sum, shard) => sum + shard.volume, 0)), 1e-3);
  const ways = shards.map(({ center }) => [center[0] - point[0], center[1] - point[1], center[2] - point[2]] as const);
  const shares = ways.map((way) => Math.exp(-Math.hypot(...way) / (reach * breadth)));
  const all = shares.reduce((sum, share) => sum + share, 0);
  const pushes = ways.map((way, index) => {
    const length = Math.hypot(...way) || 1;
    const push = (momentum * weight * shares[index]) / all;
    return way.map((value, axis) => (value / length) * push * away + direction[axis] * push * (1 - away));
  });
  for (const [first, second] of pairsOf(shards)) {
    const [a, b] = [shards[first], shards[second]];
    const { burst } = RUBBLE_CONFIG.styles[MATERIAL_CONFIG.materials[a.material].breaks] ?? RUBBLE_CONFIG.styles.blocks;
    const between = b.center.map((value, axis) => value - a.center[axis]);
    const length = Math.hypot(...between) || 1;
    // Energy goes by the face they share, which is about as wide as the smaller of the two.
    const energy = burst * raise(Math.min(a.volume, b.volume), 2 / 3);
    const push = Math.sqrt((2 * energy * a.mass * b.mass) / (a.mass + b.mass)) / length;
    between.forEach((value, axis) => {
      pushes[first][axis] -= value * push;
      pushes[second][axis] += value * push;
    });
  }
  return shards.map(({ mass }, index): Point => {
    const [x, y, z] = pushes[index].map((value, axis) => (value / mass) * (axis === 1 ? lift : 1));
    const slow = Math.min(1, fastest / Math.max(1e-9, Math.hypot(x, y, z)));
    return [x * slow, y * slow, z * slow];
  });
}

function settle(material: string): Settling {
  const { styles, bounce, damping } = RUBBLE_CONFIG;
  const { breaks, hardness } = MATERIAL_CONFIG.materials[material];
  return {
    friction: (styles[breaks] ?? styles.blocks).friction,
    bounce: Math.min(0.4, bounce.least + bounce.hard * hardness),
    linearDamping: damping.linear,
    angularDamping: damping.angular
  };
}

export const DEFAULT_PHASES: BreakPhases = { contact, crack, part, settle };
