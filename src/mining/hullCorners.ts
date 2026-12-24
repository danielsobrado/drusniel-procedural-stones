const HULL_CORNERS = 72;
/** Corners nearer to each other than this share of the piece are one, as nearly flush faces tremble. */
const CLOSE = 0.07;

const known = new WeakMap<object, Float32Array>();

/**
 * Corners of a small convex hull round points: the furthest one in each of many directions. Kept with the
 * points, so that a host can ask for them ahead of a break; the answer is not to be changed.
 */
export function hullCorners(positions: ArrayLike<number>): Float32Array {
  let corners = known.get(positions as object);
  if (corners === undefined) {
    corners = findCorners(positions);
    known.set(positions as object, corners);
  }
  return corners;
}

function findCorners(positions: ArrayLike<number>): Float32Array {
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
