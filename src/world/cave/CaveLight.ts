import type { CaveShape } from './CaveShape';

/**
 * How light reaches every part of a cave, on a coarse grid: four bytes per point
 * hold the distance to the ice, the ice between the point and the sky, and how
 * open it lies to the mouth and to a hole in the roof.
 */
export interface CaveLight {
  readonly min: readonly [number, number, number];
  readonly size: readonly [number, number, number];
  readonly count: readonly [number, number, number];
  readonly data: Uint8Array;
}

/** Distances from -SPAN to SPAN fill the first byte. */
export const LIGHT_SPAN = 2;
/** Metres of ice that fill the second byte. */
export const LIGHT_DEPTH = 9;
const STEP = 0.45;
const REACH = 26;
const DIRECTIONS = 56;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));
/** Directions in which light comes through the roof: x, y, z and weight. */
const ROOF = [
  [0, 1, 0, 1], [0.6, 0.8, 0, 0.7], [-0.6, 0.8, 0, 0.7], [0, 0.8, 0.6, 0.6], [0, 0.8, -0.6, 0.6], [0.92, 0.38, 0, 0.35], [-0.92, 0.38, 0, 0.35]
] as const;
/** Share of light that ice lets through per metre, for the mean over directions. */
const FADE = 0.42;

export function bakeCaveLight(cave: CaveShape, pitch: number): CaveLight {
  const { width, height, bend, roof } = cave.controls;
  const across = width / 2 + bend * 1.4 + 2.2;
  const min = [-across, -0.8, -cave.half - 2.4] as const;
  const max = [across, height + 1.8, cave.half + 1.5] as const;
  const count = min.map((low, axis) => Math.max(2, Math.ceil((max[axis] - low) / pitch) + 1)) as unknown as [number, number, number];
  const size = count.map((many) => (many - 1) * pitch) as unknown as [number, number, number];
  const [nx, ny, nz] = count;
  const total = nx * ny * nz;
  const ice = new Float32Array(total);
  const at = (x: number, y: number, z: number): number => x + (y + z * ny) * nx;
  for (let z = 0; z < nz; z += 1) {
    for (let y = 0; y < ny; y += 1) {
      for (let x = 0; x < nx; x += 1) {
        ice[at(x, y, z)] = cave.plain(min[0] + x * pitch, min[1] + y * pitch, min[2] + z * pitch);
      }
    }
  }
  const read = (px: number, py: number, pz: number): number => {
    const x = Math.round((px - min[0]) / pitch);
    const y = Math.round((py - min[1]) / pitch);
    const z = Math.round((pz - min[2]) / pitch);
    return x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || z >= nz ? NaN : ice[at(x, y, z)];
  };
  const rays = Array.from({ length: DIRECTIONS }, (_, index) => {
    const y = 1 - ((index + 0.5) / DIRECTIONS) * 2;
    const ring = Math.sqrt(1 - y * y);
    return [Math.cos(index * GOLDEN) * ring, y, Math.sin(index * GOLDEN) * ring] as const;
  });
  const [mouth, sky, depth] = [new Float32Array(total), new Float32Array(total), new Float32Array(total)];
  for (let z = 0; z < nz; z += 1) {
    for (let y = 0; y < ny; y += 1) {
      for (let x = 0; x < nx; x += 1) {
        const here = at(x, y, z);
        const [px, py, pz] = [min[0] + x * pitch, min[1] + y * pitch, min[2] + z * pitch];
        // Ice on the way to the sky.
        let through = 0;
        let whole = 0;
        for (const [dx, dy, dz, weight] of ROOF) {
          let thick = 0;
          for (let far = STEP / 2; far < height + roof * 3; far += STEP) {
            const [qx, qy, qz] = [px + dx * far, py + dy * far, pz + dz * far];
            const near = read(qx, qy, qz);
            const solid = Number.isNaN(near) ? cave.outer(qx, qy, qz) : near;
            if (solid < 0) {
              thick += STEP * Math.min(1, -solid / STEP + 0.3);
            } else if (Number.isNaN(near) && qy > height) {
              break;
            }
          }
          through += Math.exp(-thick * FADE) * weight;
          whole += weight;
        }
        depth[here] = -Math.log(Math.max(through / whole, 1e-4)) / FADE;
        if (ice[here] < -0.75) {
          mouth[here] = -1;
          continue;
        }
        let [seen, above] = [0, 0];
        for (const [dx, dy, dz] of rays) {
          for (let far = 0.9; far < REACH; far += STEP) {
            const [qx, qy, qz] = [px + dx * far, py + dy * far, pz + dz * far];
            if (qy < -0.2) {
              break;
            }
            const near = read(qx, qy, qz);
            if (Number.isNaN(near)) {
              if (qy > height + 0.8) {
                above += 1;
              } else if (qz < -cave.half) {
                seen += 1;
              }
              break;
            }
            if (near < -0.1) {
              break;
            }
            if (qz < -cave.half - 0.6) {
              seen += 1;
              break;
            }
          }
        }
        mouth[here] = seen / DIRECTIONS;
        sky[here] = above / DIRECTIONS;
      }
    }
  }
  // Light seeps a little way round corners and into the ice behind the walls.
  const spread = (field: Float32Array): Float32Array => {
    let from = field;
    for (let round = 0; round < 5; round += 1) {
      const to = new Float32Array(total);
      for (let z = 0; z < nz; z += 1) {
        for (let y = 0; y < ny; y += 1) {
          for (let x = 0; x < nx; x += 1) {
            const here = at(x, y, z);
            let [sum, weight] = [0, 0];
            const add = (index: number, share: number): void => {
              if (from[index] >= 0) {
                sum += from[index] * share;
                weight += share;
              }
            };
            add(here, 2);
            if (x > 0) add(here - 1, 1);
            if (x < nx - 1) add(here + 1, 1);
            if (y > 0) add(here - nx, 1);
            if (y < ny - 1) add(here + nx, 1);
            if (z > 0) add(here - nx * ny, 1);
            if (z < nz - 1) add(here + nx * ny, 1);
            to[here] = weight === 0 ? -1 : sum / weight;
          }
        }
      }
      from = to;
    }
    return from;
  };
  const [lit, open] = [spread(mouth), spread(sky)];
  const data = new Uint8Array(total * 4);
  const byte = (value: number): number => Math.round(Math.min(1, Math.max(0, value)) * 255);
  for (let index = 0; index < total; index += 1) {
    data[index * 4] = byte(ice[index] / LIGHT_SPAN / 2 + 0.5);
    data[index * 4 + 1] = byte(depth[index] / LIGHT_DEPTH);
    data[index * 4 + 2] = byte(Math.sqrt(Math.max(0, lit[index])));
    data[index * 4 + 3] = byte(Math.sqrt(Math.max(0, open[index])));
  }
  return { min, size, count, data };
}
