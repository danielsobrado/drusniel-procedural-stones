import { SETTLEMENT_CONFIG } from '../../../config/settlementConfig';
import { fieldNoise } from '../formation/FieldNoise';
import type { HeightMap } from './TrailTerrain';

/** Moves to the next point of the map, in order round the compass. */
const MOVES = [
  [1, 0], [2, 1], [1, 1], [1, 2], [0, 1], [-1, 2], [-1, 1], [-2, 1],
  [-1, 0], [-2, -1], [-1, -1], [-1, -2], [0, -1], [1, -2], [1, -1], [2, -1]
] as const;
const HEADINGS = MOVES.length;
const WANDER_PERIOD = 4.5;
/** Turns sharper than this many headings are hairpins, which pay in full. */
const GENTLE = 2;
const NOWHERE = -1;

export interface RouteWish {
  readonly start: readonly [number, number];
  /** Height the route should reach. */
  readonly target: number;
  /** Steepest stretch, in metres per metre. */
  readonly grade: number;
  readonly winding: number;
  readonly seed: number;
  /** Extra cost per metre at a spot, or Infinity where nothing may pass. */
  readonly avoid: (x: number, z: number) => number;
}

/** A binary heap of states by cost. */
class Queue {
  private readonly costs: number[] = [];
  private readonly states: number[] = [];

  public get size(): number {
    return this.costs.length;
  }

  public push(cost: number, state: number): void {
    const { costs, states } = this;
    let at = costs.length;
    costs.push(cost);
    states.push(state);
    while (at > 0) {
      const parent = (at - 1) >> 1;
      if (costs[parent] <= cost) {
        break;
      }
      costs[at] = costs[parent];
      states[at] = states[parent];
      at = parent;
    }
    costs[at] = cost;
    states[at] = state;
  }

  public pop(): readonly [number, number] {
    const { costs, states } = this;
    const first = [costs[0], states[0]] as const;
    const cost = costs.pop()!;
    const state = states.pop()!;
    if (costs.length > 0) {
      let at = 0;
      for (;;) {
        let child = at * 2 + 1;
        if (child >= costs.length) {
          break;
        }
        if (child + 1 < costs.length && costs[child + 1] < costs[child]) {
          child += 1;
        }
        if (costs[child] >= cost) {
          break;
        }
        costs[at] = costs[child];
        states[at] = states[child];
        at = child;
      }
      costs[at] = cost;
      states[at] = state;
    }
    return first;
  }
}

/**
 * The best walk from a start to a high place: it follows contours where the
 * ground is steeper than the grade allows, and turns back on itself seldom.
 */
export function findRoute(rock: HeightMap, walked: HeightMap, wish: RouteWish): [number, number][] {
  const { cost, goal, headroom } = SETTLEMENT_CONFIG.trail;
  const { columns, rows, pitch, minX, minZ } = walked;
  const { target, grade, winding, seed, avoid } = wish;
  const cells = columns * rows;
  const over = new Float32Array(cells);
  for (let at = 0; at < cells; at += 1) {
    const [x, z] = [minX + (at % columns) * pitch, minZ + Math.floor(at / columns) * pitch];
    const cut = rock.values[at] - walked.values[at];
    const wander = fieldNoise(x / WANDER_PERIOD, 0.5, z / WANDER_PERIOD, seed) * winding * cost.wander;
    over[at] = 1 + (cut > 0 ? cut * cost.cut : -cut * cost.fill) + wander + avoid(x, z);
  }
  const best = new Float32Array(cells * HEADINGS).fill(Infinity);
  const from = new Int32Array(cells * HEADINGS).fill(NOWHERE);
  const queue = new Queue();
  const cellAt = (x: number, z: number): number =>
    Math.min(columns - 1, Math.max(0, Math.round((x - minX) / pitch))) +
    Math.min(rows - 1, Math.max(0, Math.round((z - minZ) / pitch))) * columns;
  const start = cellAt(...wish.start);
  for (let heading = 0; heading < HEADINGS; heading += 1) {
    best[start * HEADINGS + heading] = 0;
    queue.push(0, start * HEADINGS + heading);
  }
  while (queue.size > 0) {
    const [spent, state] = queue.pop();
    if (spent > best[state]) {
      continue;
    }
    const [cell, heading] = [Math.floor(state / HEADINGS), state % HEADINGS];
    const [column, row] = [cell % columns, Math.floor(cell / columns)];
    for (let next = 0; next < HEADINGS; next += 1) {
      const [dx, dz] = MOVES[next];
      const [c, r] = [column + dx, row + dz];
      if (c < 0 || r < 0 || c >= columns || r >= rows) {
        continue;
      }
      const to = c + r * columns;
      const length = Math.hypot(dx, dz) * pitch;
      if (over[to] === Infinity || Math.abs(walked.values[to] - walked.values[cell]) > grade * length) {
        continue;
      }
      const apart = Math.abs(next - heading);
      const turned = Math.min(apart, HEADINGS - apart);
      const turn = turned <= GENTLE ? turned * 0.05 : (turned / (HEADINGS / 2)) * cost.turn;
      const total = spent + length * ((over[to] + over[cell]) / 2) + turn;
      const reached = to * HEADINGS + next;
      if (total < best[reached] - 1e-6) {
        best[reached] = total;
        from[reached] = state;
        queue.push(total, reached);
      }
    }
  }

  let end = NOWHERE;
  let worth = -Infinity;
  for (let state = 0; state < best.length; state += 1) {
    if (best[state] === Infinity) {
      continue;
    }
    const cell = Math.floor(state / HEADINGS);
    const [x, z] = [minX + (cell % columns) * pitch, minZ + Math.floor(cell / columns) * pitch];
    if (Math.hypot(x - wish.start[0], z - wish.start[1]) < goal.leastAway) {
      continue;
    }
    const height = walked.values[cell];
    const overhead = Math.max(0, rock.values[cell] - height - headroom / 2);
    const value = (Math.min(height, target) - Math.max(0, height - target)) * goal.perMetre - best[state] - overhead * goal.overhead;
    if (value > worth) {
      worth = value;
      end = state;
    }
  }
  const route: [number, number][] = [];
  for (let state = end; state !== NOWHERE; state = from[state]) {
    const cell = Math.floor(state / HEADINGS);
    route.push([minX + (cell % columns) * pitch, minZ + Math.floor(cell / columns) * pitch]);
  }
  return route.reverse();
}
