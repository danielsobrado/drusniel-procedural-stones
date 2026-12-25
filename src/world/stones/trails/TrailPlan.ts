import { SETTLEMENT_CONFIG } from '../../../config/settlementConfig';
import type { PathPlan } from '../../../settlement/PathSettings';
import { planHome, type HomePlan } from '../../../settlement/homes';
import { StoneRandom } from '../StoneRandom';
import { fieldNoise } from '../formation/FieldNoise';
import { measureTerrain, walkedTerrain, type HeightMap, type TrailRock } from './TrailTerrain';
import { findRoute } from './TrailRoute';

export type Spot = readonly [number, number, number];

/** A round of level ground on or beside a trail. */
export interface TrailPoint {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Half width of the bed. */
  readonly half: number;
  /** Free height wanted over it. */
  readonly headroom: number;
}

/** One trail from the ground to its viewpoint. */
export interface Trail {
  /** Mining has cut the ground from under it; absent for a whole trail. */
  readonly broken?: true;
  readonly points: readonly TrailPoint[];
  /** Metres walked. */
  readonly length: number;
  readonly rests: readonly Spot[];
  readonly viewpoint: Spot;
}

/** Level ground for a home. */
export interface HomeSite {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Radius that is kept clear. */
  readonly radius: number;
  /** Turn about the vertical axis that brings the front, +z, to the trail. */
  readonly yaw: number;
  /** Index of the trail, and of the point on it that the door looks to. */
  readonly trail: number;
  readonly point: number;
}

export interface TrailPlan {
  readonly trails: readonly Trail[];
  readonly sites: readonly HomeSite[];
  readonly homes: readonly HomePlan[];
}

const SEED_LIMIT = 0x7fffffff;
/** Farthest that trails start to either side of the front, in radians. */
const START_ARC = 1.15;
/** Room between the rock and the start of a trail. */
const START_ROOM = 3.2;
const CORNER_ROUNDS = 3;
const PROFILE_ROUNDS = 60;
/** Stretch over which a bend is measured, and the turn that makes it a hairpin. */
const BEND_REACH = 1.6;
const HAIRPIN = 1.9;
const HAIRPIN_WIDTH = 1.35;
const WAVE_PERIOD = 4.2;
/** Shortest trail worth cutting. */
const LEAST_LENGTH = 6;
/** Height from which a home stands on the rock and not at its foot. */
const PERCHED = 1;
/** Built-up height that counts as hanging over the edge, and how many of eight sides may. */
const OVERHANG = 0.7;
const MOST_HANGING = 3;
const HOME_SPACING = 1.12;
/** Turn from the trail's side, and metres set back from it. */
const SITE_PLACES = [[0, 0], [0.4, 0], [-0.4, 0], [0.8, 0.6], [-0.8, 0.6], [0.25, 2.4], [-0.25, 2.4]] as const;

type Point = readonly [number, number];

/** Round the corners of a route and space its points evenly. */
function smoothed(route: readonly Point[], pitch: number): Point[] {
  let line = [...route];
  for (let round = 0; round < CORNER_ROUNDS; round += 1) {
    line = line.flatMap((point, at) => {
      const next = line[at + 1];
      if (next === undefined) {
        return [point];
      }
      const cut = (share: number): Point => [point[0] + (next[0] - point[0]) * share, point[1] + (next[1] - point[1]) * share];
      return at === 0 ? [point, cut(0.75)] : [cut(0.25), cut(0.75)];
    });
  }
  const spaced: Point[] = [line[0]];
  let [x, z] = line[0];
  for (const [toX, toZ] of line.slice(1)) {
    let away = Math.hypot(toX - x, toZ - z);
    while (away >= pitch) {
      x += ((toX - x) / away) * pitch;
      z += ((toZ - z) / away) * pitch;
      spaced.push([x, z]);
      away = Math.hypot(toX - x, toZ - z);
    }
  }
  return spaced;
}

