import type { StoneRandom } from '../StoneRandom';
import { clamp01, smoothstep } from '../StoneVertexShading';
import { add, cross, dot, normalize, scale, subtract, type Vector3 } from './ConvexCut';
import type { Mass, RockBody } from './RockBody';

/** How cracks and pits are carved; lengths are in metres of the unscaled rock. */
export interface CrackControls {
  readonly count: number;
  /** Share of the cracks that run right round the body. */
  readonly rings: number;
  readonly width: number;
  readonly depth: number;
  /** Reach of a dead-end crack relative to the body. */
  readonly length: number;
  readonly wander: number;
  readonly branches: number;
  readonly pits: number;
}

/** A groove along the zero line of `line`, as wide as `reach` allows. */
export interface Groove {
  /** Depth relative to the half width. */
  readonly depth: number;
  line(point: Vector3): number;
  /** Half width at a point; 0 where the crack has died out. */
  reach(point: Vector3): number;
  /** Direction across the groove, towards positive `line`. */
  readonly across: Vector3;
}

export interface Pit {
  readonly centre: Vector3;
  readonly radius: number;
  readonly depth: number;
}

export interface Carving {
  readonly grooves: readonly Groove[];
  readonly pits: readonly Pit[];
}

const TWO_PI = Math.PI * 2;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const MAXIMUM_PITS = 16;
const PIT_SIZE = [0.014, 0.034] as const;
const DEPTH_PER_WIDTH = 2.4;
const RING_TILT = 0.95;
/** Chance that a run-round crack follows the bend, and that it dies out part way. */
const SEAM_CHANCE = 0.4;
const OPEN_RING_CHANCE = 0.6;
const FORK_WIDTH = 0.75;
const DEAD_END_WIDTH = 0.85;

/** Straight runs with sharp turns, as a crack travels. */
function zigzag(random: StoneRandom): (along: number) => number {
  const turns = Array.from({ length: 64 }, () => random.signed(1));
  return (along) => {
    const cell = Math.floor(along);
    const from = turns[((cell % 64) + 64) % 64];
    const to = turns[(((cell + 1) % 64) + 64) % 64];
    return from + (to - from) * (along - cell);
  };
}

