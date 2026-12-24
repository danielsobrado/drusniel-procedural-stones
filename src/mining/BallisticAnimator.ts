import { RUBBLE_CONFIG } from '../config/rubbleConfig';
import type { Blow, BreakAnimator, BreakContact, BreakStart, Obstacle, ObstacleShape, Pose, Rotation, RunningBreak } from './BreakAnimator';
import { DEFAULT_PHASES, type BreakPhases } from './BreakPhases';
import type { Point, RockShard } from './MiningTypes';
import { sized } from './nearby';
import { inward, outward, STILL, turned } from './poses';

/** Pieces slower than this that lie on something are at rest. */
const REST = 0.12;
/** Share of a piece's size that stands for it as a ball. */
const BALL = 0.42;
const SPIN_LOSS = 0.4;
const FULL_SIZE: Point = [1, 1, 1];

interface Piece {
  readonly shard: RockShard;
  readonly name: string;
  readonly radius: number;
  position: Point;
  rotation: Rotation;
  velocity: Point;
  spin: Point;
  still: boolean;
  held: boolean;
}

const plus = (a: Point, b: Point, by = 1): Point => [a[0] + b[0] * by, a[1] + b[1] * by, a[2] + b[2] * by];
const dot = (a: Point, b: Point): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const lengthOf = (a: Point): number => Math.hypot(...a);
const clamp = (value: number, most: number): number => Math.min(most, Math.max(-most, value));

/** Nearest place on a triangle. */
function onTriangle(p: Point, a: Point, b: Point, c: Point): Point {
  const [ab, ac, ap] = [plus(b, a, -1), plus(c, a, -1), plus(p, a, -1)];
  const [d1, d2] = [dot(ab, ap), dot(ac, ap)];
  if (d1 <= 0 && d2 <= 0) return a;
  const bp = plus(p, b, -1);
  const [d3, d4] = [dot(ab, bp), dot(ac, bp)];
  if (d3 >= 0 && d4 <= d3) return b;
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return plus(a, ab, d1 / (d1 - d3));
  const cp = plus(p, c, -1);
  const [d5, d6] = [dot(ab, cp), dot(ac, cp)];
  if (d6 >= 0 && d5 <= d6) return c;
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return plus(a, ac, d2 / (d2 - d6));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) return plus(b, plus(c, b, -1), (d4 - d3) / (d4 - d3 + d5 - d6));
  const share = 1 / (va + vb + vc);
  return plus(plus(a, ab, vb * share), ac, vc * share);
}

