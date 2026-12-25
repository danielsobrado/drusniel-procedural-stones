import type { IndexedPositions } from '../world/stones/MeshSignals';
import type { Vector } from './SculptBrush';

/** Least and greatest height a rock is pressed or drawn to, as a multiple of its own. */
const STRETCH = [0.25, 4] as const;
const ROUNDS = 12;
/** Lumps blend over at least this share of their own size, or their borders would show. */
const LEAST_BLEND = 0.6;

/** A lump of the rock: its middle and its usual breadth. */
export interface Lump {
  readonly centre: Vector;
  readonly size: number;
}

/** What a drag holds on to. */
export type Grip =
  | { readonly kind: 'area'; readonly centre: Vector }
  | { readonly kind: 'vertex'; readonly vertex: number; readonly mirrored: number }
  | { readonly kind: 'lump'; readonly lumps: readonly Lump[]; readonly index: number }
  | { readonly kind: 'gravity'; readonly centre: Vector; readonly foot: number };

export interface Pull {
  readonly grip: Grip;
  /** Way of the pointer from where it took hold, in body space. */
  readonly travel: Vector;
  readonly reach: number;
  readonly symmetry: boolean;
}

export function falloff(distance: number, radius: number): number {
  const t = Math.max(0, 1 - (distance / radius) ** 2);
  return t * t;
}

const between = ([ax, ay, az]: Vector, x: number, y: number, z: number): number => Math.hypot(x - ax, y - ay, z - az);

