import { MATERIAL_CONFIG } from '../config/materialConfig';
import { RUBBLE_CONFIG } from '../config/rubbleConfig';
import type { Impact } from './BreakAnimator';
import type { Point, RockShard, Strike } from './MiningTypes';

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

/**
 * Share the momentum out: most to what lies near, and speed by mass, so that heavy pieces hardly stir.
 * The strain a rock held on top of that opens it sideways, the outer pieces most.
 */
function part(shards: readonly RockShard[], { point, direction, facing }: Strike, { momentum }: Impact): readonly Point[] {
  if (facing !== undefined) {
    return levered(shards, facing);
  }
  const { momentum: weight, reach, fastest, away, lift } = RUBBLE_CONFIG.break;
  const volume = shards.reduce((sum, shard) => sum + shard.volume, 0);
  const breadth = Math.max(Math.cbrt(volume), 1e-3);
  const middle = [0, 1, 2].map((axis) => shards.reduce((sum, shard) => sum + shard.center[axis] * shard.volume, 0) / volume);
  const ways = shards.map(({ center }) => [center[0] - point[0], center[1] - point[1], center[2] - point[2]] as const);
  const shares = ways.map((way) => Math.exp(-Math.hypot(...way) / (reach * breadth)));
  const all = shares.reduce((sum, share) => sum + share, 0);
  return shards.map(({ mass, material, center }, index): Point => {
    const way = ways[index];
    const length = Math.hypot(...way) || 1;
    const { burst } = RUBBLE_CONFIG.styles[MATERIAL_CONFIG.materials[material].breaks] ?? RUBBLE_CONFIG.styles.blocks;
    const speed = Math.min(fastest, (momentum * weight * shares[index]) / all / mass);
    // Wide open near the top, held down by the rest at the foot.
    const open = (burst * (0.6 + 0.8 * Math.min(1, Math.max(0, (center[1] - middle[1]) / breadth + 0.5)))) / breadth;
    const out = [(center[0] - middle[0]) * open, 0, (center[2] - middle[2]) * open];
    const push = way.map((value, axis) => (value / length) * (axis === 1 && value > 0 ? lift : 1) * speed * away);
    const [x, y, z] = push.map((value, axis) => value + direction[axis] * speed * (1 - away) + out[axis]);
    return [x, y, z];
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
