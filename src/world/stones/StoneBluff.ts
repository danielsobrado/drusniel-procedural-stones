type Numbers = ArrayLike<number>;

/** Corners closer than this, in metres, are one point of the rock. */
const WELD = 0.001;
/** Points along each axis that can be told apart: 200 m at that distance. */
const SPAN = 200_000;
/** Share of the faces round the neighbours of a point in what counts as its slope. */
const WIDER = 0.6;

/**
 * How much more level each vertex lies than the rock around it. Snow and dust go by the
 * slope of the place, so that a lone level triangle does not turn white up to its edges.
 */
export function measureBluff(positions: Numbers, normals: Numbers, indices: Numbers): Float32Array {
  const count = positions.length / 3;
  const named = new Map<number, number>();
  const points = new Uint32Array(count);
  for (let vertex = 0; vertex < count; vertex += 1) {
    let key = 0;
    for (let axis = 0; axis < 3; axis += 1) {
      key = key * SPAN + Math.round(positions[vertex * 3 + axis] / WELD) + SPAN / 2;
    }
    const known = named.get(key);
    points[vertex] = known ?? named.size;
    if (known === undefined) {
      named.set(key, named.size);
    }
  }
  const near = new Float64Array(named.size * 3);
  for (let face = 0; face < indices.length; face += 3) {
    const [a, b, c] = [indices[face] * 3, indices[face + 1] * 3, indices[face + 2] * 3];
    const [ux, uy, uz] = [positions[b] - positions[a], positions[b + 1] - positions[a + 1], positions[b + 2] - positions[a + 2]];
    const [vx, vy, vz] = [positions[c] - positions[a], positions[c + 1] - positions[a + 1], positions[c + 2] - positions[a + 2]];
    const facing = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    for (let corner = 0; corner < 3; corner += 1) {
      const at = points[indices[face + corner]] * 3;
      near[at] += facing[0];
      near[at + 1] += facing[1];
      near[at + 2] += facing[2];
    }
  }
  const wide = new Float64Array(near.length);
  const met = new Uint16Array(named.size);
  for (let corner = 0; corner < indices.length; corner += 1) {
    const [from, to] = [points[indices[corner]], points[indices[corner % 3 === 2 ? corner - 2 : corner + 1]]];
    met[from] += 1;
    for (let axis = 0; axis < 3; axis += 1) {
      wide[from * 3 + axis] += near[to * 3 + axis];
    }
  }
  return Float32Array.from({ length: count }, (_, vertex) => {
    const point = points[vertex];
    const [x, y, z] = [0, 1, 2].map((axis) => {
      const at = point * 3 + axis;
      return near[at] * (1 - WIDER) + (wide[at] / Math.max(1, met[point])) * WIDER;
    });
    return Math.max(0, normals[vertex * 3 + 1] - y / Math.max(Math.hypot(x, y, z), Number.EPSILON));
  });
}
