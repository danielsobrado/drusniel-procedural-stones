import type { StoneRandom } from '../StoneRandom';
import type { PlanCell, PlanSide } from './PlanCells';
import { raise } from '../../raise';

type Point = readonly [number, number];

export interface JointPlanOptions {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  /** Smallest and largest cell area in square metres. */
  readonly area: readonly [number, number];
  /** Half of the joint left open between two cells. */
  readonly gap: number;
  /** Bearing of the main joint set in radians; the second set crosses it. */
  readonly strike: number;
}

const SKEW = 0.55;
const MAXIMUM_DEPTH = 12;
/** Cells longer than this many widths are always cut across. */
const SLENDER = 2.6;

function splitBy(polygon: readonly Point[], nx: number, nz: number, at: number): Point[] {
  return polygon.flatMap((from, index) => {
    const to = polygon[(index + 1) % polygon.length];
    const here = from[0] * nx + from[1] * nz - at;
    const there = to[0] * nx + to[1] * nz - at;
    const kept: Point[] = here <= 0 ? [from] : [];
    if (here < 0 !== there < 0) {
      const share = here / (here - there);
      kept.push([from[0] + (to[0] - from[0]) * share, from[1] + (to[1] - from[1]) * share]);
    }
    return kept;
  });
}

function areaOf(polygon: readonly Point[]): number {
  return Math.abs(
    polygon.reduce((sum, [x, z], index) => {
      const next = polygon[(index + 1) % polygon.length];
      return sum + x * next[1] - next[0] * z;
    }, 0) / 2
  );
}

function spanOf(polygon: readonly Point[], nx: number, nz: number): Point {
  const reaches = polygon.map(([x, z]) => x * nx + z * nz);
  return [Math.min(...reaches), Math.max(...reaches)];
}

function toCell(polygon: readonly Point[], gap: number, random: StoneRandom): PlanCell {
  const x = polygon.reduce((sum, point) => sum + point[0], 0) / polygon.length;
  const z = polygon.reduce((sum, point) => sum + point[1], 0) / polygon.length;
  const sides = polygon.flatMap((from, index): PlanSide[] => {
    const to = polygon[(index + 1) % polygon.length];
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    if (length < 0.02) {
      return [];
    }
    const nx = (to[1] - from[1]) / length;
    const nz = (from[0] - to[0]) / length;
    return [{ nx, nz, reach: (from[0] - x) * nx + (from[1] - z) * nz - gap }];
  });
  return {
    x,
    z,
    sides,
    radius: Math.max(...polygon.map(([px, pz]) => Math.hypot(px - x, pz - z))),
    random
  };
}

/** Break a bed along two crossing joint sets into convex slabs of very unequal size. */
export function jointPlan(options: JointPlanOptions, random: StoneRandom): PlanCell[] {
  const { minX, maxX, minZ, maxZ, area, gap, strike } = options;
  const cells: PlanCell[] = [];
  const visit = (polygon: readonly Point[], label: string, depth: number): void => {
    const stream = random.fork(label);
    const wanted = area[0] * raise(area[1] / area[0], stream.next());
    const along = spanOf(polygon, Math.cos(strike), Math.sin(strike));
    const across = spanOf(polygon, -Math.sin(strike), Math.cos(strike));
    const [length, width] = [along[1] - along[0], across[1] - across[0]];
    const slender = Math.max(length, width) > SLENDER * Math.min(length, width);
    const size = areaOf(polygon);
    if (depth >= MAXIMUM_DEPTH || size < area[0] || (size < wanted && !slender)) {
      cells.push(toCell(polygon, gap, stream));
      return;
    }
    const turn = strike + (length > width ? 0 : Math.PI / 2) + stream.signed(SKEW);
    const [nx, nz] = [Math.cos(turn), Math.sin(turn)];
    const [low, high] = spanOf(polygon, nx, nz);
    const at = low + (high - low) * stream.range(0.3, 0.7);
    visit(splitBy(polygon, nx, nz, at), `${label}a`, depth + 1);
    visit(splitBy(polygon, -nx, -nz, -at), `${label}b`, depth + 1);
  };
  visit([[minX, minZ], [maxX, minZ], [maxX, maxZ], [minX, maxZ]], 'bed', 0);
  return cells;
}
