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

/** Share the momentum out: most to what lies near, and speed by mass, so that heavy pieces hardly stir. */
function part(shards: readonly RockShard[], { point, direction }: Strike, { momentum }: Impact): readonly Point[] {
  const { momentum: weight, reach, fastest, away, lift } = RUBBLE_CONFIG.break;
  const breadth = Math.cbrt(shards.reduce((sum, { volume }) => sum + volume, 0));
  const ways = shards.map(({ center }) => [center[0] - point[0], center[1] - point[1], center[2] - point[2]] as const);
  const shares = ways.map((way) => Math.exp(-Math.hypot(...way) / Math.max(reach * breadth, 1e-3)));
  const all = shares.reduce((sum, share) => sum + share, 0);
  return shards.map(({ mass, material }, index) => {
    const way = ways[index];
    const length = Math.hypot(...way) || 1;
    const { burst } = RUBBLE_CONFIG.styles[MATERIAL_CONFIG.materials[material].breaks] ?? { burst: 0 };
    const speed = Math.min(fastest, (momentum * weight * shares[index]) / all / mass);
    return [0, 1, 2].map((axis) => direction[axis] * speed * (1 - away) + (way[axis] / length) * (axis === 1 && way[1] > 0 ? lift : 1) * (speed * away + burst * (0.4 + 0.6 * shares[index]))) as unknown as Point;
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
