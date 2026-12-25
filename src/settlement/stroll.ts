import type { TrailPlan } from '../world/stones/trails/TrailPlan';
import { StoneRandom } from '../world/stones/StoneRandom';

/** Where someone is, which way they look and how far through a stride. */
export interface Pose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Radians of the walking cycle. */
  stride: number;
  /** 0 standing, 1 walking. */
  pace: number;
}

/** A place worth walking to: a point on a trail, and a spot beside it. */
interface Stop {
  readonly at: number;
  readonly spot: readonly [number, number, number];
}

const SPEED = [0.75, 1.15] as const;
const PAUSE = [4, 14] as const;
const STRIDE_LENGTH = 1.25;
const TURN_RATE = 5;
const PACE_RATE = 5;
/** Share of the trail's half width that people keep to their side by. */
const KEEP_SIDE = 0.38;
const MOST_ASIDE = 0.4;
/** How far from the door's own spot people come to stand. */
const DOORSTEP = 0.4;

/** One person going to and fro between homes, rests and the viewpoint; the same seed walks the same way. */
export class Stroller {
  public readonly pose: Pose;
  private readonly random: StoneRandom;
  private readonly stops: readonly Stop[];
  private readonly points: TrailPlan['trails'][number]['points'];
  private readonly spacing: number;
  private readonly speed: number;
  /** Place along the trail, in points, and how far off it towards the present stop. */
  private at: number;
  private off = 1;
  /** Stop that is being left, and the direction of travel. */
  private from: Stop | null = null;
  private way = 1;
  private stop: Stop;
  private wait: number;

  public constructor(plan: TrailPlan, index: number, seed: number) {
    this.random = StoneRandom.fromSeed(seed).fork(`villager:${index}`);
    const { random } = this;
    const home = plan.homes.length > 0 ? plan.homes[index % plan.homes.length] : undefined;
    const trail = plan.trails[home?.trail ?? index % plan.trails.length];
    const trailIndex = plan.trails.indexOf(trail);
    this.points = trail.points;
    this.spacing = trail.length / Math.max(1, trail.points.length - 1);
    const nearest = ([x, , z]: readonly [number, number, number]): number =>
      this.points.reduce((best, point, at) => (Math.hypot(point.x - x, point.z - z) < Math.hypot(this.points[best].x - x, this.points[best].z - z) ? at : best), 0);
    this.stops = [
      ...plan.homes.filter((candidate) => candidate.trail === trailIndex).map(({ door: [x, y, z], point }): Stop => ({
        at: point, spot: [x + random.signed(DOORSTEP), y, z + random.signed(DOORSTEP)]
      })),
      ...[...trail.rests, trail.viewpoint].map((spot): Stop => {
        const turn = random.range(0, Math.PI * 2);
        const at = nearest(spot);
        const reach = this.points[at].half * 0.45;
        return { at, spot: [spot[0] + Math.sin(turn) * reach, spot[1], spot[2] + Math.cos(turn) * reach] };
      })
    ];
    this.speed = random.range(...SPEED);
    this.stop = this.stops[home === undefined ? index % this.stops.length : plan.homes.filter(({ trail: own }) => own === trailIndex).indexOf(home)];
    this.at = this.stop.at;
    this.wait = random.range(0, PAUSE[1]);
    const [x, y, z] = this.stop.spot;
    this.pose = { x, y, z, yaw: this.facingAt(), stride: random.range(0, 6), pace: 0 };
    // Not everyone is at home when the scene opens.
    if (index % 3 === 1) {
      this.at = random.range(0, this.points.length - 1);
      this.off = 0;
      this.leave();
      this.wait = 0;
      this.place(0, true);
    }
  }

  private facingAt(): number {
    const { at, spot } = this.stop;
    const point = this.points[at];
    return Math.atan2(point.x - spot[0], point.z - spot[2]);
  }

  private leave(): void {
    const others = this.stops.filter((stop) => stop !== this.stop);
    if (others.length > 0) {
      this.stop = others[this.random.integer(0, others.length - 1)];
    }
    this.way = Math.sign(this.stop.at - this.at) || 1;
  }

