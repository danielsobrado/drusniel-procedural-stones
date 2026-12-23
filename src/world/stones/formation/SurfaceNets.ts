import { shaftBox, type BodyField, type Neighbourhood } from './FormationField';

const BLOCK = 4;
/** Blocks are skipped in steps of this many cells, judged by the lattice point between them. */
const STEP = 2;
/** Most that a carved field changes per metre. */
const STEEPEST = 1.25;
/** Cells farther than this many cells from the surface cannot be crossed by it. */
const CROSSED_WITHIN = Math.sqrt(3) * 1.9;
const EDGES = [
  [0, 1], [2, 3], [4, 5], [6, 7],
  [0, 2], [1, 3], [4, 6], [5, 7],
  [0, 4], [1, 5], [2, 6], [3, 7]
] as const;

export interface NetMesh {
  readonly positions: number[];
  readonly normals: number[];
  readonly indices: number[];
}

/**
 * Mesh a body's field with surface nets: one vertex per crossed cell. Only
 * blocks near the surface are sampled, against the shafts that can reach them.
 */
export function meshField(field: BodyField, cell: number, floor: number): NetMesh {
  const { bounds, slack, body } = field;
  const pad = cell * 2;
  const origin = [bounds.min[0] - pad, Math.max(bounds.min[1] - pad, floor), bounds.min[2] - pad];
  const blocks = origin.map((start, axis) =>
    Math.max(1, Math.ceil((bounds.max[axis] + pad - start) / (cell * BLOCK)))
  );
  const [countX, countY, countZ] = blocks.map((count) => count * BLOCK + 1);
  const strideY = countX;
  const strideZ = countX * countY;
  const values = new Float32Array(strideZ * countZ).fill(NaN);
  const vertexOf = new Int32Array(strideZ * countZ).fill(-1);
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const active: { x: number; y: number; z: number; near: Neighbourhood }[] = [];

  const half = (cell * BLOCK) / 2;
  const reach = (half * Math.sqrt(3) + cell) * STEEPEST;
  const boxes = body.shafts.map((shaft) => shaftBox(shaft, reach + slack + body.merge));
  for (let bz = 0; bz < blocks[2]; bz += 1) {
    for (let by = 0; by < blocks[1]; by += 1) {
      for (let bx = 0; bx < blocks[0]; bx += 1) {
        const x = origin[0] + (bx * BLOCK * cell + half);
        const y = origin[1] + (by * BLOCK * cell + half);
        const z = origin[2] + (bz * BLOCK * cell + half);
        const shafts = body.shafts.filter((_, index) => {
          const [low, high] = boxes[index];
          return (
            x > low[0] && x < high[0] && y > low[1] && y < high[1] && z > low[2] && z < high[2]
          );
        });
        if (shafts.length === 0) {
          continue;
        }
        const joints = body.joints.filter(
          (joint) => Math.hypot(x - joint.x, y - joint.y, z - joint.z) < joint.reach + reach
        );
        const near = { shafts, joints };
        if (
          Math.abs(field.shape(x, y, z, near)) < reach + slack &&
          Math.abs(field.surface(x, y, z, near)) < reach
        ) {
          active.push({ x: bx * BLOCK, y: by * BLOCK, z: bz * BLOCK, near });
        }
      }
    }
  }

  const corners = new Float64Array(8);
  for (const { x: startX, y: startY, z: startZ, near } of active) {
    const sample = (x: number, y: number, z: number): number => {
      const at = x + y * strideY + z * strideZ;
      let value = values[at];
      if (Number.isNaN(value)) {
        value = field.surface(
          origin[0] + x * cell,
          origin[1] + y * cell,
          origin[2] + z * cell,
          near
        );
        values[at] = value;
      }
      return value;
    };
    for (let step = 0; step < (BLOCK / STEP) ** 3; step += 1) {
      const fromX = startX + (step & 1) * STEP;
      const fromY = startY + ((step >> 1) & 1) * STEP;
      const fromZ = startZ + (step >> 2) * STEP;
      if (Math.abs(sample(fromX + 1, fromY + 1, fromZ + 1)) > cell * CROSSED_WITHIN) {
        continue;
      }
      for (let index = 0; index < STEP ** 3; index += 1) {
        const x = fromX + (index & 1);
        const y = fromY + ((index >> 1) & 1);
        const z = fromZ + (index >> 2);
        let inside = 0;
        for (let corner = 0; corner < 8; corner += 1) {
          const value = sample(x + (corner & 1), y + ((corner >> 1) & 1), z + (corner >> 2));
          corners[corner] = value;
          inside += value < 0 ? 1 : 0;
        }
        if (inside === 0 || inside === 8) {
          continue;
        }
        let sumX = 0;
        let sumY = 0;
        let sumZ = 0;
        let crossings = 0;
        for (const [from, to] of EDGES) {
          const a = corners[from];
          const b = corners[to];
          if (a < 0 === b < 0) {
            continue;
          }
          const share = a / (a - b);
          sumX += (from & 1) + ((to & 1) - (from & 1)) * share;
          sumY += ((from >> 1) & 1) + (((to >> 1) & 1) - ((from >> 1) & 1)) * share;
          sumZ += (from >> 2) + ((to >> 2) - (from >> 2)) * share;
          crossings += 1;
        }
        vertexOf[x + y * strideY + z * strideZ] = positions.length / 3;
        pushSettled(
          field,
          near,
          origin[0] + (x + sumX / crossings) * cell,
          origin[1] + (y + sumY / crossings) * cell,
          origin[2] + (z + sumZ / crossings) * cell,
          cell,
          positions,
          normals
        );
      }
    }
  }

  const quad = (a: number, b: number, c: number, d: number, flip: boolean): void => {
    if (a < 0 || b < 0 || c < 0 || d < 0) {
      return;
    }
    if (!flip) {
      indices.push(a, c, b, a, d, c);
    } else {
      indices.push(a, b, c, a, c, d);
    }
  };
  for (const { x: startX, y: startY, z: startZ } of active) {
    for (let z = startZ; z < startZ + BLOCK; z += 1) {
      for (let y = startY; y < startY + BLOCK; y += 1) {
        for (let x = startX; x < startX + BLOCK; x += 1) {
          const at = x + y * strideY + z * strideZ;
          const here = vertexOf[at];
          if (here < 0) {
            continue;
          }
          const solid = values[at] < 0;
          if (y > 0 && z > 0 && solid !== values[at + 1] < 0) {
            quad(here, vertexOf[at - strideY], vertexOf[at - strideY - strideZ], vertexOf[at - strideZ], solid);
          }
          if (x > 0 && z > 0 && solid !== values[at + strideY] < 0) {
            quad(here, vertexOf[at - strideZ], vertexOf[at - strideZ - 1], vertexOf[at - 1], solid);
          }
          if (x > 0 && y > 0 && solid !== values[at + strideZ] < 0) {
            quad(here, vertexOf[at - 1], vertexOf[at - 1 - strideY], vertexOf[at - strideY], solid);
          }
        }
      }
    }
  }
  return { positions, normals, indices };
}

/** Move a cell vertex onto the surface and store it with the field's own normal. */
function pushSettled(
  field: BodyField,
  near: Neighbourhood,
  x: number,
  y: number,
  z: number,
  cell: number,
  positions: number[],
  normals: number[]
): void {
  const step = cell * 0.4;
  // Four tetrahedron corners give the gradient and, averaged, the distance.
  const a = field.surface(x + step, y - step, z - step, near);
  const b = field.surface(x - step, y - step, z + step, near);
  const c = field.surface(x - step, y + step, z - step, near);
  const d = field.surface(x + step, y + step, z + step, near);
  const nx = a - b - c + d;
  const ny = -a - b + c + d;
  const nz = -a + b - c + d;
  const length = Math.hypot(nx, ny, nz) || 1;
  const slope = length / (4 * step);
  const move = Math.max(-0.5, Math.min(0.5, (a + b + c + d) / 4 / Math.max(slope, 0.5) / cell)) * cell;
  positions.push(
    x - (nx / length) * move,
    y - (ny / length) * move,
    z - (nz / length) * move
  );
  normals.push(nx / length, ny / length, nz / length);
}