function wanderingLine(
  random: StoneRandom,
  anchor: Vector3,
  across: Vector3,
  amplitude: number,
  run: number
): (point: Vector3) => number {
  const helper: Vector3 = Math.abs(across[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const first = normalize(cross(across, helper));
  const second = cross(across, first);
  const turnA = zigzag(random.fork('a'));
  const turnB = zigzag(random.fork('b'));
  const start = turnA(0) + turnB(0);
  return (point) => {
    const offset = subtract(point, anchor);
    return (
      dot(offset, across) +
      amplitude * (turnA(dot(offset, first) / run) + turnB(dot(offset, second) / run) - start)
    );
  };
}

function forkOf(
  random: StoneRandom,
  parent: Groove,
  origin: Vector3,
  outward: Vector3,
  length: number,
  wander: number
): Groove {
  const side = random.chance(0.5) ? 1 : -1;
  const along = normalize(cross(outward, parent.across));
  const across = normalize(add(scale(along, 1), scale(parent.across, random.signed(0.9))));
  const line = wanderingLine(random, origin, across, wander * length * 0.12, length * 0.4);
  const width = parent.reach(origin) * FORK_WIDTH;
  return {
    depth: parent.depth,
    across,
    line,
    reach(point) {
      const away = parent.line(point) * side;
      if (away < -width) {
        return 0;
      }
      const spent = Math.max(away / length, Math.hypot(...subtract(point, origin)) / (length * 1.25));
      return width * Math.min(1, Math.max(0, 1 - spent) * 2.2);
    }
  };
}

/** Lay cracks and pits over one part of a rock. */
export function carveMass(
  random: StoneRandom,
  mass: Mass,
  body: RockBody,
  controls: CrackControls,
  seamHeight?: number
): Carving {
  const { centre, size } = mass;
  const extent = Math.cbrt(size[0] * size[1] * size[2]);
  const share = random.fork('share');
  const count = Math.floor(controls.count * mass.detail * share.range(0.7, 1.1) + share.next());
  const rings = Math.floor(count * controls.rings + share.next());
  const followsSeam = share.chance(SEAM_CHANCE);
  const depth = DEPTH_PER_WIDTH * controls.depth;
  const grooves: Groove[] = [];
  if (controls.width > 0 && depth > 0) {
    for (let index = 0; index < count; index += 1) {
      const stream = random.fork(`crack:${index}`);
      const azimuth = index * GOLDEN_ANGLE + stream.signed(0.6);
      const isRing = index < rings;
      const level = isRing ? stream.range(-0.45, 0.45) : stream.range(-0.35, 0.7);
      const seamed = isRing && index === 0 && followsSeam && seamHeight !== undefined;
      const outward = normalize([Math.cos(azimuth), 0, Math.sin(azimuth)]);
      const origin = body.project(
        add(centre, [
          outward[0] * size[0],
          seamed ? seamHeight - centre[1] : level * size[1],
          outward[2] * size[2]
        ])
      );
      const sideways = normalize(cross([0, 1, 0], outward));
      const turn = stream.signed(isRing ? RING_TILT : 1.15);
      const across = normalize(add(scale([0, 1, 0], Math.cos(turn)), scale(sideways, Math.sin(turn))));
      const length = isRing ? extent * 1.4 : extent * controls.length * stream.range(0.8, 1.5);
      const line = wanderingLine(
        stream.fork('path'),
        origin.point,
        across,
        controls.wander * length * (isRing ? 0.13 : 0.12),
        length * (isRing ? 0.5 : 0.24)
      );
      const width = controls.width * (isRing ? 1 : DEAD_END_WIDTH) * stream.range(0.85, 1.15);
      const beat = stream.range(0, TWO_PI);
      const openness = stream.chance(OPEN_RING_CHANCE) ? stream.range(-0.1, 0.7) : Infinity;
      const chip = stream.range(5, 8) / extent;
      const ragged = ([x, y, z]: Vector3): number =>
        0.75 +
        0.5 * Math.sin(beat + (x + y * 1.3 - z) * chip * 0.45) +
        1.5 * smoothstep(Math.sin(x * chip * 1.6 + beat) * Math.sin(z * chip * 1.9 + y * chip * 1.7), 0.45, 0.8);
      const groove: Groove = {
        depth,
        across,
        line,
        reach: isRing
          ? (point) => {
              const [x, , z] = subtract(point, centre);
              const facing = (x * outward[0] + z * outward[2]) / (Math.hypot(x, z) || 1);
              return width * ragged(point) * clamp01((facing + openness) * 2.5);
            }
          : (point) => {
              const spent = Math.hypot(...subtract(point, origin.point)) / length;
              return width * ragged(point) * clamp01((1 - spent) * 2);
            }
      };
      grooves.push(groove);
      if (stream.fork('fork').chance(controls.branches)) {
        const fork = stream.fork('branch');
        grooves.push(
          forkOf(fork, groove, origin.point, origin.normal, extent * controls.length * fork.range(0.6, 1.1), controls.wander)
        );
      }
    }
  }

  const pits = Array.from(
    { length: Math.round(controls.pits * MAXIMUM_PITS * mass.detail) },
    (_, index): Pit => {
      const stream = random.fork(`pit:${index}`);
      const azimuth = index * GOLDEN_ANGLE * 1.7 + stream.signed(0.8);
      const { point } = body.project(
        add(centre, [
          Math.cos(azimuth) * size[0],
          stream.range(-0.7, 0.95) * size[1],
          Math.sin(azimuth) * size[2]
        ])
      );
      const radius = extent * (PIT_SIZE[0] + (PIT_SIZE[1] - PIT_SIZE[0]) * stream.next() ** 2);
      return { centre: point, radius, depth: radius * 0.45 };
    }
  );
  return { grooves, pits };
}