/** Nearest place on an obstacle to a point, both in its own space, and whether the point is inside. */
function nearest(shape: ObstacleShape, p: Point, scale: Point): { readonly spot: Point; readonly inside: boolean } {
  switch (shape.kind) {
    case 'box': {
      const half: Point = [shape.half[0] * scale[0], shape.half[1] * scale[1], shape.half[2] * scale[2]];
      const inside = p.every((value, axis) => Math.abs(value) < half[axis]);
      if (!inside) {
        return { spot: [clamp(p[0], half[0]), clamp(p[1], half[1]), clamp(p[2], half[2])], inside };
      }
      const room = p.map((value, axis) => half[axis] - Math.abs(value));
      const least = room.indexOf(Math.min(...room));
      return { spot: p.map((value, axis) => (axis === least ? Math.sign(value || 1) * half[axis] : value)) as unknown as Point, inside };
    }
    case 'sphere':
    case 'capsule': {
      const radius = shape.radius * Math.max(...scale);
      const middle: Point = [0, shape.kind === 'capsule' ? clamp(p[1], shape.half * scale[1]) : 0, 0];
      const way = plus(p, middle, -1);
      const far = lengthOf(way) || 1;
      return { spot: plus(middle, way, radius / far), inside: far < radius };
    }
    case 'field': {
      const [width, depth] = [shape.size[0] * scale[0], shape.size[1] * scale[2]];
      const at = (x: number, z: number): number => {
        const [column, row] = [(x / width + 0.5) * shape.columns, (z / depth + 0.5) * shape.rows].map((value, axis) => Math.min((axis === 0 ? shape.columns : shape.rows) - 1e-6, Math.max(0, value)));
        const [c, r] = [Math.floor(column), Math.floor(row)];
        const height = (dc: number, dr: number): number => shape.heights[(c + dc) * (shape.rows + 1) + r + dr];
        const [u, v] = [column - c, row - r];
        return ((height(0, 0) * (1 - u) + height(1, 0) * u) * (1 - v) + (height(0, 1) * (1 - u) + height(1, 1) * u) * v) * scale[1];
      };
      const step = 0.02;
      const height = at(p[0], p[2]);
      const [slopeX, slopeZ] = [(at(p[0] + step, p[2]) - at(p[0] - step, p[2])) / (2 * step), (at(p[0], p[2] + step) - at(p[0], p[2] - step)) / (2 * step)];
      const normal: Point = [-slopeX, 1, -slopeZ];
      const above = (p[1] - height) / dot(normal, normal);
      return { spot: plus(p, normal, -above), inside: above < 0 };
    }
    case 'hull':
    case 'mesh': {
      const points = sized(shape.kind === 'hull' ? shape.points : shape.positions, scale);
      const corner = (index: number): Point => [points[index * 3], points[index * 3 + 1], points[index * 3 + 2]];
      const count = shape.kind === 'mesh' ? (shape.indices?.length ?? points.length / 3) : 0;
      let [spot, least]: [Point, number] = [[0, 0, 0], Infinity];
      let inside = false;
      for (let at = 0; at < count; at += 3) {
        const [a, b, c] = [0, 1, 2].map((step) => corner(shape.kind === 'mesh' && shape.indices ? shape.indices[at + step] : at + step));
        const found = onTriangle(p, a, b, c);
        const far = lengthOf(plus(p, found, -1));
        if (far < least) {
          [spot, least] = [found, far];
          const [u, v] = [plus(b, a, -1), plus(c, a, -1)];
          inside = dot([u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], plus(p, found, -1)) < 0;
        }
      }
      return { spot, inside };
    }
  }
}

/** Pieces fly, bounce and come to rest as balls, without minding each other. */
class BallisticBreak implements RunningBreak {
  private readonly loose = new Map<string, Piece>();
  private readonly obstacles = new Map<string, Obstacle>();

  public constructor(private readonly phases: BreakPhases) {}

  public get pieces(): readonly string[] {
    return [...this.loose.keys()];
  }

  public get settled(): boolean {
    return [...this.loose.values()].every(({ still, held }) => still || held);
  }

  public add({ shards, pose = STILL, blow, name = '', held = false, surroundings = [] }: BreakStart): void {
    surroundings.forEach((obstacle) => this.place(obstacle));
    for (const shard of shards) {
      this.loose.set(`${name}${shard.id}`, {
        shard, name, radius: Math.cbrt(shard.volume) * BALL, position: outward(shard.center, pose), rotation: pose.rotation,
        velocity: [0, 0, 0], spin: [0, 0, 0], still: false, held: true
      });
    }
    if (!held) {
      this.loosen(shards.map(({ id }) => `${name}${id}`), blow, pose);
    }
  }

  public loosen(ids: readonly string[] | { readonly name: string }, blow?: Blow, pose: Pose = STILL): void {
    const chosen = ('name' in ids ? [...this.loose.values()].filter(({ name }) => name === ids.name) : ids.flatMap((id) => this.loose.get(id) ?? [])).filter(({ held }) => held);
    const shards = chosen.map(({ shard }) => shard);
    const speeds = blow && shards.length > 0 ? this.phases.part(shards, blow.strike, blow.impact ?? this.phases.contact(blow.strike.tool, shards[0].material)) : undefined;
    chosen.forEach((piece, index) => {
      piece.held = false;
      const speed: Point = speeds === undefined ? [0, 0, 0] : speeds[index];
      piece.velocity = turned(speed, pose.rotation);
      piece.spin = [piece.velocity[2] / piece.radius / 3, 0, -piece.velocity[0] / piece.radius / 3];
    });
  }

