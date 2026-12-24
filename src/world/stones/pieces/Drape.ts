import { MANTLES, type FormationControls, type MantleKind } from '../../../config/formationConfig';
import { PIECE_CONFIG } from '../../../config/pieceConfig';
import { fieldNoise } from '../formation/FieldNoise';
import type { CreasedMesh } from '../formation/CreaseNormals';
import { computeSmoothNormals } from '../MeshSignals';
import { smoothstep } from '../StoneVertexShading';

const BARE = -1e3;
/** Slope at which a layer begins to thin out, and at which none is left. */
const HOLDS = { snow: [0.75, 1.7], moss: [1.1, 2.4] } as const;
/** Drop between neighbouring cells, in cells, that part one level of the rock from the next. */
const EDGE_DROP = 2.6;
const LARGEST_GRID = 60000;
const PATCHY = 0.3;
/** Smoothing passes for the rock below the layer and for its depth. */
const PASSES = { ground: 6, depth: 4, slope: 4, under: 2 } as const;
/** Slopes over which the smoothed layer ends in a clean edge. */
const EDGES: Readonly<Record<MantleKind, readonly [number, number]>> = { snow: [0.8, 1.5], moss: [0.65, 1.2] };
/** Depth at which the border of the layer passes into the rock. */
const SUNK = 0.05;
/** Depth of the smoothed layer at which it ends. */
const HEM = 0.02;
/** Share of the full depth from which the layer hides the shape of the rock. */
const WHOLE = 0.5;
const NEIGHBOURS = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

export interface DrapedRock {
  readonly positions: Float32Array;
  readonly indices: ArrayLike<number>;
}

/**
 * Snow or moss lying on rock that has no distance field: a sheet over the highest
 * surface seen from above, only where a level place is broad enough to hold it. Small
 * ledges are left to the snow of the material.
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
  // Seen from the side, an edge on steep rock would show every step of the grid.
  const slopes = smooth(base.map((height, at) => {
    const rise = (one: number, other: number): number => {
      const [from, to] = [at + one, at + other].map((near) => (Math.abs((base[near] ?? BARE) - height) < drop ? base[near] : height));
      return (to - from) / (2 * cell);
    };
    return height === BARE ? 0 : Math.hypot(rise(-1, 1), rise(-columns, columns));
  }), PASSES.slope);
  const layer = smooth(broadOnly(raw, base, columns, cell, drop), PASSES.depth)
    .map((height, at) => height * (1 - smoothstep(slopes[at], ...EDGES[kind])));
  const under = smooth(tops.map((height, at) => Math.min(height, base[at])), PASSES.under);

  const positions: number[] = [];
  const known = new Map<number, number>();
  const keep = (key: number, x: number, y: number, z: number): number => {
    const vertex = known.get(key) ?? positions.length / 3;
    if (!known.has(key)) {
      positions.push(x, y, z);
      known.set(key, vertex);
    }
    return vertex;
  };
  const xOf = (at: number): number => startX + (at % columns) * cell;
  const zOf = (at: number): number => startZ + Math.floor(at / columns) * cell;
  const put = (at: number): number => {
    const share = smoothstep(layer[at], HEM, depth * WHOLE);
    return keep(at, xOf(at), (under[at] - SUNK) * (1 - share) + (base[at] + layer[at]) * share, zOf(at));
  };
  /** Where the layer runs out between two points of the grid. The edge follows it, not the grid. */
  const hem = (inner: number, outer: number): number => {
    const share = Math.min(0.98, Math.max(0.02, (layer[inner] - HEM) / (layer[inner] - layer[outer])));
    const mix = (from: number, to: number): number => from + (to - from) * share;
    const key = columns * rows * (1 + Math.min(inner, outer)) + Math.max(inner, outer);
    return keep(key, mix(xOf(inner), xOf(outer)), mix(under[inner], under[outer]) - SUNK, mix(zOf(inner), zOf(outer)));
  };
  const indices: number[] = [];
  for (let row = 0; row < rows - 1; row += 1) {
    for (let column = 0; column < columns - 1; column += 1) {
      const at = row * columns + column;
      const corners = [at, at + columns, at + columns + 1, at + 1];
      const heights = corners.map((corner) => base[corner]);
      if (Math.max(...heights) - Math.min(...heights) > drop) {
        continue;
      }
      const ring = corners.flatMap((corner, index) => {
        const next = corners[(index + 1) % corners.length];
        const [own, other] = [layer[corner] > HEM, layer[next] > HEM];
        return [...(own ? [put(corner)] : []), ...(own === other ? [] : [own ? hem(corner, next) : hem(next, corner)])];
      });
      for (let side = 2; side < ring.length; side += 1) {
        indices.push(ring[0], ring[side - 1], ring[side]);
      }
    }
  }
  if (indices.length === 0) {
    return undefined;
  }
  const net = { positions: Float32Array.from(positions), indices: Uint16Array.from(indices) };
  const count = positions.length / 3;
  return { ...net, normals: computeSmoothNormals(net), ridge: new Float32Array(count), crease: new Float32Array(count) };
}

/** Keep a layer on places that are broad on every side and large in all, and thin it out towards drops. */
function broadOnly(raw: Float32Array, base: Float32Array, columns: number, cell: number, drop: number): Float32Array {
  const { reach, area } = PIECE_CONFIG.laying.drape;
  const rows = raw.length / columns;
  const steps = Math.max(1, Math.round(reach / cell));
  const spread = (from: Uint8Array, wanted: number): Uint8Array => {
    let last = from;
    for (let step = 0; step < steps; step += 1) {
      const next = last.slice();
      for (let row = 1; row < rows - 1; row += 1) {
        for (let column = 1; column < columns - 1; column += 1) {
          const at = row * columns + column;
          // Drops count as bare, and nothing spreads across them.
          const meets = NEIGHBOURS.some(([dx, dz]) => {
            const other = at + dx + dz * columns;
            const parted = Math.abs(base[other] - base[at]) >= drop;
            return parted ? wanted === 0 : last[other] === wanted;
          });
          if (meets) {
            next[at] = wanted;
          }
        }
      }
      last = next;
    }
    return last;
  };
  const cores = spread(Uint8Array.from(raw, (depth) => (depth > SUNK ? 1 : 0)), 0);
  const met = new Uint8Array(cores.length);
  for (let start = 0; start < cores.length; start += 1) {
    if (cores[start] === 0 || met[start] === 1) {
      continue;
    }
    const patch = [start];
    met[start] = 1;
    for (let index = 0; index < patch.length; index += 1) {
      for (const [dx, dz] of NEIGHBOURS) {
        const other = patch[index] + dx + dz * columns;
        if (cores[other] === 1 && met[other] === 0) {
          met[other] = 1;
          patch.push(other);
        }
      }
    }
    if (patch.length * cell * cell < area) {
      for (const at of patch) {
        cores[at] = 0;
      }
    }
  }
  const kept = spread(cores, 1);
  return raw.map((depth, at) => {
    const besideDrop = NEIGHBOURS.some(([dx, dz]) => Math.abs((base[at + dx + dz * columns] ?? base[at]) - base[at]) >= drop);
    return kept[at] === 1 && !besideDrop ? depth : 0;
  });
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
