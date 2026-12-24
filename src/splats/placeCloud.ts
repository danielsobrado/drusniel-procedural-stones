import { cloudBounds, createCloud, type SplatCloud } from './SplatCloud';

export interface Placement {
  readonly size: number;
  /** Degrees about the upright axis, then a lean towards the viewer. */
  readonly turn: number;
  readonly tilt: number;
  readonly lift: number;
  /** Shares of the width, height and depth to keep; the lowest part stays. */
  readonly keep: readonly [number, number, number];
}

const DEGREE = Math.PI / 180;
/** Share of strays at every side that do not count when a cloud is measured. */
const STRAYS = 0.005;

/** Crop a cloud, stand it on the ground at the origin, and turn and scale it. */
export function placeCloud(cloud: SplatCloud, { size, turn, tilt, lift, keep }: Placement): SplatCloud {
  const [hx, hy] = [(tilt * DEGREE) / 2, (turn * DEGREE) / 2];
  // Lean first, then turn.
  const q = [Math.sin(hx) * Math.cos(hy), Math.cos(hx) * Math.sin(hy), -Math.sin(hx) * Math.sin(hy), Math.cos(hx) * Math.cos(hy)];
  const rotate = (x: number, y: number, z: number): [number, number, number] => {
    const [tx, ty, tz] = [2 * (q[1] * z - q[2] * y), 2 * (q[2] * x - q[0] * z), 2 * (q[0] * y - q[1] * x)];
    return [x + q[3] * tx + q[1] * tz - q[2] * ty, y + q[3] * ty + q[2] * tx - q[0] * tz, z + q[3] * tz + q[0] * ty - q[1] * tx];
  };
  const placed = createCloud(cloud.count, cloud.sh1 !== null);
  for (let index = 0; index < cloud.count; index += 1) {
    const at = index * 3;
    placed.position.set(rotate(cloud.position[at], cloud.position[at + 1], cloud.position[at + 2]), at);
  }
  const { min, max } = cloudBounds(placed, STRAYS);
  const middle = [(min[0] + max[0]) / 2, min[1], (min[2] + max[2]) / 2];
  const half = [((max[0] - min[0]) / 2) * keep[0], (max[1] - min[1]) * keep[1], ((max[2] - min[2]) / 2) * keep[2]];
  const whole = keep.map((share) => share >= 1);
  let count = 0;
  for (let index = 0; index < cloud.count; index += 1) {
    const [x, y, z] = [0, 1, 2].map((axis) => placed.position[index * 3 + axis] - middle[axis]);
    if ((!whole[0] && Math.abs(x) > half[0]) || (!whole[1] && y > half[1]) || (!whole[2] && Math.abs(z) > half[2])) {
      continue;
    }
    placed.position.set([x * size, y * size + lift, z * size], count * 3);
    for (let axis = 0; axis < 3; axis += 1) {
      placed.scale[count * 3 + axis] = cloud.scale[index * 3 + axis] * size;
      placed.color[count * 3 + axis] = cloud.color[index * 3 + axis];
    }
    placed.opacity[count] = cloud.opacity[index];
    const [bx, by, bz, bw] = cloud.rotation.subarray(index * 4, index * 4 + 4);
    placed.rotation.set([
      q[3] * bx + q[0] * bw + q[1] * bz - q[2] * by,
      q[3] * by - q[0] * bz + q[1] * bw + q[2] * bx,
      q[3] * bz + q[0] * by - q[1] * bx + q[2] * bw,
      q[3] * bw - q[0] * bx - q[1] * by - q[2] * bz
    ], count * 4);
    if (cloud.sh1 !== null && placed.sh1 !== null) {
      for (let channel = 0; channel < 3; channel += 1) {
        // The linear harmonics follow -y, z and -x, so they turn like a direction.
        const from = index * 9 + channel;
        const [x1, y1, z1] = rotate(-cloud.sh1[from + 6], -cloud.sh1[from], cloud.sh1[from + 3]);
        const to = count * 9 + channel;
        placed.sh1[to] = -y1;
        placed.sh1[to + 3] = z1;
        placed.sh1[to + 6] = -x1;
      }
    }
    count += 1;
  }
  return {
    count,
    position: placed.position.slice(0, count * 3),
    scale: placed.scale.slice(0, count * 3),
    rotation: placed.rotation.slice(0, count * 4),
    opacity: placed.opacity.slice(0, count),
    color: placed.color.slice(0, count * 3),
    sh1: placed.sh1?.slice(0, count * 9) ?? null
  };
}
