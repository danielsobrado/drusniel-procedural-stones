import type { Pose, Rotation } from './BreakAnimator';
import type { Point } from './MiningTypes';

export const STILL: Pose = { position: [0, 0, 0], rotation: [0, 0, 0, 1] };

export function turned([x, y, z]: Point, [qx, qy, qz, qw]: Rotation): Point {
  const [tx, ty, tz] = [2 * (qy * z - qz * y), 2 * (qz * x - qx * z), 2 * (qx * y - qy * x)];
  return [x + qw * tx + qy * tz - qz * ty, y + qw * ty + qz * tx - qx * tz, z + qw * tz + qx * ty - qy * tx];
}

/** A point of a posed space, in the space around it. */
export function outward(point: Point, { position, rotation }: Pose): Point {
  const [x, y, z] = turned(point, rotation);
  return [x + position[0], y + position[1], z + position[2]];
}

/** A point around a posed space, in that space. */
export function inward([x, y, z]: Point, { position, rotation: [qx, qy, qz, qw] }: Pose): Point {
  return turned([x - position[0], y - position[1], z - position[2]], [-qx, -qy, -qz, qw]);
}

/** Between two poses, by the shorter way round. */
export function between(a: Pose, b: Pose, share: number): Pose {
  const [p, q] = [a.position, b.position];
  const near = a.rotation.reduce((sum, value, at) => sum + value * b.rotation[at], 0) < 0 ? -1 : 1;
  const rotation = a.rotation.map((value, at) => value + (b.rotation[at] * near - value) * share);
  const length = Math.hypot(...rotation) || 1;
  return {
    position: [p[0] + (q[0] - p[0]) * share, p[1] + (q[1] - p[1]) * share, p[2] + (q[2] - p[2]) * share],
    rotation: rotation.map((value) => value / length) as unknown as Rotation
  };
}
