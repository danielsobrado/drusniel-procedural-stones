import { MANTLES, type FormationControls, type MantleKind } from '../../../config/formationConfig';
import { fieldNoise } from '../formation/FieldNoise';
import type { CreasedMesh } from '../formation/CreaseNormals';
import { computeSmoothNormals } from '../MeshSignals';
import { smoothstep } from '../StoneVertexShading';

const BARE = -1e3;
/** Slope at which a layer begins to thin out, and at which none is left. */
const HOLDS = { snow: [0.75, 1.7], moss: [1.1, 2.4] } as const;
/** Drop between neighbouring cells, in cells, over which the layer hangs instead of running down. */
const EDGE_DROP = 2.6;
const LARGEST_GRID = 60000;
const PATCHY = 0.3;
/** Smoothing passes for the rock below the layer and for its depth. */
const PASSES = { ground: 2, depth: 3 } as const;
/** Depth at which the border of the layer passes into the rock. */
const SUNK = 0.05;
const LIP = 0.07;
const FOLDS = 1024;
const FOLD_STEP = 0.2;
const NEIGHBOURS = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

export interface DrapedRock {
  readonly positions: Float32Array;
  readonly indices: ArrayLike<number>;
}

/**
 * Snow or moss lying on rock that has no distance field: a sheet over the highest
 * surface seen from above, thick where it lies level and hanging over edges.
 */
export function drape(
  kind: MantleKind, rocks: readonly DrapedRock[], covered: (x: number, y: number, z: number) => boolean, controls: FormationControls, seed: number, coarse: number
): CreasedMesh | undefined {
  const depth = kind === 'moss' ? controls.cushion : controls.snowpack;
  const low = [Infinity, Infinity];
  const high = [-Infinity, -Infinity];
  for (const { positions } of rocks) {
    for (let at = 0; at < positions.length; at += 3) {
      low[0] = Math.min(low[0], positions[at]);
      high[0] = Math.max(high[0], positions[at]);
      low[1] = Math.min(low[1], positions[at + 2]);
      high[1] = Math.max(high[1], positions[at + 2]);
    }
  }
  if (depth <= 0 || low[0] > high[0]) {
    return undefined;
  }
  const area = (high[0] - low[0] + 1) * (high[1] - low[1] + 1);
  const cell = Math.max(MANTLES[kind].cell * coarse, Math.sqrt(area / LARGEST_GRID));
  const columns = Math.ceil((high[0] - low[0]) / cell) + 5;
  const rows = Math.ceil((high[1] - low[1]) / cell) + 5;
  const [startX, startZ] = [low[0] - cell * 2, low[1] - cell * 2];
  const tops = new Float32Array(columns * rows).fill(BARE);
  rocks.forEach((rock) => raiseTops(rock, tops, columns, startX, startZ, cell));

  const around = (at: number, visit: (other: number) => void): void => {
    const [column, row] = [at % columns, Math.floor(at / columns)];
    for (const [dx, dz] of NEIGHBOURS) {
      if (column + dx >= 0 && row + dz >= 0 && column + dx < columns && row + dz < rows) {
        visit(at + dx + dz * columns);
      }
    }
  };
  const drop = EDGE_DROP * cell;
  /** Mean with the neighbours that lie at about the same height. */
  const smooth = (values: Float32Array, passes: number): Float32Array => {
    let from = values;
    for (let pass = 0; pass < passes; pass += 1) {
      const last = from;
      from = last.map((value, at) => {
        if (tops[at] === BARE) {
          return value;
        }
        let [sum, count] = [value * 2, 2];
        around(at, (other) => {
          if (Math.abs(tops[other] - tops[at]) < drop) {
            sum += last[other];
            count += 1;
          }
        });
        return sum / count;
      });
    }
    return from;
  };

  const base = smooth(tops, PASSES.ground);
  const [begin, end] = HOLDS[kind].map((slope) => slope * (1 - (kind === 'snow' ? controls.snowSlip : 0)));
  const settled = kind === 'snow' ? controls.snowPillow : 1;
  const patch = MANTLES[kind].patch;
  const raw = base.map((height, at) => {
    if (height === BARE) {
      return 0;
    }
    const [x, z] = [startX + (at % columns) * cell, startZ + Math.floor(at / columns) * cell];
    if (height < SUNK || covered(x, height + depth, z)) {
      return 0;
    }
    let slope = 0;
    around(at, (other) => {
      const step = Math.abs(base[other] - height);
      // Edges hold their layer; only rock that runs down steeply sheds it.
      slope = Math.max(slope, step < drop ? step / cell : 0);
    });
    const worn = (fieldNoise(x / patch, 0.5, z / patch, seed) - 0.5) * 2 * PATCHY * (2 - settled);
    return depth * (1 - smoothstep(slope + worn, begin, end));
  });
  const layer = smooth(raw, PASSES.depth);

  const positions: number[] = [];
  const whole = new Map<number, number>();
  const put = (at: number, hanging: boolean, from: number): number => {
    // Each fold hangs from its own edge, so that no two share a corner.
    const key = hanging ? -1 - (at * FOLDS + Math.round(from / FOLD_STEP)) : at;
    let vertex = whole.get(key);
    if (vertex === undefined) {
      vertex = positions.length / 3;
      const lies = layer[at] * (1 + SUNK / depth) - SUNK;
      positions.push(
        startX + (at % columns) * cell,
        hanging ? from - LIP - depth * 0.5 : base[at] + lies,
        startZ + Math.floor(at / columns) * cell
      );
      whole.set(key, vertex);
    }
    return vertex;
  };
  const indices: number[] = [];
  for (let row = 0; row < rows - 1; row += 1) {
    for (let column = 0; column < columns - 1; column += 1) {
      const at = row * columns + column;
      const corners = [at, at + columns, at + columns + 1, at + 1];
      const top = Math.max(...corners.map((corner) => (layer[corner] > SUNK * 0.5 ? base[corner] : BARE)));
      if (top === BARE) {
        continue;
      }
      const ring = corners.map((corner) => put(corner, base[corner] < top - drop, top));
      indices.push(ring[0], ring[1], ring[2], ring[0], ring[2], ring[3]);
    }
  }
  if (indices.length === 0) {
    return undefined;
  }
  const net = { positions: Float32Array.from(positions), indices: Uint16Array.from(indices) };
  const count = positions.length / 3;
  return { ...net, normals: computeSmoothNormals(net), ridge: new Float32Array(count), crease: new Float32Array(count) };
}