/** Turn of the line within a stretch around a point, in radians. */
function bendAt(line: readonly Point[], at: number, reach: number): number {
  const [a, b, c] = [line[Math.max(0, at - reach)], line[at], line[Math.min(line.length - 1, at + reach)]];
  const [first, second] = [Math.atan2(b[1] - a[1], b[0] - a[0]), Math.atan2(c[1] - b[1], c[0] - b[0])];
  return Math.abs(Math.atan2(Math.sin(second - first), Math.cos(second - first)));
}

/** Heights along a trail, near the wanted ones and nowhere steeper than each stretch allows. */
function profile(wanted: readonly number[], rise: readonly number[]): number[] {
  const heights = [...wanted];
  const last = heights.length - 1;
  heights[0] = 0;
  for (let round = 0; round < PROFILE_ROUNDS; round += 1) {
    for (let at = 1; at < last; at += 1) {
      heights[at] = (heights[at - 1] + heights[at] * 2 + heights[at + 1]) / 4;
    }
    for (let at = 1; at <= last; at += 1) {
      heights[at] = Math.min(heights[at - 1] + rise[at], Math.max(heights[at - 1] - rise[at], heights[at]));
    }
  }
  return heights;
}

class TrailPlanner {
  /** Height of the rock as it was found. */
  public readonly rockMap: HeightMap;
  private readonly walked: HeightMap;
  private readonly random: StoneRandom;
  private readonly trails: Trail[] = [];
  private readonly sites: HomeSite[] = [];
  private readonly approach: number;
  private readonly middle: Point;
  private readonly front: number;

  public constructor(private readonly rock: TrailRock, private readonly seed: number, private readonly wish: PathPlan) {
    this.random = StoneRandom.fromSeed(seed).fork('trails');
    const { margin, approach } = SETTLEMENT_CONFIG.trail.map;
    // Homes need ground beside the way in.
    this.approach = wish.homes > 0 ? approach * wish.homeSize : 0;
    this.rockMap = measureTerrain(rock, margin + this.approach);
    this.walked = walkedTerrain(this.rockMap);
    const { min, max } = rock.bounds;
    this.middle = [(min[0] + max[0]) / 2, (min[2] + max[2]) / 2];
    this.front = max[2] - this.middle[1];
  }

  public plan(): TrailPlan {
    const { count, homes } = this.wish;
    for (let index = 0; index < count; index += 1) {
      const trail = this.trail(index);
      if (trail !== undefined) {
        this.trails.push(trail);
      }
    }
    for (let index = 0; index < homes; index += 1) {
      const site = this.site(index);
      if (site === undefined) {
        break;
      }
      this.sites.push(site);
    }
    const { style, snowed, thaw } = this.wish;
    return {
      trails: this.trails,
      sites: this.sites,
      homes: this.sites.map((site, index) => planHome(site, index, style, this.seed, snowed, thaw))
    };
  }

  /** Clear ground outside the rock, seen at an angle from the front. */
  private startAt(angle: number): Point {
    const { min, max } = this.rock.bounds;
    const [dx, dz] = [Math.sin(angle), Math.cos(angle)];
    let away = Math.hypot(max[0] - min[0], max[2] - min[2]) / 2 + SETTLEMENT_CONFIG.trail.map.margin;
    const at = (reach: number): Point => [this.middle[0] + dx * reach, this.middle[1] + dz * reach];
    const free = (reach: number): boolean => {
      const [x, z] = at(reach);
      return this.rockMap.at(x, z) < 0.05;
    };
    while (away > 1 && free(away - 0.5)) {
      away -= 0.5;
    }
    return at(away + START_ROOM + this.approach);
  }

