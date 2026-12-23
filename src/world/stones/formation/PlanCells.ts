import { StoneRandom } from '../StoneRandom';

/** An outward side of a prism seen from above: points with x*nx + z*nz < reach are inside. */
export interface PlanSide {
  readonly nx: number;
  readonly nz: number;
  readonly reach: number;
}

export interface PlanCell {
  readonly x: number;
  readonly z: number;
  /** Sides relative to the centre. */
  readonly sides: readonly PlanSide[];
  /** Farthest corner from the centre. */
  readonly radius: number;
  readonly random: StoneRandom;
}

export interface PlanGrid {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly sizeX: number;
  readonly sizeZ: number;
  /** 0 keeps a regular lattice, 1 moves sites by up to half a cell. */
  readonly jitter: number;
  /** Half of the joint left open between two cells. */
  readonly gap: number;
}

type Point = readonly [number, number];

const NEIGHBOUR_REACH = 2;

function clip(polygon: readonly Point[], { nx, nz, reach }: PlanSide): Point[] {
  return polygon.flatMap((from, index) => {
    const to = polygon[(index + 1) % polygon.length];
    const fromOut = from[0] * nx + from[1] * nz - reach;
    const toOut = to[0] * nx + to[1] * nz - reach;
    const kept: Point[] = fromOut <= 0 ? [from] : [];
    if (fromOut < 0 !== toOut < 0) {
      const share = fromOut / (fromOut - toOut);
      kept.push([from[0] + (to[0] - from[0]) * share, from[1] + (to[1] - from[1]) * share]);
    }
    return kept;
  });
}

function touches(polygon: readonly Point[], { nx, nz, reach }: PlanSide): boolean {
  return polygon.some(([x, z]) => Math.abs(x * nx + z * nz - reach) < 1e-6);
}

/** Split a rectangle into irregular convex cells, like joints split a rock bed. */
export function planCells(grid: PlanGrid, random: StoneRandom): PlanCell[] {
  const { minX, maxX, minZ, maxZ, sizeX, sizeZ, jitter, gap } = grid;
  const columns = Math.max(1, Math.round((maxX - minX) / sizeX));
  const rows = Math.max(1, Math.round((maxZ - minZ) / sizeZ));
  const stepX = (maxX - minX) / columns;
  const stepZ = (maxZ - minZ) / rows;
  const site = (column: number, row: number) => {
    const stream = random.fork(`site:${column}:${row}`);
    const stagger = (row & 1) * 0.5 - 0.25;
    return {
      x: minX + (column + 0.5 + stagger + stream.signed(jitter * 0.5)) * stepX,
      z: minZ + (row + 0.5 + stream.signed(jitter * 0.5)) * stepZ,
      stream
    };
  };

  const cells: PlanCell[] = [];
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const { x, z, stream } = site(column, row);
      const bound = Math.max(stepX, stepZ) * 2;
      let polygon: Point[] = [
        [-bound, -bound],
        [bound, -bound],
        [bound, bound],
        [-bound, bound]
      ];
      const sides: PlanSide[] = [];
      for (let dz = -NEIGHBOUR_REACH; dz <= NEIGHBOUR_REACH; dz += 1) {
        for (let dx = -NEIGHBOUR_REACH; dx <= NEIGHBOUR_REACH; dx += 1) {
          if (dx === 0 && dz === 0) {
            continue;
          }
          const other = site(column + dx, row + dz);
          const offsetX = other.x - x;
          const offsetZ = other.z - z;
          const distance = Math.hypot(offsetX, offsetZ);
          if (distance < 1e-6) {
            continue;
          }
          const side = {
            nx: offsetX / distance,
            nz: offsetZ / distance,
            reach: distance / 2 - gap
          };
          polygon = clip(polygon, side);
          sides.push(side);
        }
      }
      if (polygon.length < 3) {
        continue;
      }
      cells.push({
        x,
        z,
        sides: sides.filter((side) => touches(polygon, side)),
        radius: Math.max(...polygon.map(([px, pz]) => Math.hypot(px, pz))),
        random: stream
      });
    }
  }
  return cells;
}
