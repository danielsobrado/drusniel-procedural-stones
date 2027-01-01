import { CAVE_PLAN } from '../../config/caveConfig';
import { CRYSTAL_CONFIG } from '../../config/crystalConfig';
import { raise } from '../raise';
import { StoneRandom } from '../stones/StoneRandom';

export type Point = readonly [number, number, number];

/** One crystal: where its root is, the way it grows, and its measures in metres. */
export interface Crystal {
  readonly at: Point;
  readonly along: Point;
  readonly length: number;
  /** Width against that of its form. */
  readonly girth: number;
  readonly spin: number;
  /** Picks one of the forms of its habit, and its flaws; 0 to 1. */
  readonly own: number;
  /** 0 for the first species of a cave, 1 for the second. */
  readonly species: 0 | 1;
  /** Light it gives off beyond the usual, as a multiple; only lamps do. */
  readonly lamp?: number;
}

export const add = (a: Point, b: Point, share = 1): Point => [a[0] + b[0] * share, a[1] + b[1] * share, a[2] + b[2] * share];
export const unit = (a: Point): Point => {
  const length = Math.hypot(...a) || 1;
  return [a[0] / length, a[1] / length, a[2] / length];
};
const cross = (a: Point, b: Point): Point => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Two directions across a third. */
export function besides(way: Point): readonly [Point, Point] {
  const one = unit(cross(way, Math.abs(way[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
  return [one, cross(way, one)];
}

/** Shares of a great crystal's length by which searches for the rock round its foot stand off. */
const SEAT = { across: 0.16, upright: 0.5 } as const;

/** Finds the surface of any solid and the open space before it. */
export class SurfaceProbe {
  /**
   * @param solid distance to the surface, positive in the open and negative inside; near the surface it has to be right
   * @param ground height of whatever else one stands on, where there is any
   */
  public constructor(private readonly solid: (x: number, y: number, z: number) => number, protected readonly ground: (x: number, z: number) => number = () => -Infinity) {}

  /** Free space round a point: to the solid or down to the ground. */
  public room([x, y, z]: Point): number {
    return Math.min(this.solid(x, y, z), y - this.ground(x, z));
  }

  /** Way to open space from a point near a surface; a wide step looks past small ledges. */
  public outward([x, y, z]: Point, step = 0.09): Point {
    return unit([
      this.room([x + step, y, z]) - this.room([x - step, y, z]),
      this.room([x, y + step, z]) - this.room([x, y - step, z]),
      this.room([x, y, z + step]) - this.room([x, y, z - step])
    ]);
  }

  /** Whether there is solid behind a point, enough for a great crystal to root in. */
  public deep(place: Point, out: Point): boolean {
    return this.room(add(place, out, -1)) < -0.45;
  }

  /** The surface under a point beside a root, seen from `lift` above it. */
  public seat(from: Point, out: Point, lift: number, reach: number): Point | undefined {
    const above = add(from, out, lift);
    return this.room(above) < 0.05 ? undefined : this.strike(above, [-out[0], -out[1], -out[2]], reach);
  }

  /** A place beside the foot of a crystal, by turns on the wall that it grows from and on what lies level round it. */
  public foot(root: Point, out: Point, main: number, index: number, far: number, turn: number): Point | undefined {
    const high = root[1] - this.ground(root[0], root[2]) > main * 0.4 && Math.abs(out[1]) < 0.6;
    const wall = high || index % 3 === 0;
    const facing: Point = wall ? out : [0, out[1] < -0.3 ? -1 : 1, 0];
    const [one, two] = besides(facing);
    const beside = add(add(root, one, Math.cos(turn) * far), two, Math.sin(turn) * far);
    const lift = Math.max(0.5, main * (wall ? SEAT.across : SEAT.upright));
    return this.seat(beside, facing, lift, lift * 2.4);
  }

  /** Where a ray leaves the hollow; undefined when it meets nothing. */
  public strike(from: Point, way: Point, reach: number): Point | undefined {
    let far = 0;
    while (far < reach) {
      const place = add(from, way, far);
      const room = this.room(place);
      if (room < 0.015) {
        return place;
      }
      far += Math.max(0.03, room * 0.7);
    }
    return undefined;
  }
}

const { growth } = CRYSTAL_CONFIG;
/** Shares of its length that a crystal tries before it gives way to a walker. */
const YIELDS = [1, 0.8, 0.64, 0.5] as const;

/** Least depth of a root in the solid, as a share of the length: half the width of a slim crystal. */
const FOOT = 0.07;

/** Grows crystals out of whatever a probe finds, and keeps them in `found`. */
export class ClusterGrower {
  public readonly found: Crystal[] = [];

  /**
   * @param blocks whether a crystal would stand in somebody's way; it is then made shorter, or left out
   * @param seats puts roots that would hang in the open back into the solid; a cave hides them behind broken rock instead
   */
  public constructor(
    private readonly probe: SurfaceProbe,
    private readonly blocks: (at: Point, along: Point, long: number) => boolean = () => false,
    private readonly seats = false
  ) {}

  public grow(at: Point, along: Point, long: number, girth: number, kind: 0 | 1, random: StoneRandom): void {
    // A crystal ends short of whatever it grows towards.
    const free = this.probe.strike(add(at, along, Math.min(0.3, long * 0.3)), along, long * 1.4);
    const room = free === undefined ? long : Math.min(long, Math.hypot(free[0] - at[0], free[1] - at[1], free[2] - at[2]) * 0.72);
    const fits = room * (YIELDS.find((share) => !this.blocks(at, along, room * share)) ?? 0);
    if (fits > long * 0.35) {
      this.found.push({ at, along, length: fits, girth, spin: random.range(0, Math.PI * 2), own: random.next(), species: kind });
    }
  }

  /** A great crystal and those that lean away from it, all from one root. */
  public fan(root: Point, axis: Point, main: number, girth: number, kind: 0 | 1, random: StoneRandom, base = 0.1): void {
    this.grow(add(root, axis, -main * growth.sunk), axis, main * (1 + growth.sunk), random.range(0.9, 1.25) * girth, kind, random);
    const [one, two] = besides(axis);
    const others = Math.round(random.range(...growth.others));
    for (let other = 0; other < others; other += 1) {
      const rank = (other + 1) / (others + 1);
      const turn = other * 2.4 + random.signed(0.5);
      const aside = add(add([0, 0, 0], one, Math.cos(turn)), two, Math.sin(turn));
      const lean = growth.lean[0] + (growth.lean[1] - growth.lean[0]) * rank * random.range(0.7, 1.15);
      const span = main * (0.86 - 0.6 * rank) * random.range(0.75, 1.15);
      const way = unit(add([axis[0] * Math.cos(lean), axis[1] * Math.cos(lean), axis[2] * Math.cos(lean)], aside, Math.sin(lean)));
      // All of a cluster fan out from one root.
      this.grow(this.rooted(add(add(root, aside, main * (0.05 + base * rank)), way, -span * growth.sunk), span * FOOT), way, span * (1 + growth.sunk), random.range(0.8, 1.3) * girth, kind, random);
    }
  }

  /** A root that would hang in the open, as beside a steep axis on a wall, goes back into the solid. */
  private rooted(at: Point, depth: number): Point {
    const open = this.probe.room(at) + depth;
    return this.seats && open > 0 ? add(at, this.probe.outward(at), -open) : at;
  }

  /** Crystals that crowd round the foot of a great one and grow smaller outwards, down to a crust. */
  public crowd(root: Point, out: Point, axis: Point, main: number, kind: 0 | 1, random: StoneRandom, amount = 1): void {
    const { count: whole, away, length: [least, most], fall } = CAVE_PLAN.crowd;
    const count = Math.round(whole * amount);
    for (let small = 0; small < count; small += 1) {
      const wished = (small + random.next()) / count;
      const place = this.probe.foot(root, out, main, small, main * (away[0] + (away[1] - away[0]) * wished), small * 2.4 + random.signed(0.5));
      // The rock may lie farther off than wished; what has no part in the cluster is left out.
      const share = place === undefined ? 2 : Math.max(wished, (Math.hypot(place[0] - root[0], place[1] - root[1], place[2] - root[2]) / main - away[0]) / (away[1] - away[0]));
      if (place !== undefined && share < 1.1) {
        const aside = unit([place[0] - root[0], place[1] - root[1], place[2] - root[2]]);
        const way = unit(add(add(add(this.probe.outward(place), axis, 1.7), aside, 0.35 + 0.75 * share), [random.signed(0.3), random.signed(0.3), random.signed(0.3)]));
        const long = main * (least + (most - least) * raise(Math.max(0, 1 - share), fall)) * random.range(0.6, 1.2);
        this.grow(add(place, way, -long * growth.sunk), way, long, random.range(0.9, 1.5), kind, random);
      }
    }
  }
}

/** Where a cluster stands and how large its great crystal is. */
export interface ClusterSite {
  /** A point on the surface. */
  readonly at: Point;
  /** Way out of the solid there. */
  readonly out: Point;
  /** Length of the great crystal in metres. */
  readonly main: number;
}

export interface ClusterOptions {
  readonly seed: number;
  /** Width of the crystals against the usual. */
  readonly girth?: number;
  /** How far they turn up towards the light rather than straight out; negative to hang. */
  readonly rise?: number;
  /** Small crystals round the foot, 1 for a cave's great clusters. */
  readonly crowd?: number;
  readonly species?: 0 | 1;
}

/** One cluster on any surface: a great crystal, others that lean away from it, and small ones down to a crust round the foot. */
export function growCluster(probe: SurfaceProbe, { at, out, main }: ClusterSite, { seed, girth = 1, rise = 1.35, crowd = CAVE_PLAN.crowd.lesser, species = 0 }: ClusterOptions, blocks?: (at: Point, along: Point, long: number) => boolean): Crystal[] {
  const random = StoneRandom.fromSeed(seed).fork('crystal-cluster');
  const grower = new ClusterGrower(probe, blocks, true);
  const axis = unit([out[0] * 0.7, out[1] * 0.7 + rise, out[2] * 0.7 + random.signed(0.3)]);
  grower.fan(at, axis, main, girth, species, random, CAVE_PLAN.crowd.base);
  if (crowd > 0) {
    grower.crowd(at, out, axis, main, species, random, crowd);
  }
  return grower.found;
}