/** Raise a grid of heights to the triangles of a rock, seen from above. */
function raiseTops({ positions, indices }: DrapedRock, tops: Float32Array, columns: number, startX: number, startZ: number, cell: number): void {
  for (let face = 0; face < indices.length; face += 3) {
    const [a, b, c] = [indices[face] * 3, indices[face + 1] * 3, indices[face + 2] * 3];
    const [ax, az] = [(positions[a] - startX) / cell, (positions[a + 2] - startZ) / cell];
    const [bx, bz] = [(positions[b] - startX) / cell, (positions[b + 2] - startZ) / cell];
    const [cx, cz] = [(positions[c] - startX) / cell, (positions[c + 2] - startZ) / cell];
    const double = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
    if (double <= 1e-9) {
      continue;
    }
    for (let z = Math.ceil(Math.min(az, bz, cz)); z <= Math.max(az, bz, cz); z += 1) {
      for (let x = Math.ceil(Math.min(ax, bx, cx)); x <= Math.max(ax, bx, cx); x += 1) {
        const v = ((z - az) * (cx - ax) - (x - ax) * (cz - az)) / double;
        const w = ((bz - az) * (x - ax) - (bx - ax) * (z - az)) / double;
        if (v >= -1e-6 && w >= -1e-6 && v + w <= 1 + 1e-6) {
          const at = z * columns + x;
          tops[at] = Math.max(tops[at], positions[a + 1] * (1 - v - w) + positions[b + 1] * v + positions[c + 1] * w);
        }
      }
    }
  }
}
