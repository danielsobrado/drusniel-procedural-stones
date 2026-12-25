import { PIECE_CONFIG, type PieceRole } from '../../../config/pieceConfig';
import { computeCurvature, computeSmoothNormals, creaseSignal, ridgeSignal } from '../MeshSignals';
import type { PieceGeometry } from './PieceGeometry';
import { raise } from '../../raise';

/** Normals that look back further than this belong to the hidden rear of a piece. */
const REAR = -0.15;
/** Cells along the longest side in which the outline of a piece is traced. */
const OUTLINE_CELLS = 56;
const QUANTILES = 64;
const COMMON_EDGES = 0.98;
const EDGE_ROOM = 1.7;

/** A piece at its size in life, measured for laying. Lengths are in metres. */
export interface PieceShape {
  readonly key: string;
  readonly role: PieceRole;
  /** Centred on x and z, standing on y = 0. */
  readonly positions: Float32Array;
  readonly levels: readonly Uint16Array[];
  readonly size: readonly [number, number, number];
  /** 0 to 1 per vertex: hard outward edges and inward corners. */
  readonly ridge: Float32Array;
  readonly crease: Float32Array;
  /** Linear colour of the scan per vertex, and its mean. */
  readonly colors: Float32Array;
  readonly mean: readonly [number, number, number];
}

/** The levels from one on, coarser ones last. */
export interface FrontLevels {
  readonly levels: readonly Uint16Array[];
  /** Vertices that any of them uses. */
  readonly used: readonly number[];
}

/** The front of a piece as relief over its own leaning plane. */
export interface PieceFront {
  readonly shape: PieceShape;
  readonly levels: readonly Uint16Array[];
  /** The front as it is when its finest levels are left out: entry 0 is all of it. */
  readonly from: readonly FrontLevels[];
  /** Height over the plane per vertex. */
  readonly relief: Float32Array;
  /** Distance to the outline, seen from the front. */
  readonly rim: Float32Array;
  /** Edge length per level that few triangles exceed. */
  readonly edges: readonly number[];
  /** Relief below which a share of the vertices lies. */
  readonly reliefAt: (share: number) => number;
}

function linearOf(byte: number): number {
  const value = byte / 255;
  return value <= 0.04045 ? value / 12.92 : raise((value + 0.055) / 1.055, 2.4);
}

function colorsOf({ colors, positions }: PieceGeometry): Pick<PieceShape, 'colors' | 'mean'> {
  const linear = new Float32Array(positions.length).fill(1);
  if (colors !== undefined) {
    colors.forEach((byte, at) => {
      linear[at] = linearOf(byte);
    });
  }
  const mean: [number, number, number] = [0, 0, 0];
  linear.forEach((value, at) => {
    mean[at % 3] += value;
  });
  const count = positions.length / 3;
  return { colors: linear, mean: [mean[0] / count, mean[1] / count, mean[2] / count] };
}

/** Vertices of each level that no finer one uses. */
function freshIn(levels: readonly Uint16Array[], count: number): number[][] {
  const known = new Uint8Array(count);
  return levels.map((level) => {
    const fresh: number[] = [];
    for (const vertex of level) {
      if (known[vertex] === 0) {
        known[vertex] = 1;
        fresh.push(vertex);
      }
    }
    return fresh;
  });
}

const freshOf = new WeakMap<readonly Uint16Array[], number[][]>();

/** Smooth normals of a piece from its finest triangles, whichever level is drawn. */
export function finestNormals(
  positions: Float32Array, levels: readonly Uint16Array[], oriented: (level: Uint16Array) => Uint16Array = (level) => level
): Float32Array {
  let fresh = freshOf.get(levels);
  if (fresh === undefined) {
    fresh = freshIn(levels, positions.length / 3);
    freshOf.set(levels, fresh);
  }
  const normals = computeSmoothNormals({ positions, indices: oriented(levels[0]) });
  for (let level = 1; level < levels.length; level += 1) {
    if (fresh[level].length === 0) {
      continue;
    }
    const own = computeSmoothNormals({ positions, indices: oriented(levels[level]) });
    for (const vertex of fresh[level]) {
      normals.set(own.subarray(vertex * 3, vertex * 3 + 3), vertex * 3);
    }
  }
  return normals;
}

