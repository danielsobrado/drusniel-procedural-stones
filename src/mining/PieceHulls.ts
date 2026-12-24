import type { RockShard } from './MiningTypes';

const SAME = 1e4;
type Vector = [number, number, number];

interface Seam {
  readonly normal: Vector;
  readonly offset: number;
}

const keyOf = (x: number, y: number, z: number): string => `${Math.round(x * SAME)},${Math.round(y * SAME)},${Math.round(z * SAME)}`;

const HULL_CORNERS = 72;
/** Corners nearer to each other than this share of the piece are one, as nearly flush faces tremble. */
const CLOSE = 0.07;

/** Corners of a small convex hull round points: the furthest one in each of many directions. */
export function hullCorners(positions: ArrayLike<number>): Float32Array {
  const corners = new Set<number>();
  for (let index = 0; index < HULL_CORNERS; index += 1) {
    const y = 1 - ((index + 0.5) / HULL_CORNERS) * 2;
    const [level, turn] = [Math.sqrt(1 - y * y), index * 2.399963];
    const [x, z] = [Math.cos(turn) * level, Math.sin(turn) * level];
    let [furthest, most] = [0, -Infinity];
    for (let at = 0; at < positions.length; at += 3) {
      const reach = positions[at] * x + positions[at + 1] * y + positions[at + 2] * z;
      if (reach > most) {
        [furthest, most] = [at, reach];
      }
    }
    corners.add(furthest);
  }
  const all = [...corners].map((at) => [positions[at], positions[at + 1], positions[at + 2]] as const);
  const size = Math.max(...[0, 1, 2].map((axis) => Math.max(...all.map((corner) => corner[axis])) - Math.min(...all.map((corner) => corner[axis]))));
  const kept: (readonly [number, number, number])[] = [];
  for (const corner of all) {
    if (kept.every((other) => Math.hypot(corner[0] - other[0], corner[1] - other[1], corner[2] - other[2]) > CLOSE * size)) {
      kept.push(corner);
    }
  }
  return Float32Array.from(kept.flat());
}

/** Places of a piece's fresh corners in the solid that broke, by vertex; undefined on the skin. */
function freshPlaces({ mesh, fresh, center }: RockShard): (string | undefined)[] {
  const { positions } = mesh;
  return Array.from(fresh, (value, vertex) =>
    value > 0.5 ? keyOf(positions[vertex * 3] + center[0], positions[vertex * 3 + 1] + center[1], positions[vertex * 3 + 2] + center[2]) : undefined
  );
}

/** The plane that best parts two pieces, by the face they share; it looks away from the first. */
function seamOf({ mesh, center }: RockShard, own: readonly (string | undefined)[], other: ReadonlySet<string>): Seam | undefined {
  const { positions: p, indices } = mesh;
  const normal: Vector = [0, 0, 0];
  const middle: Vector = [0, 0, 0];
  let weight = 0;
  for (let at = 0; at < indices.length; at += 3) {
    const corners = [indices[at], indices[at + 1], indices[at + 2]];
    if (!corners.every((vertex) => own[vertex] !== undefined && other.has(own[vertex]!))) {
      continue;
    }
    const [a, b, c] = corners.map((vertex) => vertex * 3);
    const [ux, uy, uz] = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]];
    const [vx, vy, vz] = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]];
    const face: Vector = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const area = Math.hypot(...face);
    weight += area;
    for (let axis = 0; axis < 3; axis += 1) {
      normal[axis] += face[axis];
      middle[axis] += ((p[a + axis] + p[b + axis] + p[c + axis]) / 3 + center[axis]) * area;
    }
  }
  const length = Math.hypot(...normal);
  if (length < 1e-9 || weight < 1e-9) {
    return undefined;
  }
  const unit = normal.map((value) => value / length) as Vector;
  return { normal: unit, offset: unit.reduce((sum, value, axis) => sum + (value * middle[axis]) / weight, 0) };
}

/**
 * Convex hulls for pieces that fill a solid, around their own centres. Rough
 * faces make plain hulls of neighbours overlap, and physics would throw them
 * apart; here each keeps to its own side of the faces it shares.
 */
export function partedHulls(shards: readonly RockShard[], margin: number): Float32Array[] {
  const places = shards.map(freshPlaces);
  const sets = places.map((list) => new Set(list.filter((place) => place !== undefined)));
  const seams = shards.map((): Seam[] => []);
  shards.forEach((shard, index) => {
    for (const other of shard.touching) {
      const seam = other > index ? seamOf(shard, places[index], sets[other]) : undefined;
      if (seam !== undefined) {
        seams[index].push(seam);
        seams[other].push({ normal: seam.normal.map((value) => -value) as Vector, offset: -seam.offset });
      }
    }
  });
  return shards.map(({ mesh, center }, index) => {
    const points = Float32Array.from(mesh.positions);
    // Twice, as moving a corner behind one face may bring it before another.
    for (let round = 0; round < 2; round += 1) {
      for (const { normal: [x, y, z], offset } of seams[index]) {
        const limit = offset - margin - (x * center[0] + y * center[1] + z * center[2]);
        if (limit < 0.002) {
          continue;
        }
        for (let at = 0; at < points.length; at += 3) {
          const over = points[at] * x + points[at + 1] * y + points[at + 2] * z - limit;
          if (over > 0) {
            points[at] -= x * over;
            points[at + 1] -= y * over;
            points[at + 2] -= z * over;
          }
        }
      }
    }
    return hullCorners(points);
  });
}
