import { cloudBounds, type Bounds, type SplatCloud } from './SplatCloud';

export interface SplatSolid {
  readonly position: Float32Array;
  readonly index: Uint32Array;
  readonly bounds: Bounds;
  /** Edge of a voxel in metres. */
  readonly cell: number;
}

export interface SolidOptions {
  /** Voxels along the longest side. */
  readonly cells: number;
  /** Light that a voxel must hold back to count as solid, from 0 to 1. */
  readonly solidity: number;
}

const MOST_CELLS = 24_000_000;
/** Share of strays at every side that the box leaves out. */
const STRAYS = 0.002;
/** Splats wider than this many voxels are haze or sky and hold nobody up. */
const WIDEST = 8;

/**
 * An approximate mesh to walk on and collide with, from where splats are dense: every
 * splat darkens the voxels it reaches, and a smooth skin is drawn round the dark ones.
 */
export function solidFromSplats(cloud: SplatCloud, { cells, solidity }: SolidOptions): SplatSolid {
  const box = cloudBounds(cloud, STRAYS);
  const span = [0, 1, 2].map((axis) => box.max[axis] - box.min[axis]);
  let cell = Math.max(...span, 1e-6) / cells;
  const sizes = (): number[] => span.map((side) => Math.ceil(side / cell) + 4);
  while (sizes().reduce((product, size) => product * size, 1) > MOST_CELLS) {
    cell *= 1.1;
  }
  const [width, height, depth] = sizes();
  const origin = box.min.map((value) => value - 2 * cell);
  const held = new Float32Array(width * height * depth);
  const { position, scale, opacity } = cloud;
  for (let index = 0; index < cloud.count; index += 1) {
    const [sx, sy] = [scale[index * 3], scale[index * 3 + 1], scale[index * 3 + 2]].sort((a, b) => b - a);
    if (sx > cell * WIDEST) {
      continue;
    }
    const at = [0, 1, 2].map((axis) => (position[index * 3 + axis] - origin[axis]) / cell - 0.5);
    // Share of a voxel's side that the splat covers, however it lies.
    const cover = Math.min(1, (2 * Math.PI * sx * sy) / (cell * cell)) * opacity[index];
    const reach = Math.max(0, Math.round((sx * 1.2) / cell));
    const [x, y, z] = at.map(Math.round);
    for (let dz = -reach; dz <= reach; dz += 1) {
      for (let dy = -reach; dy <= reach; dy += 1) {
        for (let dx = -reach; dx <= reach; dx += 1) {
          const [cx, cy, cz] = [x + dx, y + dy, z + dz];
          if (cx > 0 && cy > 0 && cz > 0 && cx < width - 1 && cy < height - 1 && cz < depth - 1) {
            held[(cz * height + cy) * width + cx] += cover / (1 + dx * dx + dy * dy + dz * dz);
          }
        }
      }
    }
  }
  const least = -Math.log(1 - Math.min(0.99, Math.max(0.01, solidity)));
  const value = (x: number, y: number, z: number): number => held[(z * height + y) * width + x] - least;
  const vertices: number[] = [];
  const places = new Int32Array(held.length).fill(-1);
  for (let z = 0; z < depth - 1; z += 1) {
    for (let y = 0; y < height - 1; y += 1) {
      for (let x = 0; x < width - 1; x += 1) {
        let [sum, px, py, pz] = [0, 0, 0, 0];
        const edge = (ax: number, ay: number, az: number, bx: number, by: number, bz: number): void => {
          const a = value(x + ax, y + ay, z + az);
          const b = value(x + bx, y + by, z + bz);
          if (a > 0 !== b > 0) {
            const share = Math.min(0.9, Math.max(0.1, a / (a - b)));
            sum += 1;
            px += ax + (bx - ax) * share;
            py += ay + (by - ay) * share;
            pz += az + (bz - az) * share;
          }
        };
        for (let one = 0; one <= 1; one += 1) {
          for (let two = 0; two <= 1; two += 1) {
            edge(0, one, two, 1, one, two);
            edge(one, 0, two, one, 1, two);
            edge(one, two, 0, one, two, 1);
          }
        }
        if (sum > 0) {
          places[(z * height + y) * width + x] = vertices.length / 3;
          vertices.push(origin[0] + (x + px / sum + 0.5) * cell, origin[1] + (y + py / sum + 0.5) * cell, origin[2] + (z + pz / sum + 0.5) * cell);
        }
      }
    }
  }
  const faces: number[] = [];
  const at = (x: number, y: number, z: number): number => places[(z * height + y) * width + x];
  const quad = (a: number, b: number, c: number, d: number, turned: boolean): void => {
    faces.push(...(turned ? [a, c, b, a, d, c] : [a, b, c, a, c, d]));
  };
  // The outermost voxels are always empty, so a face never lacks its neighbours.
  for (let z = 0; z < depth - 1; z += 1) {
    for (let y = 0; y < height - 1; y += 1) {
      for (let x = 0; x < width - 1; x += 1) {
        const solid = value(x, y, z) > 0;
        if (solid !== value(x + 1, y, z) > 0) {
          quad(at(x, y - 1, z - 1), at(x, y, z - 1), at(x, y, z), at(x, y - 1, z), !solid);
        }
        if (solid !== value(x, y + 1, z) > 0) {
          quad(at(x - 1, y, z - 1), at(x - 1, y, z), at(x, y, z), at(x, y, z - 1), !solid);
        }
        if (solid !== value(x, y, z + 1) > 0) {
          quad(at(x - 1, y - 1, z), at(x, y - 1, z), at(x, y, z), at(x - 1, y, z), !solid);
        }
      }
    }
  }
  return { position: Float32Array.from(vertices), index: Uint32Array.from(faces), bounds: box, cell };
}