/** Curvature of a piece per vertex, from the finest level that uses it. */
function finestCurvature(positions: Float32Array, levels: readonly Uint16Array[], normals: Float32Array): Float32Array {
  const curvature = computeCurvature({ positions, indices: levels[0] }, normals);
  freshIn(levels, positions.length / 3).forEach((fresh, level) => {
    if (level > 0 && fresh.length > 0) {
      const own = computeCurvature({ positions, indices: levels[level] }, normals);
      fresh.forEach((vertex) => {
        curvature[vertex] = own[vertex];
      });
    }
  });
  return curvature;
}

/** Bring a piece to its size in life and read its edges and colours. */
export function shapePiece(key: string, geometry: PieceGeometry): PieceShape {
  const { role, size } = PIECE_CONFIG.pieces[key];
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  geometry.positions.forEach((value, at) => {
    low[at % 3] = Math.min(low[at % 3], value);
    high[at % 3] = Math.max(high[at % 3], value);
  });
  const scale = size / Math.max(...high.map((value, axis) => value - low[axis]));
  const origin = [(low[0] + high[0]) / 2, low[1], (low[2] + high[2]) / 2];
  const positions = geometry.positions.map((value, at) => (value - origin[at % 3]) * scale);
  const normals = finestNormals(positions, geometry.levels);
  const curvature = finestCurvature(positions, geometry.levels, normals);
  const { curvature: range } = PIECE_CONFIG.surface;
  return {
    key,
    role,
    positions,
    levels: geometry.levels,
    size: [(high[0] - low[0]) * scale, (high[1] - low[1]) * scale, (high[2] - low[2]) * scale],
    ridge: curvature.map((value) => ridgeSignal(value, range)),
    crease: curvature.map((value) => creaseSignal(value, range)),
    ...colorsOf(geometry)
  };
}

/** Triangles whose corners are not all turned away from the viewer. */
function facing(indices: Uint16Array, normals: Float32Array): Uint16Array {
  return Uint16Array.from(
    { length: indices.length },
    (_, at) => indices[at]
  ).filter((_, at) => {
    const face = at - (at % 3);
    return [0, 1, 2].some((corner) => normals[indices[face + corner] * 3 + 2] > REAR);
  });
}

/** Middles of the cells along the outline of a piece seen from the front; holes within it do not count. */
function outlineOf(positions: Float32Array, indices: Uint16Array, [width, height]: PieceShape['size']): (readonly [number, number])[] {
  const cell = Math.max(width, height) / OUTLINE_CELLS;
  const [columns, rows] = [Math.ceil(width / cell) + 4, Math.ceil(height / cell) + 4];
  /** 0 empty, 1 rock, 2 open ground round it. */
  const cells = new Uint8Array(columns * rows);
  for (let face = 0; face < indices.length; face += 3) {
    let [x, y] = [0, 0];
    for (let corner = 0; corner < 3; corner += 1) {
      const [px, py] = [positions[indices[face + corner] * 3], positions[indices[face + corner] * 3 + 1]];
      x += px / 3;
      y += py / 3;
      cells[Math.floor((px + width / 2) / cell) + 2 + (Math.floor(py / cell) + 2) * columns] = 1;
    }
    cells[Math.floor((x + width / 2) / cell) + 2 + (Math.floor(y / cell) + 2) * columns] = 1;
  }
  const outline: (readonly [number, number])[] = [];
  const waiting = [0];
  cells[0] = 2;
  for (let at = waiting.pop(); at !== undefined; at = waiting.pop()) {
    const [column, row] = [at % columns, Math.floor(at / columns)];
    let beside = false;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const [x, y] = [column + dx, row + dy];
      if (x < 0 || y < 0 || x >= columns || y >= rows) {
        continue;
      }
      const next = x + y * columns;
      beside ||= cells[next] === 1;
      if (cells[next] === 0) {
        cells[next] = 2;
        waiting.push(next);
      }
    }
    if (beside) {
      outline.push([(column - 1.5) * cell - width / 2, (row - 1.5) * cell]);
    }
  }
  return outline;
}

