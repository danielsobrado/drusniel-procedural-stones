import { bodyDistance, dot, type CutPlane, type Vector3 } from './ConvexCut';

/** One rounded part of a rock, described by the planes that carve it. */
export interface Mass {
  readonly planes: readonly CutPlane[];
  /** A point inside the body from which its whole surface is visible. */
  readonly centre: Vector3;
  /** Half extents, used to spread sample rays evenly. */
  readonly size: Vector3;
  readonly bevel: number;
  /** Bulge of the carved planes: 0 keeps them flat. */
  readonly curvature: number;
  /** Share of the authored cracks and pits this part carries. */
  readonly detail: number;
  /** Distance over which neighbouring parts shade each other. */
  readonly creaseReach: number;
  /** The unsplit body a block came from; faces deep inside it are never seen. */
  readonly shell?: readonly CutPlane[];
}

export interface SurfaceSample {
  readonly point: Vector3;
  readonly normal: Vector3;
  /** 0 on a plane, 1 in the middle of a rounded edge. */
  readonly edge: number;
  /** Clearance to the nearest bevel in bevel radii; negative inside one. */
  readonly clearance: number;
  /** Steady value per plane in -1..1, blended across edges. */
  readonly tint: number;
}

const SOLVE_STEPS = 12;
const SOLVE_TOLERANCE = 1e-6;
const BEVEL_VARIATION = 0.35;
const EDGE_GAIN = 2;
/** Bevels between planes that barely turn are drawn in, or they would swallow the planes. */
const SHALLOW_TIGHTEN = 0.75;
const SHALLOW_LIMIT = 0.12;

/** A steady pseudo-random share per plane, so faces differ slightly in tone. */
function planeTint([x, y, z]: Vector3): number {
  const value = Math.sin(x * 91.7 + y * 47.3 + z * 73.1) * 43758.5453;
  return (value - Math.floor(value)) * 2 - 1;
}

/** Edges wear unevenly along their length. */
function bevelAt(bevel: number, [x, y, z]: Vector3): number {
  const wave = Math.sin(x * 4.3 + z * 2.9) * Math.cos(y * 3.7 - x * 1.7 + z * 1.1);
  return bevel * (1 + BEVEL_VARIATION * wave);
}

export interface RockBody {
  /** Follow the ray from the centre through `towards` to the surface. */
  project(towards: Vector3): SurfaceSample;
  /** Signed distance to the rounded surface; negative inside. */
  distance(point: Vector3): number;
}

/**
 * Planes meet in arcs instead of creases: overshoots within the bevel radius
 * add up as a Euclidean length, which rolls one plane into the next.
 */
export function createRockBody({ planes, centre, bevel, curvature }: Mass): RockBody {
  const count = planes.length;
  const tints = planes.map(({ normal }) => planeTint(normal));
  const tighten = planes.map(({ normal: a }, self) =>
    planes.map(({ normal: b }, other) =>
      self === other
        ? 1
        : Math.max(1, Math.max(SHALLOW_LIMIT, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])) ** -SHALLOW_TIGHTEN)
    )
  );
  const heights = new Float64Array(count);
  const shares = new Float64Array(count);
  const pulls = new Float64Array(count);
  let clearance = 0;
  let gradient: [number, number, number] = [0, 0, 0];

  const evaluate = (point: Vector3): number => {
    const radius = Math.max(1e-4, bevelAt(bevel, point));
    const [x, y, z] = [point[0] - centre[0], point[1] - centre[1], point[2] - centre[2]];
    const squared = x * x + y * y + z * z;
    let top = 0;
    for (let index = 0; index < count; index += 1) {
      const { normal, distance } = planes[index];
      const along = normal[0] * x + normal[1] * y + normal[2] * z;
      heights[index] = dot(normal, point) - distance + curvature * (squared - along * along);
      if (heights[index] > heights[top]) {
        top = index;
      }
    }
    const highest = heights[top];
    let sum = 0;
    let second = -Infinity;
    for (let index = 0; index < count; index += 1) {
      const height = highest + (heights[index] - highest) * tighten[top][index];
      if (index !== top) {
        second = Math.max(second, height);
      }
      const over = Math.max(0, height + radius);
      shares[index] = over;
      sum += over * over;
    }
    clearance = -second / radius - 1;
    if (sum === 0) {
      return highest;
    }
    const length = Math.sqrt(sum);
    pulls.fill(0);
    for (let index = 0; index < count; index += 1) {
      const share = shares[index] / length;
      shares[index] = share;
      pulls[index] += share * tighten[top][index];
      pulls[top] += share * (1 - tighten[top][index]);
    }
    gradient = [0, 0, 0];
    const bulge = 2 * curvature;
    for (let index = 0; index < count; index += 1) {
      const pull = pulls[index];
      if (pull !== 0) {
        const { normal } = planes[index];
        const along = normal[0] * x + normal[1] * y + normal[2] * z;
        gradient[0] += pull * (normal[0] + bulge * (x - normal[0] * along));
        gradient[1] += pull * (normal[1] + bulge * (y - normal[1] * along));
        gradient[2] += pull * (normal[2] + bulge * (z - normal[2] * along));
      }
    }
    return length - radius;
  };

  return {
    distance(point) {
      // The rounded surface lies inside the planes, so far points need no more.
      const rough = bodyDistance(planes, point);
      return rough > bevel * 2 ? rough : evaluate(point);
    },
    project(towards) {
      const ray = [towards[0] - centre[0], towards[1] - centre[1], towards[2] - centre[2]];
      const at = (t: number): Vector3 => [
        centre[0] + ray[0] * t,
        centre[1] + ray[1] * t,
        centre[2] + ray[2] * t
      ];
      let inside = 0;
      let outside = 1;
      while (evaluate(at(outside)) < 0 && outside < 1e4) {
        inside = outside;
        outside *= 2;
      }
      let t = outside;
      for (let step = 0; step < SOLVE_STEPS; step += 1) {
        const value = evaluate(at(t));
        if (Math.abs(value) < SOLVE_TOLERANCE) {
          break;
        }
        if (value > 0) {
          outside = t;
        } else {
          inside = t;
        }
        const slope = gradient[0] * ray[0] + gradient[1] * ray[1] + gradient[2] * ray[2];
        const next = t - value / (slope || 1);
        t = next > inside && next < outside ? next : (inside + outside) / 2;
      }
      const point = at(t);
      evaluate(point);
      const length = Math.hypot(...gradient) || 1;
      let evenness = 0;
      let tint = 0;
      for (let index = 0; index < count; index += 1) {
        const weight = shares[index] ** 2;
        evenness += weight * weight;
        tint += weight * tints[index];
      }
      return {
        point,
        normal: [gradient[0] / length, gradient[1] / length, gradient[2] / length],
        clearance,
        edge: Math.min(1, (1 - evenness) * EDGE_GAIN),
        tint
      };
    }
  };
}
