export type Vector3 = readonly [number, number, number];

/** Half-space `normal · point <= distance`. */
export interface CutPlane {
  readonly normal: Vector3;
  readonly distance: number;
  /** Rounds an edge between two faces. */
  readonly bevel?: boolean;
  /** Parts two blocks of one body. */
  readonly isJoint?: boolean;
}

export interface CutFace {
  readonly plane: number;
  readonly points: readonly Vector3[];
}

const EXTENT = 40;
const EPSILON = 1e-7;
const MINIMUM_AREA = 1e-6;
const WELD = 1e5;

export const dot = (a: Vector3, b: Vector3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const scale = (a: Vector3, s: number): Vector3 => [a[0] * s, a[1] * s, a[2] * s];
export const add = (a: Vector3, b: Vector3): Vector3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const subtract = (a: Vector3, b: Vector3): Vector3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const cross = (a: Vector3, b: Vector3): Vector3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0]
];
export const mix = (a: Vector3, b: Vector3, t: number): Vector3 => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t
];

export function normalize(a: Vector3): Vector3 {
  return scale(a, 1 / (Math.hypot(...a) || 1));
}

function clip(points: readonly Vector3[], { normal, distance }: CutPlane): Vector3[] {
  const result: Vector3[] = [];
  points.forEach((point, index) => {
    const next = points[(index + 1) % points.length];
    const here = dot(normal, point) - distance;
    const there = dot(normal, next) - distance;
    if (here <= EPSILON) {
      result.push(point);
    }
    if ((here > EPSILON && there < -EPSILON) || (here < -EPSILON && there > EPSILON)) {
      result.push(mix(point, next, here / (here - there)));
    }
  });
  return result;
}

export function pointKey(point: Vector3): string {
  return point.map((value) => Math.round(value * WELD)).join(',');
}

function withoutRepeats(points: readonly Vector3[]): Vector3[] {
  return points.filter(
    (point, index) => pointKey(point) !== pointKey(points[(index + 1) % points.length])
  );
}

function polygonArea(points: readonly Vector3[]): number {
  let sum: Vector3 = [0, 0, 0];
  for (let index = 1; index < points.length - 1; index += 1) {
    sum = add(sum, cross(subtract(points[index], points[0]), subtract(points[index + 1], points[0])));
  }
  return Math.hypot(...sum) / 2;
}

/** Faces of the convex body all planes enclose, wound counter-clockwise from outside. */
export function cutBody(planes: readonly CutPlane[]): CutFace[] {
  return planes.flatMap((plane, index) => {
    const { normal, distance } = plane;
    const helper: Vector3 = Math.abs(normal[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const tangent = normalize(cross(helper, normal));
    const bitangent = cross(normal, tangent);
    const centre = scale(normal, distance);
    const corner = (u: number, v: number): Vector3 =>
      add(centre, add(scale(tangent, u * EXTENT), scale(bitangent, v * EXTENT)));
    let points: Vector3[] = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
    for (let other = 0; other < planes.length && points.length >= 3; other += 1) {
      if (other !== index) {
        points = clip(points, planes[other]);
      }
    }
    points = withoutRepeats(points);
    return points.length >= 3 && polygonArea(points) > MINIMUM_AREA ? [{ plane: index, points }] : [];
  });
}

/** Planes that shave `width` off every sharp edge of the body. */
export function bevelPlanes(
  planes: readonly CutPlane[],
  faces: readonly CutFace[],
  width: number
): CutPlane[] {
  const owners = new Map<string, number>();
  const bevels: CutPlane[] = [];
  for (const { plane, points } of faces) {
    points.forEach((point, index) => {
      const next = points[(index + 1) % points.length];
      const [from, to] = [pointKey(point), pointKey(next)];
      const other = owners.get(`${to}|${from}`);
      if (other === undefined) {
        owners.set(`${from}|${to}`, plane);
        return;
      }
      const first = planes[plane].normal;
      const second = planes[other].normal;
      const normal = normalize(add(first, second));
      const cosHalf = dot(first, normal);
      const sinHalf = Math.sqrt(Math.max(0, 1 - cosHalf * cosHalf));
      bevels.push({ normal, distance: dot(normal, point) - width * sinHalf * 0.5, bevel: true });
    });
  }
  return bevels;
}

/** Signed distance to a convex body; negative inside. */
export function bodyDistance(planes: readonly CutPlane[], point: Vector3): number {
  let distance = -Infinity;
  for (const plane of planes) {
    distance = Math.max(distance, dot(plane.normal, point) - plane.distance);
  }
  return distance;
}