  private trail(index: number): Trail | undefined {
    const { width, grade, winding, climb, rests } = this.wish;
    const { trail: form } = SETTLEMENT_CONFIG;
    const random = this.random.fork(`trail:${index}`);
    const { max } = this.rock.bounds;
    const steepest = Math.tan((grade * Math.PI) / 180);
    const side = this.random.fork('side').chance(0.5) ? 1 : -1;
    const angle = side * [0.45, -0.75, 1][index] * START_ARC + random.signed(0.25);
    const start = this.startAt(angle);
    const route = findRoute(this.rockMap, this.walked, {
      start,
      target: max[1] * climb,
      grade: steepest * 0.92,
      winding,
      seed: random.integer(0, SEED_LIMIT),
      avoid: (x, z) => this.avoid(x, z)
    });
    const reach = Math.round(BEND_REACH / form.sample);
    const straight = smoothed(route.length > 1 ? route : [start, start], form.sample);
    if (straight.length * form.sample < LEAST_LENGTH) {
      return undefined;
    }
    // Feet wear a line that wavers; the ends keep their place.
    const sway = random.integer(0, SEED_LIMIT);
    const line = straight.map(([x, z], at): Point => {
      const ends = Math.min(1, at / 6, (straight.length - 1 - at) / 6);
      const swing = (fieldNoise((at * form.sample) / WAVE_PERIOD, 0.5, 0.5, sway) - 0.5) * winding * 1.7 * ends;
      const [before, after] = [straight[Math.max(0, at - 1)], straight[Math.min(straight.length - 1, at + 1)]];
      const length = Math.hypot(after[0] - before[0], after[1] - before[1]) || 1;
      return [x - ((after[1] - before[1]) / length) * swing, z + ((after[0] - before[0]) / length) * swing];
    });
    const last = line.length - 1;
    const bends = line.map((_, at) => Math.min(1, bendAt(line, at, reach) / HAIRPIN));
    const restAt = Array.from({ length: rests }, (_, rest) =>
      Math.round(last * ((rest + 1) / (rests + 1) + random.signed(0.05)))
    );
    const nearRest = (at: number): number => Math.min(...restAt.map((rest) => Math.abs(rest - at) * form.sample), (last - at) * form.sample);
    const rise = line.map((point, at) => {
      const step = at === 0 ? 0 : Math.hypot(point[0] - line[at - 1][0], point[1] - line[at - 1][1]);
      const bend = Math.max(0, bends[at] - 0.45) / 0.55;
      const level = nearRest(at) < form.rest * 0.8 ? 0.15 : 1;
      return steepest * step * Math.min(level, 1 - bend * 0.8);
    });
    const heights = profile(line.map(([x, z]) => this.walked.at(x, z)), rise);
    const uneven = random.integer(0, SEED_LIMIT);
    const points = line.map(([x, z], at): TrailPoint => {
      const waver = 0.8 + 0.5 * fieldNoise((at * form.sample) / 2.6, 0.5, 0.5, uneven);
      const half = (width / 2) * waver * (1 + (HAIRPIN_WIDTH - 1) * bends[at]);
      const open = (reachOf: number, away: number): number => reachOf * Math.min(1, Math.max(0, 1.6 - away / reachOf));
      const rested = Math.max(0, ...restAt.map((rest) => open(form.rest, Math.abs(rest - at) * form.sample * 1.4)));
      return {
        x, y: heights[at], z,
        half: Math.max(half, rested, open(form.viewpoint, (last - at) * form.sample * 1.3)),
        headroom: form.headroom
      };
    });
    const spot = (at: number): Spot => [points[at].x, points[at].y, points[at].z];
    return {
      points,
      length: points.slice(1).reduce((sum, { x, y, z }, at) => sum + Math.hypot(x - points[at].x, y - points[at].y, z - points[at].z), 0),
      rests: restAt.map(spot),
      viewpoint: spot(last)
    };
  }

  /** Extra cost of a place: other trails keep their distance, and the hidden side is less inviting. */
  private avoid(x: number, z: number): number {
    const { cost, goal } = SETTLEMENT_CONFIG.trail;
    const behind = Math.max(0, this.middle[1] - this.front * 0.2 - z) > 0 ? cost.behind : 0;
    const beside = this.trails.some(({ points }) =>
      points.some((point) => Math.hypot(point.x - x, point.z - z) < goal.apart + point.half)
    );
    return beside ? Infinity : behind;
  }