  public advance(seconds: number): void {
    const { pose } = this;
    if (this.wait > 0) {
      this.wait -= seconds;
      pose.pace = Math.max(0, pose.pace - seconds * PACE_RATE);
      this.turnTo(this.facingAt(), seconds);
      if (this.wait <= 0) {
        this.from = this.stop;
        this.leave();
        this.off = 1;
      }
      return;
    }
    pose.pace = Math.min(1, pose.pace + seconds * PACE_RATE);
    const step = this.speed * seconds;
    if (this.from !== null) {
      // Back to the trail first.
      this.off = Math.max(0, this.off - step / this.reachOf(this.from));
      if (this.off === 0) {
        this.from = null;
      }
    } else {
      const left = this.stop.at - this.at;
      if (Math.abs(left) > 0.05) {
        this.at += Math.sign(left) * Math.min(Math.abs(left), step / this.spacing);
      } else {
        this.off = Math.min(1, this.off + step / this.reachOf(this.stop));
        if (this.off === 1) {
          this.wait = this.random.range(...PAUSE);
        }
      }
    }
    pose.stride += (step / STRIDE_LENGTH) * Math.PI * 2;
    this.place(seconds, false);
  }

  private reachOf({ at, spot }: Stop): number {
    const point = this.points[at];
    return Math.max(0.3, Math.hypot(point.x - spot[0], point.z - spot[2]));
  }

  /** Direction to the right of the trail at one of its points. */
  private sideOf(at: number): readonly [number, number] {
    const { points } = this;
    const [before, after] = [points[Math.max(0, at - 2)], points[Math.min(points.length - 1, at + 2)]];
    const length = Math.hypot(after.x - before.x, after.z - before.z) || 1;
    return [(after.z - before.z) / length, -(after.x - before.x) / length];
  }

  /** Where the way leads at a place along the trail, `off` of the way to a stop beside it. */
  private spotAt(at: number, off: number): readonly [number, number, number] {
    const { points, way } = this;
    const low = Math.min(points.length - 2, Math.max(0, Math.floor(at)));
    const [a, b] = [points[low], points[low + 1]];
    const share = Math.min(1, at - low);
    const half = a.half + (b.half - a.half) * share;
    const aside = Math.min(MOST_ASIDE, half * KEEP_SIDE) * way * (1 - off);
    const [from, to] = [this.sideOf(low), this.sideOf(low + 1)];
    const x = a.x + (b.x - a.x) * share + (from[0] + (to[0] - from[0]) * share) * aside;
    const z = a.z + (b.z - a.z) * share + (from[1] + (to[1] - from[1]) * share) * aside;
    const y = a.y + (b.y - a.y) * share;
    const [sx, sy, sz] = (this.from ?? this.stop).spot;
    return [x + (sx - x) * off, y + (sy - y) * off, z + (sz - z) * off];
  }

  /** The way that led here, from the farthest place on. */
  public past(length: number, step: number): (readonly [number, number, number])[] {
    const { at, off, way, points, spacing } = this;
    const beside = off * this.reachOf(this.from ?? this.stop);
    const spots: (readonly [number, number, number])[] = [];
    for (let back = 0; back <= length; back += step) {
      const along = at - (way * Math.max(0, back - beside)) / spacing;
      if (along < 0 || along > points.length - 1) {
        break;
      }
      spots.unshift(this.spotAt(along, beside > 0 ? Math.max(0, off * (1 - back / beside)) : 0));
    }
    return spots;
  }

  private place(seconds: number, still: boolean): void {
    const { pose, points, way } = this;
    const low = Math.min(points.length - 2, Math.max(0, Math.floor(this.at)));
    const [a, b] = [points[low], points[low + 1]];
    const next = this.spotAt(this.at, this.off);
    const [dx, dz] = [next[0] - pose.x, next[2] - pose.z];
    [pose.x, pose.y, pose.z] = next;
    if (still) {
      pose.yaw = Math.atan2((b.x - a.x) * way, (b.z - a.z) * way);
    } else if (Math.hypot(dx, dz) > 1e-5) {
      this.turnTo(Math.atan2(dx, dz), seconds);
    }
  }

  private turnTo(wanted: number, seconds: number): void {
    const { pose } = this;
    const turn = Math.atan2(Math.sin(wanted - pose.yaw), Math.cos(wanted - pose.yaw));
    pose.yaw += turn * Math.min(1, TURN_RATE * seconds);
  }
}