  public strike(id: string, { strike, impact }: Blow): void {
    const piece = this.loose.get(id);
    if (piece !== undefined) {
      const { momentum } = impact ?? this.phases.contact(strike.tool, piece.shard.material);
      piece.velocity = plus(piece.velocity, turned(strike.direction, piece.rotation), Math.min(RUBBLE_CONFIG.break.fastest, momentum / piece.shard.mass));
      piece.still = piece.held = false;
    }
  }

  public place(obstacle: Obstacle): void {
    this.obstacles.set(obstacle.id, obstacle);
  }

  public remove(id: string): void {
    this.loose.delete(id);
    this.obstacles.delete(id);
  }

  public pose(id: string): Pose | undefined {
    return this.loose.get(id) ?? (this.obstacles.has(id) ? (this.obstacles.get(id)!.pose ?? STILL) : undefined);
  }

  public step(seconds: number): readonly BreakContact[] {
    const { step, most, gravity } = RUBBLE_CONFIG.physics;
    const contacts: BreakContact[] = [];
    for (let left = Math.min(seconds, step * most); left > 1e-6; left -= step) {
      const time = Math.min(left, step);
      this.loose.forEach((piece, id) => {
        if (!piece.still && !piece.held) {
          piece.velocity = plus(piece.velocity, [0, -gravity * time, 0]);
          piece.position = plus(piece.position, piece.velocity, time);
          this.turn(piece, time);
          this.collide(piece, id, contacts);
        }
      });
    }
    return contacts;
  }

  private turn(piece: Piece, time: number): void {
    const [x, y, z, w] = piece.rotation;
    const [a, b, c] = piece.spin.map((value) => (value * time) / 2);
    const next = [x + a * w + b * z - c * y, y + b * w + c * x - a * z, z + c * w + a * y - b * x, w - a * x - b * y - c * z];
    const length = Math.hypot(...next);
    piece.rotation = next.map((value) => value / length) as unknown as Rotation;
  }

  private collide(piece: Piece, id: string, contacts: BreakContact[]): void {
    const { friction, bounce } = this.phases.settle(piece.shard.material);
    for (const { id: other, shape, pose = STILL, scale = FULL_SIZE, material } of this.obstacles.values()) {
      const { spot, inside } = nearest(shape, inward(piece.position, pose), scale);
      const point = outward(spot, pose);
      const way = plus(piece.position, point, -1);
      const far = lengthOf(way) * (inside ? -1 : 1);
      if (far > piece.radius) {
        continue;
      }
      const normal: Point = Math.abs(far) < 1e-6 ? [0, 1, 0] : [way[0] / far, way[1] / far, way[2] / far];
      piece.position = plus(point, normal, piece.radius);
      const into = -dot(piece.velocity, normal);
      if (into <= 0) {
        continue;
      }
      if (into > RUBBLE_CONFIG.physics.knock) {
        contacts.push({ id, other, point, speed: into, impulse: into * piece.shard.mass * (1 + bounce), material: piece.shard.material, otherMaterial: material });
      }
      const along = plus(piece.velocity, normal, into);
      const slide = Math.max(0, 1 - (friction * into * (1 + bounce)) / Math.max(lengthOf(along), 1e-6));
      piece.velocity = plus([along[0] * slide, along[1] * slide, along[2] * slide], normal, into > REST ? into * bounce : 0);
      piece.spin = piece.spin.map((value) => value * SPIN_LOSS) as unknown as Point;
      piece.still = normal[1] > 0.5 && lengthOf(piece.velocity) < REST;
    }
  }

  public dispose(): void {
    this.loose.clear();
    this.obstacles.clear();
  }
}

/** A break without a physics engine: light, and good enough for small rocks and far away. */
export function createBallisticAnimator(phases: Partial<BreakPhases> = {}): BreakAnimator {
  return {
    begin(start) {
      const running = new BallisticBreak({ ...DEFAULT_PHASES, ...phases });
      running.add(start);
      return running;
    }
  };
}