/** Coefficients of the plane z = a x + b y + c that fits the listed vertices best. */
function leaningPlane(positions: Float32Array, vertices: readonly number[]): [number, number, number] {
  let [mx, my, mz] = [0, 0, 0];
  for (const vertex of vertices) {
    mx += positions[vertex * 3] / vertices.length;
    my += positions[vertex * 3 + 1] / vertices.length;
    mz += positions[vertex * 3 + 2] / vertices.length;
  }
  let [xx, xy, yy, xz, yz] = [0, 0, 0, 0, 0];
  for (const vertex of vertices) {
    const [x, y, z] = [positions[vertex * 3] - mx, positions[vertex * 3 + 1] - my, positions[vertex * 3 + 2] - mz];
    xx += x * x;
    xy += x * y;
    yy += y * y;
    xz += x * z;
    yz += y * z;
  }
  const determinant = xx * yy - xy * xy || 1;
  const a = (xz * yy - yz * xy) / determinant;
  const b = (yz * xx - xz * xy) / determinant;
  return [a, b, mz - a * mx - b * my];
}

/** Length that all but the longest edges of a level stay under, with room for relief. */
function longEdge(positions: Float32Array, level: Uint16Array): number {
  const lengths = Array.from({ length: Math.floor(level.length / 3) }, (_, face) => {
    const [a, b] = [level[face * 3] * 3, level[face * 3 + 1] * 3];
    return Math.hypot(positions[a] - positions[b], positions[a + 1] - positions[b + 1], positions[a + 2] - positions[b + 2]);
  }).sort((one, two) => one - two);
  return lengths[Math.floor(lengths.length * COMMON_EDGES)] * EDGE_ROOM;
}

/** Read the front of a piece as relief that can be laid over other rock. */
export function frontOf(shape: PieceShape): PieceFront {
  const { positions } = shape;
  const normals = finestNormals(positions, shape.levels);
  const levels = shape.levels.map((level) => facing(level, normals));
  const used = [...new Set(levels.flatMap((level) => [...level]))];
  const [a, b, c] = leaningPlane(positions, used);
  const relief = new Float32Array(positions.length / 3);
  const rim = new Float32Array(positions.length / 3);
  const outline = outlineOf(positions, levels[0], shape.size);
  for (const vertex of used) {
    const [x, y, z] = [positions[vertex * 3], positions[vertex * 3 + 1], positions[vertex * 3 + 2]];
    relief[vertex] = z - (a * x + b * y + c);
    let nearest = Infinity;
    for (const [edgeX, edgeY] of outline) {
      nearest = Math.min(nearest, (edgeX - x) ** 2 + (edgeY - y) ** 2);
    }
    rim[vertex] = Math.sqrt(nearest);
  }
  const sorted = used.map((vertex) => relief[vertex]).sort((one, two) => one - two);
  const steps = Array.from({ length: QUANTILES + 1 }, (_, step) =>
    sorted[Math.min(sorted.length - 1, Math.floor((step / QUANTILES) * sorted.length))]
  );
  return { shape, levels, edges: levels.map((level) => longEdge(positions, level)),
    from: levels.map((_, first) => {
      const rest = levels.slice(first);
      return { levels: rest, used: [...new Set(rest.flatMap((level) => [...level]))] };
    }), relief, rim, reliefAt: (share) => steps[Math.round(Math.min(1, Math.max(0, share)) * QUANTILES)] };
}
