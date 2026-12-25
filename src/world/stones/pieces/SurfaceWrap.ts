import type { Bounds } from '../formation/FormationField';
import type { Point } from './PieceTypes';
import { raise } from '../../raise';

type Distance = (x: number, y: number, z: number) => number;

/** Room round a body in which its distances are read from the lattice. */
const MARGIN = 1.5;
/** Rock with filled joints counts as this much deeper, since the distances within still end at them. */
const FILLED = 2;
const SETTLE_STEPS = 3;
const LONGEST_PULL = 0.8;
const LEAST_SLOPE = 0.15;
/** Slopes flatter than this have no level direction worth keeping. */
const LEVEL_FROM = 0.75;

export function dot(a: Point, b: Point): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function cross(a: Point, b: Point): Point {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

export function unit([x, y, z]: Point): Point {
  const length = Math.hypot(x, y, z) || 1;
  return [x / length, y / length, z / length];
}

/** `direction` without its part along a normal. */
function along(direction: Point, normal: Point): Point {
  const part = dot(direction, normal);
  return unit([direction[0] - normal[0] * part, direction[1] - normal[1] * part, direction[2] - normal[2] * part]);
}

/** Distances round a body, read from a lattice that is filled where it is asked. */
function boxedLattice(distance: Distance, { min, max }: Bounds, pitch: number, reach: number): Distance {
  const origin = min.map((value) => value - MARGIN) as [number, number, number];
  const [countX, countY, countZ] = origin.map((from, axis) => Math.ceil((max[axis] + MARGIN - from) / pitch) + 2);
  const [strideY, strideZ] = [countX, countX * countY];
  const known = new Float32Array(strideZ * countZ).fill(NaN);
  const at = (x: number, y: number, z: number): number => {
    const index = x + y * strideY + z * strideZ;
    let value = known[index];
    if (Number.isNaN(value)) {
      value = Math.min(reach, Math.max(-reach, distance(origin[0] + x * pitch, origin[1] + y * pitch, origin[2] + z * pitch)));
      known[index] = value;
    }
    return value;
  };
  return (px, py, pz) => {
    const u = (px - origin[0]) / pitch;
    const v = (py - origin[1]) / pitch;
    const w = (pz - origin[2]) / pitch;
    // Beyond the box the nearest point of it answers, and the way there is added.
    const cu = Math.min(countX - 1.001, Math.max(0, u));
    const cv = Math.min(countY - 1.001, Math.max(0, v));
    const cw = Math.min(countZ - 1.001, Math.max(0, w));
    const x = Math.floor(cu);
    const y = Math.floor(cv);
    const z = Math.floor(cw);
    const s = cu - x;
    const t = cv - y;
    const r = cw - z;
    const inside =
      ((at(x, y, z) * (1 - s) + at(x + 1, y, z) * s) * (1 - t) + (at(x, y + 1, z) * (1 - s) + at(x + 1, y + 1, z) * s) * t) * (1 - r) +
      ((at(x, y, z + 1) * (1 - s) + at(x + 1, y, z + 1) * s) * (1 - t) + (at(x, y + 1, z + 1) * (1 - s) + at(x + 1, y + 1, z + 1) * s) * t) * r;
    return cu === u && cv === v && cw === w ? inside : inside + Math.hypot(u - cu, v - cv, w - cw) * pitch;
  };
}

/**
 * Distances of a body whose joints are filled: each is the mean of those round it, which
 * leaves broad faces where they are and closes what lies between two near ones.
 */
function closed(distance: Distance, bounds: Bounds, pitch: number, bridge: number, reach: number): Distance {
  const near = boxedLattice(distance, bounds, pitch, reach);
  const steps = Math.max(1, Math.round(bridge / 2 / pitch));
  const span = 2 * steps + 1;
  const step = bridge / 2 / steps;
  const offsets = Array.from({ length: raise(span, 3) }, (_, at): Point =>
    [((at % span) - steps) * step, ((Math.floor(at / span) % span) - steps) * step, (Math.floor(at / span ** 2) - steps) * step]);
  return (x, y, z) => {
    const own = near(x, y, z);
    if (Math.abs(own) > bridge) {
      return own > 0 ? own : own * FILLED;
    }
    let sum = 0;
    for (const [dx, dy, dz] of offsets) {
      // Open space counts only as far as the joints are wide, rock as deep as it is.
      sum += Math.min(bridge / 2, near(x + dx, Math.max(0, y + dy), z + dz));
    }
    const mean = sum / offsets.length;
    return mean < 0 ? mean * FILLED : mean + (own - mean) * Math.max(0, own / bridge);
  };
}

/** A body's surface, smoothed so far that pieces can follow it. */
export class SmoothSurface {
  public readonly distance: Distance;

  public constructor(
    distance: Distance,
    public readonly bounds: Bounds,
    private readonly pitch: number,
    /** Rock runs straight on below this height, as if the ground hid it. */
    floor: number,
    reach: number,
    /** Joints narrower than this are closed. */
    bridge = 0
  ) {
    const lattice = boxedLattice(bridge > 0 ? closed(distance, bounds, pitch, bridge, reach) : distance, bounds, pitch, reach);
    this.distance = (x, y, z) => lattice(x, Math.max(y, floor), z);
  }

  /** How fast the distance grows, which slim tapering rock overstates or understates. */
  private slopes([x, y, z]: Point): Point {
    const step = this.pitch / 2;
    return [
      this.distance(x + step, y, z) - this.distance(x - step, y, z),
      this.distance(x, y + step, z) - this.distance(x, y - step, z),
      this.distance(x, y, z + step) - this.distance(x, y, z - step)
    ];
  }

  public normal(point: Point): Point {
    return unit(this.slopes(point));
  }

  /** Metres between a point and the surface, whatever the scale of the distances there. */
  public offset(point: Point): number {
    return this.distance(...point) / Math.max(LEAST_SLOPE, Math.hypot(...this.slopes(point)) / this.pitch);
  }

  /** The point of the surface near a given one. */
  public settle(point: Point): Point {
    let [x, y, z] = point;
    for (let step = 0; step < SETTLE_STEPS; step += 1) {
      const [sx, sy, sz] = this.slopes([x, y, z]);
      const steep = Math.hypot(sx, sy, sz) || 1;
      const away = this.distance(x, y, z) / Math.max(LEAST_SLOPE, steep / this.pitch);
      const pull = Math.min(LONGEST_PULL, Math.max(-LONGEST_PULL, away)) / steep;
      x -= sx * pull;
      y -= sy * pull;
      z -= sz * pull;
    }
    return [x, y, z];
  }
}

/** Points and normals of a surface on a net of steps right and up from a middle. */
export interface SurfaceNet {
  readonly columns: number;
  readonly rows: number;
  readonly points: readonly Point[];
  readonly normals: readonly Point[];
}

/**
 * Walk over a surface in steps of `right` and `up` from its middle. Rows stay
 * level on steep rock, whatever way it turns, so beds laid along them do too.
 */
export function walkSurface(
  surface: SmoothSurface,
  middle: Point,
  upwards: Point,
  [halfColumns, stepX]: readonly [number, number],
  [halfRows, stepY]: readonly [number, number],
  levelled: boolean
): SurfaceNet {
  const columns = halfColumns * 2 + 1;
  const rows = halfRows * 2 + 1;
  const points: Point[] = new Array(columns * rows);
  const normals: Point[] = new Array(columns * rows);
  const start = surface.settle(middle);
  const facing = surface.normal(start);

  const walk = (
    from: Point, normal: Point, heading: Point, count: number, step: number, level: boolean, put: (index: number, point: Point, normal: Point, heading: Point) => void
  ): void => {
    let [point, own, direction] = [from, normal, heading];
    for (let index = 1; index <= count; index += 1) {
      point = surface.settle([point[0] + direction[0] * step, point[1] + direction[1] * step, point[2] + direction[2] * step]);
      own = surface.normal(point);
      if (level && Math.abs(own[1]) < LEVEL_FROM) {
        direction = [direction[0], 0, direction[2]];
      }
      direction = along(direction, own);
      put(index, point, own, direction);
    }
  };

  const row = (at: number, point: Point, normal: Point, up: Point): void => {
    const middleOf = at * columns + halfColumns;
    points[middleOf] = point;
    normals[middleOf] = normal;
    const right = along(cross(up, normal), normal);
    for (const side of [1, -1]) {
      const heading: Point = [right[0] * side, right[1] * side, right[2] * side];
      walk(point, normal, heading, halfColumns, stepX, levelled, (index, spot, own) => {
        points[middleOf + index * side] = spot;
        normals[middleOf + index * side] = own;
      });
    }
  };

  const up = along(upwards, facing);
  row(halfRows, start, facing, up);
  for (const side of [1, -1]) {
    walk(start, facing, [up[0] * side, up[1] * side, up[2] * side], halfRows, stepY, false, (index, point, normal, heading) =>
      row(halfRows + index * side, point, normal, [heading[0] * side, heading[1] * side, heading[2] * side])
    );
  }
  // Softening cuts across bends, so the net is laid back onto the rock.
  const laid = softened(softened(points, columns, rows), columns, rows).map((point) => surface.settle(point));
  return { columns, rows, points: laid, normals: softened(softened(normals, columns, rows), columns, rows) };
}

/** Mean of every entry of a net with its neighbours. */
function softened(net: readonly Point[], columns: number, rows: number): Point[] {
  return net.map((own, at) => {
    const [column, row] = [at % columns, Math.floor(at / columns)];
    const sum = [own[0] * 2, own[1] * 2, own[2] * 2];
    const add = (first: number, second: number): void => {
      for (let axis = 0; axis < 3; axis += 1) {
        sum[axis] += net[first][axis] + net[second][axis];
      }
    };
    let weight = 2;
    // Borders only follow their own line, so that the net keeps its size.
    if (column > 0 && column < columns - 1) {
      add(at - 1, at + 1);
      weight += 2;
    }
    if (row > 0 && row < rows - 1) {
      add(at - columns, at + columns);
      weight += 2;
    }
    return [sum[0] / weight, sum[1] / weight, sum[2] / weight];
  });
}
