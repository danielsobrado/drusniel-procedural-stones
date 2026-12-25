import type { SurfacePoints } from './gatherColour';
import { PointGrid } from './surfaceSampler';

/** Spread of a splat for a spacing of one. Wide enough to close the surface, no wider. */
const SPREAD = 0.64;
/** Thickness against the spread. */
const FLATNESS = 0.12;
/** Narrowest that a splat gets across a sharp edge, against its width along it. */
const NARROWEST = 0.72;
/** Change of the normal from one neighbour to the next at which narrowing begins and is done. */
const BEND = [0.25, 1.1] as const;
const REACH = 1.7;

const smooth = (from: number, to: number, value: number): number => {
  const part = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return part * part * (3 - 2 * part);
};

/** Unit quaternion of a frame whose third axis is the normal and whose first is a tangent. */
export function frameRotation(tangent: readonly number[], normal: readonly number[], target: Float32Array, at: number): void {
  const [ax, ay, az] = tangent;
  const [cx, cy, cz] = normal;
  const [bx, by, bz] = [cy * az - cz * ay, cz * ax - cx * az, cx * ay - cy * ax];
  const trace = ax + by + cz;
  let turn: [number, number, number, number];
  if (trace > 0) {
    const s = 2 * Math.sqrt(trace + 1);
    turn = [(bz - cy) / s, (cx - az) / s, (ay - bx) / s, s / 4];
  } else if (ax > by && ax > cz) {
    const s = 2 * Math.sqrt(1 + ax - by - cz);
    turn = [s / 4, (bx + ay) / s, (cx + az) / s, (bz - cy) / s];
  } else if (by > cz) {
    const s = 2 * Math.sqrt(1 + by - ax - cz);
    turn = [(bx + ay) / s, s / 4, (cy + bz) / s, (cx - az) / s];
  } else {
    const s = 2 * Math.sqrt(1 + cz - ax - by);
    turn = [(cx + az) / s, (cy + bz) / s, s / 4, (ay - bx) / s];
  }
  target.set(turn, at);
}

/** Some direction across a normal. */
export function acrossOf([x, y, z]: readonly number[]): [number, number, number] {
  const flat = Math.abs(y) < 0.9;
  const [ax, ay, az] = flat ? [z, 0, -x] : [0, -z, y];
  const length = Math.hypot(ax, ay, az) || 1;
  return [ax / length, ay / length, az / length];
}

/** Lay flat splats on the surface: round where it is even, narrow across its edges. */
export function shapeSplats(points: SurfacePoints, grid: PointGrid): { readonly scale: Float32Array; readonly rotation: Float32Array } {
  const { count, position, normal, spacing } = points;
  const scale = new Float32Array(count * 3);
  const rotation = new Float32Array(count * 4);
  for (let index = 0; index < count; index += 1) {
    const at = index * 3;
    const up = [normal[at], normal[at + 1], normal[at + 2]] as const;
    const first = acrossOf(up);
    const second = [up[1] * first[2] - up[2] * first[1], up[2] * first[0] - up[0] * first[2], up[0] * first[1] - up[1] * first[0]] as const;
    const pitch = spacing[index];
    let [xx, xy, yy] = [0, 0, 0];
    grid.near(position[at], position[at + 1], position[at + 2], pitch * REACH, (other) => {
      if (other === index) {
        return;
      }
      const to = other * 3;
      const [dx, dy, dz] = [position[to] - position[at], position[to + 1] - position[at + 1], position[to + 2] - position[at + 2]];
      const u = dx * first[0] + dy * first[1] + dz * first[2];
      const v = dx * second[0] + dy * second[1] + dz * second[2];
      const length = Math.hypot(u, v);
      const turn = Math.hypot(normal[to] - up[0], normal[to + 1] - up[1], normal[to + 2] - up[2]);
      const bend = smooth(BEND[0], BEND[1], turn);
      if (length > 0 && bend > 0) {
        xx += (bend * u * u) / (length * length);
        xy += (bend * u * v) / (length * length);
        yy += (bend * v * v) / (length * length);
      }
    });
    const angle = 0.5 * Math.atan2(2 * xy, xx - yy);
    const middle = (xx + yy) / 2;
    const lean = Math.hypot((xx - yy) / 2, xy);
    // Bending one way only marks an edge; bending every way marks a tip.
    const across = Math.min(1, middle + lean);
    const along = Math.min(1, Math.max(0, middle - lean) * 0.6);
    const tangent = [0, 1, 2].map((axis) => first[axis] * Math.cos(angle) + second[axis] * Math.sin(angle));
    const spread = pitch * SPREAD;
    scale[at] = spread * (1 - (1 - NARROWEST) * across);
    scale[at + 1] = spread * (1 - (1 - NARROWEST) * along);
    scale[at + 2] = spread * FLATNESS;
    frameRotation(tangent, up, rotation, index * 4);
  }
  return { scale, rotation };
}

/** Give splats that no view saw the colour of those beside them. Returns which have one now. */
export function fillUnseen(points: SurfacePoints, grid: PointGrid, color: Float32Array, seen: Uint8Array, rounds = 4): Uint8Array {
  let known = seen;
  for (let round = 0; round < rounds; round += 1) {
    const next = known.slice();
    let filled = 0;
    for (let index = 0; index < points.count; index += 1) {
      if (known[index] === 1) {
        continue;
      }
      const at = index * 3;
      let [weight, r, g, b] = [0, 0, 0, 0];
      grid.near(points.position[at], points.position[at + 1], points.position[at + 2], points.spacing[index] * 2.5, (other, squared) => {
        if (known[other] === 1) {
          const near = 1 / (squared + 1e-9);
          weight += near;
          r += color[other * 3] * near;
          g += color[other * 3 + 1] * near;
          b += color[other * 3 + 2] * near;
        }
      });
      if (weight > 0) {
        color.set([r / weight, g / weight, b / weight], at);
        next[index] = 1;
        filled += 1;
      }
    }
    known = next;
    if (filled === 0) {
      break;
    }
  }
  return known;
}

/** Average of the colours round every splat, weighed as overlapping splats mix on screen. */
export function mixedColours(points: SurfacePoints, grid: PointGrid, color: Float32Array, reach = 1): Float32Array {
  const mixed = new Float32Array(color.length);
  for (let index = 0; index < points.count; index += 1) {
    const at = index * 3;
    const wide = points.spacing[index] * reach;
    const spread = 2 * (wide * SPREAD) ** 2;
    let [weight, r, g, b] = [0, 0, 0, 0];
    grid.near(points.position[at], points.position[at + 1], points.position[at + 2], wide * REACH, (other, squared) => {
      const share = Math.exp(-squared / spread);
      weight += share;
      r += share * color[other * 3];
      g += share * color[other * 3 + 1];
      b += share * color[other * 3 + 2];
    });
    mixed.set([r / weight, g / weight, b / weight], at);
  }
  return mixed;
}

/** Overstate the differences between neighbours by what mixing on screen will take away again. */
export function sharpenColours(points: SurfacePoints, grid: PointGrid, wanted: Float32Array, rounds = 2, strength = 0.8): Float32Array {
  const color = wanted.slice();
  for (let round = 0; round < rounds; round += 1) {
    const mixed = mixedColours(points, grid, color);
    for (let at = 0; at < color.length; at += 1) {
      color[at] = Math.min(1, Math.max(0, color[at] + strength * (wanted[at] - mixed[at])));
    }
  }
  return color;
}