  /** The best free place beside a trail, on the ground or on a ledge. */
  private site(index: number): HomeSite | undefined {
    const { site } = SETTLEMENT_CONFIG.homes;
    const { homeSize } = this.wish;
    const radius = site.radius * homeSize;
    const random = this.random.fork(`home:${index}`);
    let best: HomeSite | undefined;
    let least = Infinity;
    this.trails.forEach(({ points }, trail) => {
      for (let at = 3; at < points.length - 2; at += 2) {
        const point = points[at];
        const [before, after] = [points[at - 1], points[at + 1]];
        const along = Math.atan2(after.x - before.x, after.z - before.z);
        for (const side of [1, -1]) {
          for (const [turn, away] of SITE_PLACES) {
            const heading = along + side * (Math.PI / 2 + turn);
            const reach = point.half + radius + site.clear * 0.4 + away;
            const [x, z] = [point.x + Math.sin(heading) * reach, point.z + Math.cos(heading) * reach];
            const cost = this.siteCost(x, point.y, z, radius) + away * 0.3 + random.signed(0.6);
            if (cost < least) {
              least = cost;
              best = { x, y: point.y, z, radius, yaw: heading + Math.PI, trail, point: at };
            }
          }
        }
      }
    });
    return best;
  }

  /** Rock to move for a site, its crowding and its shelter; Infinity where it cannot stand. */
  private siteCost(x: number, y: number, z: number, radius: number): number {
    const { site, most } = SETTLEMENT_CONFIG.homes;
    const taken =
      this.sites.some((other) => Math.hypot(other.x - x, other.z - z) < (other.radius + radius) * HOME_SPACING) ||
      this.trails.some(({ points }) =>
        points.some((point) => Math.hypot(point.x - x, point.z - z) < point.half + radius + site.clear * 0.2)
      );
    if (taken) {
      return Infinity;
    }
    let [cut, fill, shelter, hanging] = [0, 0, 0, 0];
    for (let turn = 0; turn < 8; turn += 1) {
      const angle = (turn / 8) * Math.PI * 2;
      const over = (reach: number): number => this.rockMap.at(x + Math.sin(angle) * reach, z + Math.cos(angle) * reach) - y;
      const edge = over(radius);
      cut = Math.max(cut, edge, over(radius * 0.5));
      fill = Math.max(fill, -edge);
      hanging += edge < -OVERHANG ? 1 : 0;
      shelter += Math.min(1, Math.max(0, over(radius * 1.8) / 2)) / 8;
    }
    if (cut > most.cut || fill > most.fill || hanging > MOST_HANGING) {
      return Infinity;
    }
    // Homes on ledges are worth some digging; on the ground they gather round the way in.
    const perched = this.sites.filter((other) => other.y > PERCHED).length;
    const wanted = perched * 2 <= this.sites.length ? Math.min(2.5, y) : 0;
    const crowd = this.sites.filter((other) => Math.hypot(other.x - x, other.z - z) < radius * 4).length;
    return cut * 0.9 + fill * (y > PERCHED ? 0.9 : 3.5) - shelter * 2.2 - wanted * 2.2 - Math.min(1, crowd) * 0.8 + Math.max(0, this.middle[1] - z) * 0.35;
  }
}

/** Plan trails and home sites on a formation; the same rock, seed and settings give the same plan. */
export function planTrails(
  rock: TrailRock, seed: number, wish: PathPlan
): { readonly plan: TrailPlan; readonly coverAt: (x: number, z: number) => number } {
  const planner = new TrailPlanner(rock, seed, wish);
  return { plan: planner.plan(), coverAt: (x, z) => planner.rockMap.at(x, z) };
}
