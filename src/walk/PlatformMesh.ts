import type { StoneMeshData } from '../world/stones/StoneGeometry';

/** Share of a stone's height above which it becomes the walkable top. */
const SHOULDER = 0.5;
const STRIP_HALF_WIDTH = 0.25;
const ROUGHNESS_SHARE = 0.32;

export interface PlatformShape {
  readonly positions: Float32Array;
  /** Reach of the top from the centre, forwards and backwards along +z. */
  readonly front: number;
  readonly back: number;
}

/** Turn a stone into a pillar with a level or tilted top whose bumps are kept. */
export function shapePlatform(
  mesh: StoneMeshData,
  options: { radius: number; top: number; slope: number; roughness: number; yaw: number }
): PlatformShape {
  const { radius, top, slope, roughness, yaw } = options;
  const { height, footprintRadius } = mesh.metrics;
  const scale = radius / footprintRadius;
  const rise = Math.tan((slope * Math.PI) / 180);
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const positions = new Float32Array(mesh.positions.length);
  let front = 0;
  let back = 0;
  for (let offset = 0; offset < positions.length; offset += 3) {
    const sourceX = mesh.positions[offset] * scale;
    const sourceZ = mesh.positions[offset + 2] * scale;
    const x = sourceX * cos + sourceZ * sin;
    const z = -sourceX * sin + sourceZ * cos;
    const level = mesh.positions[offset + 1] / height;
    const surface = top + z * rise;
    positions[offset] = x;
    positions[offset + 2] = z;
    if (level < SHOULDER) {
      positions[offset + 1] = (surface * level) / SHOULDER;
      continue;
    }
    positions[offset + 1] =
      surface + (level - (1 + SHOULDER) / 2) * height * scale * ROUGHNESS_SHARE * roughness;
    if (Math.abs(x) < STRIP_HALF_WIDTH * radius) {
      front = Math.max(front, z);
      back = Math.max(back, -z);
    }
  }
  return { positions, front, back };
}