/** Centre of gravity of a closed mesh. */
export function centreOfGravity({ positions, indices }: IndexedPositions): Vector {
  const sum = [0, 0, 0];
  let volume = 0;
  const corner = (at: number): Vector => [positions[indices[at] * 3], positions[indices[at] * 3 + 1], positions[indices[at] * 3 + 2]];
  for (let face = 0; face < indices.length; face += 3) {
    const [a, b, c] = [corner(face), corner(face + 1), corner(face + 2)];
    const part =
      (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
    volume += part;
    for (let axis = 0; axis < 3; axis += 1) {
      sum[axis] += (part * (a[axis] + b[axis] + c[axis])) / 4;
    }
  }
  const whole = volume || 1;
  return [sum[0] / whole, sum[1] / whole, sum[2] / whole];
}

/** The lumps that a rock falls into, each of about the same surface; the same rock gives the same lumps. */
export function findLumps({ positions, indices }: IndexedPositions, count: number): Lump[] {
  const faces = indices.length / 3;
  const middles = new Float32Array(faces * 3);
  const areas = new Float32Array(faces);
  for (let face = 0; face < faces; face += 1) {
    const [a, b, c] = [0, 1, 2].map((corner) => indices[face * 3 + corner] * 3);
    const [ux, uy, uz] = [0, 1, 2].map((axis) => positions[b + axis] - positions[a + axis]);
    const [vx, vy, vz] = [0, 1, 2].map((axis) => positions[c + axis] - positions[a + axis]);
    areas[face] = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
    for (let axis = 0; axis < 3; axis += 1) {
      middles[face * 3 + axis] = (positions[a + axis] + positions[b + axis] + positions[c + axis]) / 3;
    }
  }
  const distance = (centre: Vector, face: number): number => between(centre, middles[face * 3], middles[face * 3 + 1], middles[face * 3 + 2]);
  // Each start is the place farthest from those before it.
  const centres: Vector[] = [];
  let near = Float32Array.from(areas, (_, face) => distance(centreOfGravity({ positions, indices }), face));
  while (centres.length < count) {
    const face = near.reduce((best, value, at) => (value > near[best] ? at : best), 0);
    const centre: Vector = [middles[face * 3], middles[face * 3 + 1], middles[face * 3 + 2]];
    near = centres.length === 0 ? near.map((_, at) => distance(centre, at)) : near.map((value, at) => Math.min(value, distance(centre, at)));
    centres.push(centre);
  }
  let sizes = centres.map(() => 0);
  for (let round = 0; round < ROUNDS; round += 1) {
    const sums = centres.map(() => [0, 0, 0, 0, 0]);
    for (let face = 0; face < faces; face += 1) {
      const away = centres.map((centre) => distance(centre, face));
      const nearest = away.indexOf(Math.min(...away));
      const sum = sums[nearest];
      for (let axis = 0; axis < 3; axis += 1) {
        sum[axis] += middles[face * 3 + axis] * areas[face];
      }
      sum[3] += areas[face];
      sum[4] += away[nearest] ** 2 * areas[face];
    }
    sums.forEach(([x, y, z, area], index) => {
      if (area > 0) {
        centres[index] = [x / area, y / area, z / area];
      }
    });
    sizes = sums.map(([, , , area, spread]) => Math.sqrt(spread / Math.max(area, Number.EPSILON)));
  }
  return centres.map((centre, index) => ({ centre, size: sizes[index] }));
}

/** Lump that a place on the rock belongs to. */
export function nearestLump(lumps: readonly Lump[], [x, y, z]: Vector): number {
  const away = lumps.map(({ centre }) => between(centre, x, y, z));
  return away.indexOf(Math.min(...away));
}

/** Share of a lump at a place; the shares of all lumps add up to 1, so whatever is between them bends evenly. */
function lumpShare(lumps: readonly Lump[], index: number, reach: number, x: number, y: number, z: number): number {
  const blend = Math.max(reach, lumps[index].size * LEAST_BLEND);
  const own = between(lumps[index].centre, x, y, z) ** 2;
  const sum = lumps.reduce((total, { centre }) => total + Math.exp((own - between(centre, x, y, z) ** 2) / (2 * blend * blend)), 0);
  return 1 / sum;
}

function weightAt(grip: Exclude<Grip, { kind: 'gravity' }>, reach: number, vertex: number, x: number, y: number, z: number, mirrored: boolean): number {
  switch (grip.kind) {
    case 'vertex':
      return vertex === (mirrored ? grip.mirrored : grip.vertex) ? 1 : 0;
    case 'area':
      return falloff(between(grip.centre, mirrored ? -x : x, y, z), reach);
    case 'lump':
      return lumpShare(grip.lumps, grip.index, reach, mirrored ? -x : x, y, z);
  }
}

/** Lean, raise or press the whole rock by its centre of gravity. The foot stays put, and so does the volume. */
function shiftGravity(target: Float32Array, before: Float32Array, { centre, foot }: Extract<Grip, { kind: 'gravity' }>, [dx, dy, dz]: Vector): void {
  const high = Math.max(centre[1] - foot, Number.EPSILON);
  const rise = Math.min(STRETCH[1], Math.max(STRETCH[0], 1 + dy / high));
  const wide = 1 / Math.sqrt(rise);
  for (let offset = 0; offset < before.length; offset += 3) {
    const share = Math.max(0, (before[offset + 1] - foot) / high);
    target[offset] = centre[0] + (before[offset] - centre[0]) * wide + dx * share;
    target[offset + 1] = foot + (before[offset + 1] - foot) * rise;
    target[offset + 2] = centre[2] + (before[offset + 2] - centre[2]) * wide + dz * share;
  }
}

/** Write the rock as it is after a pull, from what it was before. */
export function applyPull(target: Float32Array, before: Float32Array, { grip, travel, reach, symmetry }: Pull): void {
  if (grip.kind === 'gravity') {
    shiftGravity(target, before, grip, travel);
    return;
  }
  const [dx, dy, dz] = travel;
  for (let offset = 0; offset < before.length; offset += 3) {
    const [x, y, z] = [before[offset], before[offset + 1], before[offset + 2]];
    const own = weightAt(grip, reach, offset / 3, x, y, z, false);
    const other = symmetry ? weightAt(grip, reach, offset / 3, x, y, z, true) : 0;
    // Where both sides hold the same place, neither moves it farther than it would alone.
    const most = Math.max(1, own + other);
    target[offset] = x + (dx * (own - other)) / most;
    target[offset + 1] = y + (dy * (own + other)) / most;
    target[offset + 2] = z + (dz * (own + other)) / most;
  }
}
