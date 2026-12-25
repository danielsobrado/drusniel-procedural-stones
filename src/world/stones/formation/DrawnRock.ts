/** Triangles as they are drawn. */
export interface DrawnMesh {
  readonly positions: ArrayLike<number>;
  readonly indices: ArrayLike<number>;
}

type Vector = readonly [number, number, number];

const minus = (a: Vector, b: Vector): Vector => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vector, b: Vector): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vector, b: Vector): Vector => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Side of a cell of the search grid, in metres. */
const CELL = 0.5;
/** Cells along each axis that keep apart; farther ones may share a key, which only costs time. */
const SPAN = 1024;

const keyOf = (x: number, y: number, z: number): number => ((x & (SPAN - 1)) * SPAN + (y & (SPAN - 1))) * SPAN + (z & (SPAN - 1));

/** From the nearest point of a triangle to a point. */
function gapTo(point: Vector, a: Vector, b: Vector, c: Vector): Vector {
  const [ab, ac, ap] = [minus(b, a), minus(c, a), minus(point, a)];
  const normal = cross(ab, ac);
  const size = dot(normal, normal);
  if (size > 0) {
    const v = dot(cross(ap, ac), normal) / size;
    const w = dot(cross(ab, ap), normal) / size;
    if (v >= 0 && w >= 0 && v + w <= 1) {
      const height = dot(ap, normal) / size;
      return [normal[0] * height, normal[1] * height, normal[2] * height];
    }
  }
  let nearest = ap;
  for (const [from, to] of [[a, b], [b, c], [c, a]] as const) {
    const side = minus(to, from);
    const off = minus(point, from);
    const along = Math.min(1, Math.max(0, dot(off, side) / Math.max(dot(side, side), Number.EPSILON)));
    const gap: Vector = [off[0] - side[0] * along, off[1] - side[1] * along, off[2] - side[2] * along];
    if (dot(gap, gap) < dot(nearest, nearest)) {
      nearest = gap;
    }
  }
  return nearest;
}

/** Height over drawn rock, negative below its faces and never more than the reach. */
export function heightOver(meshes: readonly DrawnMesh[], reach: number): (x: number, y: number, z: number) => number {
  const corners: (readonly [Vector, Vector, Vector])[] = [];
  const cells = new Map<number, number[]>();
  for (const { positions, indices } of meshes) {
    const corner = (at: number): Vector => [positions[indices[at] * 3], positions[indices[at] * 3 + 1], positions[indices[at] * 3 + 2]];
    for (let face = 0; face < indices.length; face += 3) {
      const triangle = [corner(face), corner(face + 1), corner(face + 2)] as const;
      const [low, high] = [-reach, reach].map((margin) =>
        [0, 1, 2].map((axis) => {
          const along = triangle.map((point) => point[axis]);
          return Math.floor(((margin < 0 ? Math.min(...along) : Math.max(...along)) + margin) / CELL);
        })
      );
      const name = corners.push(triangle) - 1;
      for (let x = low[0]; x <= high[0]; x += 1) {
        for (let y = low[1]; y <= high[1]; y += 1) {
          for (let z = low[2]; z <= high[2]; z += 1) {
            const key = keyOf(x, y, z);
            const held = cells.get(key);
            if (held === undefined) {
              cells.set(key, [name]);
            } else {
              held.push(name);
            }
          }
        }
      }
    }
  }
  return (x, y, z) => {
    const point: Vector = [x, y, z];
    let least = reach * reach;
    let height = reach;
    let lean = 0;
    for (const name of cells.get(keyOf(Math.floor(x / CELL), Math.floor(y / CELL), Math.floor(z / CELL))) ?? []) {
      const [a, b, c] = corners[name];
      const gap = gapTo(point, a, b, c);
      const far = dot(gap, gap);
      if (far > least + 1e-9) {
        continue;
      }
      const normal = cross(minus(b, a), minus(c, a));
      const side = dot(gap, normal) / Math.max(Math.sqrt(dot(normal, normal)), Number.EPSILON);
      // Faces that share the nearest edge or corner disagree about the side; the one that is met most squarely knows.
      if (far < least - 1e-9 || Math.abs(side) > Math.abs(lean)) {
        lean = side;
        height = (side < 0 ? -1 : 1) * Math.sqrt(far);
        least = Math.min(least, far);
      }
    }
    return height;
  };
}
