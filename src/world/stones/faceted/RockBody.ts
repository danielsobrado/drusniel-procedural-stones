import { bodyDistance, dot, type CutPlane, type Vector3 } from './ConvexCut';
import { raise } from '../../raise';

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
  /** Mesh density relative to the rock. */
  readonly density?: number;
  /** The unsplit body a block came from; faces deep inside it are never seen. */
  readonly shell?: readonly CutPlane[];
}

export interface SurfaceSample {
  readonly point: Vector3;
  readonly normal: Vector3;
  /** 0 on a plane, 1 in the middle of a rounded edge. */
  readonly edge: number;
  /** Index of the outermost plane here. */
  readonly plane: number;
  /** Clearance to the nearest bevel in bevel radii; negative inside one. */
  readonly clearance: number;
  /** 1 in the inner corner of a step. */
  readonly hollow: number;
  /** Steady value per plane in -1..1, blended across edges. */
  readonly tint: number;
}

const SOLVE_STEPS = 12;
const SOLVE_TOLERANCE = 1e-5;
/** Narrowest and widest bevel along an edge, relative to the authored one. */
const BEVEL_RANGE = [0.75, 1.45] as const;
const HOLLOW_REACH = 2.5;
/** Radius of the inner corner of a step, relative to the bevel. */
const FILLET = 0.3;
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
  const worn = (0.5 + 0.5 * wave) ** 2;
  return bevel * (BEVEL_RANGE[0] + (BEVEL_RANGE[1] - BEVEL_RANGE[0]) * worn);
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
  // Row by row, how much the bevel towards each other plane is drawn in.
  const tighten = Float64Array.from(planes.flatMap(({ normal: a }, self) =>
    planes.map(({ normal: b }, other) =>
      self === other
        ? 1
        : Math.max(1, raise(Math.max(SHALLOW_LIMIT, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])), -SHALLOW_TIGHTEN))
    )
  ));
  const heights = new Float64Array(count);
  const shares = new Float64Array(count);
  const pulls = new Float64Array(count);
  let clearance = 0;
  let plane = 0;
  const gradient = [0, 0, 0];
  // Plane terms relative to the centre, flat for the inner loop.
  const partnered = planes.flatMap(({ partner }, index) => (partner ? [{ index, partner }] : []));
  const partnerSlot = new Int32Array(count).fill(-1);
  partnered.forEach(({ index }, order) => {
    partnerSlot[index] = count + order;
  });
  const terms = Float64Array.from(
    [...planes, ...partnered.map(({ partner }) => partner)].flatMap(({ normal, distance }) => [
      ...normal,
      distance - dot(normal, centre)
    ])
  );
  const slots = new Int32Array(count);
  const steps = new Float64Array(count);
  /** How much of a step's surface follows its first plane rather than the partner. */
  const ownShare = new Float64Array(count).fill(1);
  const fillet = Math.max(1e-4, bevel * FILLET);
  let hollow = 0;

  const heightOf = (slot: number, x: number, y: number, z: number, squared: number): number => {
    const term = slot * 4;
    const along = terms[term] * x + terms[term + 1] * y + terms[term + 2] * z;
    return along - terms[term + 3] + curvature * (squared - along * along);
  };

  const evaluate = (point: Vector3): number => {
    const radius = Math.max(1e-4, bevelAt(bevel, point));
    const x = point[0] - centre[0];
    const y = point[1] - centre[1];
    const z = point[2] - centre[2];
    const squared = x * x + y * y + z * z;
    let top = 0;
    for (let index = 0; index < count; index += 1) {
      let slot = index;
      let height = heightOf(slot, x, y, z, squared);
      const partner = partnerSlot[index];
      if (partner >= 0) {
        const other = heightOf(partner, x, y, z, squared);
        steps[index] = Math.abs(height - other);
        const share = Math.min(1, Math.max(0, 0.5 + (other - height) / (2 * fillet)));
        slot = share < 0.5 ? partner : index;
        height = other + (height - other) * share - fillet * share * (1 - share);
        ownShare[index] = share;
      }
      slots[index] = slot;
      heights[index] = height;
      if (heights[index] > heights[top]) {
        top = index;
      }
    }
    plane = slots[top];
    hollow =
      partnerSlot[top] < 0 ? 0 : Math.max(0, 1 - steps[top] / Math.max(1e-4, bevel * HOLLOW_REACH));
    const highest = heights[top];
    const row = top * count;
    let sum = 0;
    let second = -Infinity;
    for (let index = 0; index < count; index += 1) {
      const height = highest + (heights[index] - highest) * tighten[row + index];
      if (index !== top) {
        second = Math.max(second, height);
      }
      const over = Math.max(0, height + radius);
      shares[index] = over;
      sum += over * over;
    }
    clearance = -second / radius - 1;
    if (partnerSlot[top] >= 0) {
      clearance = Math.min(clearance, steps[top] / fillet - 1);
    }
    if (sum === 0) {
      const term = plane * 4;
      gradient[0] = terms[term];
      gradient[1] = terms[term + 1];
      gradient[2] = terms[term + 2];
      return highest;
    }
    const length = Math.sqrt(sum);
    pulls.fill(0);
    for (let index = 0; index < count; index += 1) {
      const share = shares[index] / length;
      shares[index] = share;
      pulls[index] += share * tighten[row + index];
      pulls[top] += share * (1 - tighten[row + index]);
    }
    gradient.fill(0);
    const bulge = 2 * curvature;
    for (let index = 0; index < count; index += 1) {
      const pull = pulls[index];
      if (pull !== 0) {
        const own = ownShare[index];
        const term = index * 4;
        const other = partnerSlot[index] * 4;
        const nx = own === 1 ? terms[term] : terms[term] * own + terms[other] * (1 - own);
        const ny = own === 1 ? terms[term + 1] : terms[term + 1] * own + terms[other + 1] * (1 - own);
        const nz = own === 1 ? terms[term + 2] : terms[term + 2] * own + terms[other + 2] * (1 - own);
        const along = nx * x + ny * y + nz * z;
        gradient[0] += pull * (nx + bulge * (x - nx * along));
        gradient[1] += pull * (ny + bulge * (y - ny * along));
        gradient[2] += pull * (nz + bulge * (z - nz * along));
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
      // Rays mostly aim at points close to the surface, so the search starts there.
      let inside = 0;
      let outside = Infinity;
      let t = 1;
      let point = at(t);
      for (let step = 0; step < SOLVE_STEPS; step += 1) {
        const value = evaluate(point);
        if (Math.abs(value) < SOLVE_TOLERANCE) {
          break;
        }
        if (value > 0) {
          outside = t;
        } else {
          inside = t;
        }
        const slope = gradient[0] * ray[0] + gradient[1] * ray[1] + gradient[2] * ray[2];
        const next = value > -bevel && slope > 0 ? t - value / slope : NaN;
        t =
          next > inside && next < outside
            ? next
            : outside === Infinity
              ? inside * 2
              : (inside + outside) / 2;
        point = at(t);
      }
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
        plane,
        clearance,
        hollow,
        edge: Math.min(1, (1 - evenness) * EDGE_GAIN),
        tint
      };
    }
  };
}
