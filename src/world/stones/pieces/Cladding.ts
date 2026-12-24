import { PIECE_CONFIG } from '../../../config/pieceConfig';
import { meshField, type FacetNet, type SolidField } from '../formation/DualContour';
import type { CoreBody } from '../formation/FormationMesh';
import { StoneRandom } from '../StoneRandom';
import { smoothstep } from '../StoneVertexShading';
import type { LaidPiece } from './LaidBuilder';
import { finestNormals, type PieceFront } from './PieceShape';
import { RESERVED_SLACK, type Point, type ReservedSpace } from './PieceTypes';
import { cross, SmoothSurface, unit, walkSurface, type SurfaceNet } from './SurfaceWrap';

/** How far the plain shape of a body is known. */
const REACH = 3;
const RADIANS = Math.PI / 180;
const CORE_FLOOR = -0.3;
/** Samples of the surface per square metre. */
const SAMPLES = 9;
/** Rock deeper than this in another body is never seen. */
const BURIED = 0.25;
/** Tops flatter than this may turn their pieces any way. */
const TOP = 0.8;
const NET_STEP = 0.32;
const HALF_NET = [2, 12] as const;
/** Cells in which overlapping pieces are compared, and how far one must lie under others to vanish. */
const OVERLAP_CELL = 0.24;
const OVERLAP_MARGIN = 0.12;
const SEAM_REACH = 0.3;
const SEAM_SHADE = 0.75;
const BELOW_CORE = 0.05;
const BELOW_GROUND = -0.12;
/** Pieces laid nearby whose kind and turn are not repeated. */
const REMEMBERED = 4;
const KEY = 2048;
/** Share of its full height from which a patch counts as covering the rock. */
const WHOLE = 0.6;
const CLEARING_STEPS = 5;
const RUN_STEP = 0.3;
/** Mean height of a piece from which the rough shape below it is left out. */
const CLAD = 0.1;
const SKIN = 0.35;

/** A point of a body's surface that can be seen. */
export interface SurfaceSpot {
  readonly point: Point;
  readonly normal: Point;
}

/** A body made ready for laying pieces on it. It does not depend on any kit. */
export interface PreparedBody {
  readonly body: CoreBody;
  readonly surface: SmoothSurface;
  /** Distance to every other body near it. */
  readonly around: (x: number, y: number, z: number) => number;
  readonly spots: readonly SurfaceSpot[];
  /** Square metres in sight. */
  readonly area: number;
  readonly height: number;
  readonly core: FacetNet;
}

/** One of the ways a front can be laid: a window of it, mirrored or not. */
interface Section {
  readonly front: PieceFront;
  readonly from: number;
  readonly to: number;
  readonly mirror: boolean;
}

interface Patch {
  readonly section: Section;
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  /** Height over the rough shape per vertex, and the cell of its foot. */
  readonly rise: Float32Array;
  readonly cells: Float64Array;
  readonly area: number;
  /** Size relative to life along the side that is scaled up more. */
  readonly stretch: number;
  /** Cells of the surface that the patch covers in full. */
  readonly middle: ReadonlySet<number>;
}

function within(bounds: CoreBody['bounds'], x: number, y: number, z: number, margin: number): boolean {
  const { min, max } = bounds;
  return (
    x > min[0] - margin && x < max[0] + margin && y < max[1] + margin && y > min[1] - margin && z > min[2] - margin && z < max[2] + margin
  );
}

/** Smooth every body, mesh its hidden core and scatter spots over what can be seen of it. */
export function prepareBodies(bodies: readonly CoreBody[], seed: number): PreparedBody[] {
  const { pitch, inset, floor } = PIECE_CONFIG.laying;
  const surfaces = bodies.map(({ distance, bounds, distant }) =>
    new SmoothSurface(distance, bounds, distant ? pitch * 2 : pitch, floor, REACH)
  );
  return bodies.map((body, place) => {
    const surface = surfaces[place];
    const around = (x: number, y: number, z: number): number =>
      surfaces.reduce(
        (nearest, other, index) =>
          index === place || !within(other.bounds, x, y, z, REACH) ? nearest : Math.min(nearest, other.distance(x, y, z)),
        REACH
      );
    const cell = body.distant ? pitch * 2 : pitch;
    const inside = (x: number, y: number, z: number): number => surface.distance(x, y, z) + inset;
    const { min, max } = body.bounds;
    const field: SolidField<number> = {
      parts: [0],
      bounds: { min: [min[0] - cell, CORE_FLOOR, min[2] - cell], max: [max[0] + cell, max[1] + cell, max[2] + cell] },
      slack: 0,
      boxOf: () => [[-Infinity, -Infinity, -Infinity], [Infinity, Infinity, Infinity]],
      shape: inside,
      surface: inside
    };
    const net = meshField(field, cell, CORE_FLOOR);
    const random = StoneRandom.fromSeed(seed).fork(`spots:${place}`);
    const indices: number[] = [];
    const facings: number[] = [];
    const spots: SurfaceSpot[] = [];
    let area = 0;
    for (let face = 0; face < net.indices.length; face += 3) {
      const [a, b, c] = [0, 1, 2].map((corner) => {
        const at = net.indices[face + corner] * 3;
        return [net.positions[at], net.positions[at + 1], net.positions[at + 2]] as Point;
      });
      const middle: Point = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];
      if (around(...middle) < -BURIED) {
        continue;
      }
      indices.push(net.indices[face], net.indices[face + 1], net.indices[face + 2]);
      facings.push(net.facings[face], net.facings[face + 1], net.facings[face + 2]);
      const size = Math.hypot(...cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]])) / 2;
      if (middle[1] < 0) {
        continue;
      }
      area += size;
      const wanted = size * SAMPLES;
      const count = Math.floor(wanted) + (random.chance(wanted % 1) ? 1 : 0);
      for (let index = 0; index < count; index += 1) {
        const [u, v] = [Math.sqrt(random.next()), random.next()];
        const point = [0, 1, 2].map((axis) => a[axis] * (1 - u) + b[axis] * u * (1 - v) + c[axis] * u * v) as unknown as Point;
        const own = surface.settle(point);
        spots.push({ point: own, normal: surface.normal(own) });
      }
    }
    return { body, surface, around, spots, area, height: Math.max(1, max[1]), core: { positions: net.positions, indices, facings } };
  });
}

function sectionsOf(fronts: readonly PieceFront[]): Section[] {
  const { window } = PIECE_CONFIG.laying.face;
  return fronts.flatMap((front) => {
    const [width, height] = front.shape.size;
    const count = Math.max(1, Math.round(width / (height * window)));
    return Array.from({ length: count }, (_, index) => [false, true].map((mirror) => ({
      front,
      from: -width / 2 + (width * index) / count,
      to: -width / 2 + (width * (index + 1)) / count,
      mirror
    }))).flat();
  });
}

/** How far rock runs from a point within it, up to the reach of its distances. */
function runOf({ surface }: PreparedBody, [x, y, z]: Point, [dx, dy, dz]: Point, sign: number): number {
  for (let run = RUN_STEP; run <= REACH; run += RUN_STEP) {
    if (surface.distance(x + dx * run * sign, y + dy * run * sign, z + dz * run * sign) > 0) {
      return run;
    }
  }
  return REACH;
}

/** Width of a face just below its surface along a direction. */
function spanAt(prepared: PreparedBody, { point, normal }: SurfaceSpot, direction: Point): number {
  const inside: Point = [point[0] - normal[0] * SKIN, point[1] - normal[1] * SKIN, point[2] - normal[2] * SKIN];
  return runOf(prepared, inside, direction, 1) + runOf(prepared, inside, direction, -1);
}

/** Rows and columns of a net that keep its steps near the wanted length. */
function netOf(half: number): readonly [number, number] {
  const count = Math.min(HALF_NET[1], Math.max(HALF_NET[0], Math.round(half / NET_STEP)));
  return [count, half / count];
}

/** Clear way in front of a point, up to `room`. */
function roomAt({ surface, around }: PreparedBody, [x, y, z]: Point, [nx, ny, nz]: Point, room: number): number {
  const [px, py, pz] = [x + nx * room, y + ny * room, z + nz * room];
  return Math.min(room, Math.max(0, Math.min(surface.distance(px, py, pz), around(px, py, pz))));
}

/** Number of the cubic cell of a given size that a point lies in. */
const keyOf = ([x, y, z]: Point, cell: number): number =>
  Math.round(x / cell) + KEY / 2 + (Math.round(y / cell) + KEY / 2 + (Math.round(z / cell) + KEY / 2) * KEY) * KEY;

interface Lay {
  readonly width: number;
  readonly height: number;
  readonly deep: number;
  readonly base: number;
}

/** Bend a section over the rock: its plane follows the surface, its relief stands on it. */
function layPatch(prepared: PreparedBody, net: SurfaceNet, section: Section, { width, height, deep, base }: Lay, reserved?: ReservedSpace): Patch {
  const { room, border } = PIECE_CONFIG.laying.face;
  const { front, from, to, mirror } = section;
  const { shape, relief, rim } = front;
  const { columns, rows, points, normals } = net;
  const rooms = points.map((point, at) => roomAt(prepared, point, normals[at], room));
  const count = relief.length;
  const positions = new Float32Array(count * 3);
  const rise = new Float32Array(count);
  const cells = new Float64Array(count).fill(-1);
  const natural = shape.size[1];
  const middle = new Set<number>();
  const edge = Math.min(to - from, natural) * border;
  const sunk = -(PIECE_CONFIG.laying.inset + BELOW_CORE * 2);
  const margin = (to - from) * 0.1;
  for (const vertex of front.used) {
    const px = shape.positions[vertex * 3];
    if (px < from - margin || px > to + margin) {
      continue;
    }
    const share = (px - from) / (to - from);
    const u = Math.min(1, Math.max(0, mirror ? 1 - share : share)) * (columns - 1);
    const v = Math.min(1, Math.max(0, shape.positions[vertex * 3 + 1] / natural)) * (rows - 1);
    const column = Math.min(columns - 2, Math.floor(u));
    const row = Math.min(rows - 2, Math.floor(v));
    const s = u - column;
    const t = v - row;
    let [fx, fy, fz, nx, ny, nz, clear] = [0, 0, 0, 0, 0, 0, 0];
    for (let corner = 0; corner < 4; corner += 1) {
      const [right, up] = [corner & 1, corner >> 1];
      const weight = (right ? s : 1 - s) * (up ? t : 1 - t);
      const at = (row + up) * columns + column + right;
      const [point, normal] = [points[at], normals[at]];
      fx += point[0] * weight;
      fy += point[1] * weight;
      fz += point[2] * weight;
      nx += normal[0] * weight;
      ny += normal[1] * weight;
      nz += normal[2] * weight;
      clear += rooms[at] * weight;
    }
    const foot: Point = [fx, fy, fz];
    const normal = unit([nx, ny, nz]);
    const inner = smoothstep(Math.min(rim[vertex], px - from, to - px), 0, edge);
    let stand = base + relief[vertex] * deep;
    // Relief stays out of openings and corners that have no room for it.
    const most = clear * (clear < room * 0.9 ? 0.35 : 0.9);
    stand = stand > most * 0.6 ? Math.min(stand, most * (0.6 + 0.4 * Math.min(1, (stand - most * 0.6) / Math.max(most, 0.01)))) : stand;
    stand = sunk + (stand - sunk) * inner;
    if (reserved !== undefined) {
      stand = clearOf(reserved, foot, normal, stand, sunk);
    }
    rise[vertex] = stand;
    cells[vertex] = keyOf(foot, OVERLAP_CELL);
    if (inner > WHOLE) {
      middle.add(keyOf(foot, NET_STEP));
    }
    positions[vertex * 3] = foot[0] + normal[0] * stand;
    positions[vertex * 3 + 1] = foot[1] + normal[1] * stand;
    positions[vertex * 3 + 2] = foot[2] + normal[2] * stand;
  }
  return { section, positions, normals: finestNormals(positions, front.levels.map((level) => oriented(level, mirror))), rise, cells, area: width * height, stretch: Math.max(width / (to - from), height / natural), middle };
}

/** The height over a foot at which a point stays out of reserved space, `sunk` at the least. */
function clearOf(reserved: ReservedSpace, foot: Point, normal: Point, wanted: number, sunk: number): number {
  let stand = wanted;
  for (let step = 0; step < CLEARING_STEPS; step += 1) {
    const away = reserved(foot[0] + normal[0] * stand, foot[1] + normal[1] * stand, foot[2] + normal[2] * stand);
    if (away >= -RESERVED_SLACK) {
      return stand;
    }
    stand += away;
    if (stand <= sunk) {
      return sunk;
    }
  }
  return sunk;
}

/** Triangles of a level, turned round for a mirrored piece. */
function oriented(level: Uint16Array, mirror: boolean): Uint16Array {
  return mirror ? level.map((_, at) => level[at % 3 === 1 ? at + 1 : at % 3 === 2 ? at - 1 : at]) : level;
}

/** Faces laid over a body, and what still shows of the rough shape below. */
export interface CladBody {
  readonly faces: readonly LaidPiece[];
  readonly core: FacetNet;
}

export interface FaceWish {
  /** Changes with the kit of the rock only. */
  readonly seed: number;
  readonly cover: number;
  readonly size: number;
  readonly sink: number;
  /** Triangles this body may use. */
  readonly budget: number;
  /** Relief sinks into the rock where it would enter this space. */
  readonly reserved?: ReservedSpace;
}

/** Lay faces over a body until they cover it. */
export function cladBody(prepared: PreparedBody, fronts: readonly PieceFront[], wish: FaceWish): CladBody {
  const { face } = PIECE_CONFIG.laying;
  const { surface, spots } = prepared;
  const sections = sectionsOf(fronts);
  if (sections.length === 0 || spots.length === 0) {
    return { faces: [], core: prepared.core };
  }
  const random = StoneRandom.fromSeed(wish.seed).fork('faces');
  const nearby = new Map<number, number[]>();
  spots.forEach(({ point }, index) => {
    const key = keyOf(point, NET_STEP);
    const list = nearby.get(key);
    if (list === undefined) {
      nearby.set(key, [index]);
    } else {
      list.push(index);
    }
  });
  const covered = new Uint8Array(spots.length);
  let done = 0;
  const patches: Patch[] = [];
  const laid: { section: Section; at: Point }[] = [];
  const order = spots.map((_, index) => ({ index, turn: random.next() })).sort((a, b) => a.turn - b.turn);

  for (const { index } of order) {
    if (done >= spots.length * wish.cover) {
      break;
    }
    if (covered[index] === 1) {
      continue;
    }
    const spot = spots[index];
    const stream = random.fork(`patch:${index}`);
    const near = laid
      .map(({ section, at }) => ({ section, away: Math.hypot(at[0] - spot.point[0], at[1] - spot.point[1], at[2] - spot.point[2]) }))
      .sort((a, b) => a.away - b.away)
      .slice(0, Math.min(REMEMBERED, sections.length - 1))
      .map(({ section }) => section);
    const free = sections.filter((section) => !near.includes(section));
    const section = free[stream.integer(0, free.length - 1)];
    const { front, from, to } = section;
    const natural: readonly [number, number] = [to - from, front.shape.size[1]];

    const level = Math.abs(spot.normal[1]) < TOP;
    const turn = level ? stream.signed(face.tilt * RADIANS) : stream.range(0, Math.PI * 2);
    const upright: Point = level ? [0, 1, 0] : [0, 0, 1];
    const right = unit(cross(upright, spot.normal));
    const up = unit(cross(spot.normal, right));
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    const heading = up.map((value, axis) => value * cos + right[axis] * sin) as unknown as Point;
    const aside = right.map((value, axis) => value * cos - up[axis] * sin) as unknown as Point;

    const vary = stream.range(face.vary[0], face.vary[1]);
    const most = [aside, heading].map((direction) => Math.max(face.least, spanAt(prepared, spot, direction) * face.around));
    const life = natural.map((side, axis) => Math.min(side * wish.size * (prepared.body.distant ? face.distantSize : 1), most[axis]) * vary);
    const even = Math.sqrt((life[0] / natural[0]) * (life[1] / natural[1]));
    const [width, tall] = natural.map((side, axis) => {
      const own = life[axis] / side;
      return side * Math.min(even * face.stretch, Math.max(even / face.stretch, own));
    });
    const thick = runOf(prepared, spot.point, spot.normal, -1) / 2;
    if (thick < face.thinnest) {
      covered[index] = 1;
      done += 1;
      continue;
    }
    const [low, high] = [front.reliefAt(wish.sink * 0.5), front.reliefAt(0.98)];
    const calm = level ? 1 : face.topRelief;
    const deep = calm * Math.min(even * face.relief, Math.max(face.leastRelief, thick * face.mostRelief) / Math.max(high - low, 0.01));

    const net = walkSurface(surface, spot.point, heading, netOf(width / 2), netOf(tall / 2), level);
    patches.push(layPatch(prepared, net, section, { width, height: tall, deep, base: -low * deep }, wish.reserved));
    laid.push({ section, at: spot.point });

    for (const key of patches[patches.length - 1].middle) {
      for (const other of nearby.get(key) ?? []) {
        covered[other] = 1;
        done += 1;
      }
      nearby.delete(key);
    }
  }
  return trimPatches(prepared, patches, wish.budget);
}

/** Drop what lies under other pieces, under the core or in other rock, and pick levels that fit the budget. */
function trimPatches({ around, core, surface }: PreparedBody, patches: readonly Patch[], budget: number): CladBody {
  const { inset } = PIECE_CONFIG.laying;
  /** Mean height of each patch per cell, as patch, sum and count in turn. */
  const heights = new Map<number, number[]>();
  patches.forEach(({ section, rise, cells }, patch) => {
    for (const vertex of section.front.used) {
      if (cells[vertex] < 0) {
        continue;
      }
      let entry = heights.get(cells[vertex]);
      if (entry === undefined) {
        entry = [];
        heights.set(cells[vertex], entry);
      }
      let at = 0;
      while (at < entry.length && entry[at] !== patch) {
        at += 3;
      }
      if (at === entry.length) {
        entry.push(patch, 0, 0);
      }
      entry[at + 1] += rise[vertex];
      entry[at + 2] += 1;
    }
  });

  const kept = patches.map(({ section, positions, rise, cells, stretch }, patch) => {
    const { front, mirror, from, to } = section;
    const reachOf = front.edges;
    const hidden = new Uint8Array(rise.length);
    const seams = new Float32Array(rise.length);
    for (const vertex of front.used) {
      if (cells[vertex] < 0) {
        continue;
      }
      const [x, y, z] = [positions[vertex * 3], positions[vertex * 3 + 1], positions[vertex * 3 + 2]];
      let over = -Infinity;
      const entry = heights.get(cells[vertex]) ?? [];
      for (let at = 0; at < entry.length; at += 3) {
        if (entry[at] !== patch) {
          over = Math.max(over, entry[at + 1] / entry[at + 2] - rise[vertex]);
        }
      }
      hidden[vertex] =
        over > OVERLAP_MARGIN || rise[vertex] < -inset - BELOW_CORE || y < BELOW_GROUND || around(x, y, z) < -BURIED ? 1 : 0;
      seams[vertex] = smoothstep(over, -SEAM_REACH * 0.5, SEAM_REACH) * SEAM_SHADE;
    }
    const inside = (vertex: number): boolean => {
      const px = front.shape.positions[vertex * 3];
      return px >= from && px <= to;
    };
    const levels = front.levels.map((level, step) => {
      const longest = stretch * reachOf[step];
      const turned = oriented(level, mirror);
      const triangles: number[] = [];
      for (let at = 0; at < turned.length; at += 3) {
        const [a, b, c] = [turned[at], turned[at + 1], turned[at + 2]];
        if (torn(positions, a, b, c, longest)) {
          continue;
        }
        if (inside(a) && inside(b) && inside(c) && !(hidden[a] && hidden[b] && hidden[c])) {
          triangles.push(a, b, c);
        }
      }
      return triangles;
    });
    return { levels, seams };
  });

  const chosen = levelsWithin(
    kept.map(({ levels }, patch) => ({ counts: levels.map(({ length }) => length / 3), area: patches[patch].area })),
    budget
  );
  const faces = patches.map(({ section, positions, normals }, patch) => ({
    shape: section.front.shape,
    positions,
    normals,
    seams: kept[patch].seams,
    indices: kept[patch].levels[chosen[patch]]
  }));
  return { faces, core: coreInSight(core, surface, heights) };
}

/** Whether bending pulled a triangle apart, as it does where a piece folds over itself. */
function torn(positions: Float32Array, a: number, b: number, c: number, longest: number): boolean {
  const apart = (from: number, to: number): number =>
    Math.hypot(positions[from * 3] - positions[to * 3], positions[from * 3 + 1] - positions[to * 3 + 1], positions[from * 3 + 2] - positions[to * 3 + 2]);
  return apart(a, b) > longest || apart(b, c) > longest || apart(c, a) > longest;
}

/** Triangles of the rough shape that no piece rises over. */
function coreInSight({ positions, indices, facings }: FacetNet, surface: SmoothSurface, heights: ReadonlyMap<number, readonly number[]>): FacetNet {
  const clad = Uint8Array.from({ length: positions.length / 3 }, (_, vertex) => {
    const entry = heights.get(keyOf(surface.settle([positions[vertex * 3], positions[vertex * 3 + 1], positions[vertex * 3 + 2]]), OVERLAP_CELL)) ?? [];
    for (let at = 0; at < entry.length; at += 3) {
      if (entry[at + 2] > 2 && entry[at + 1] / entry[at + 2] > CLAD) {
        return 1;
      }
    }
    return 0;
  });
  const seen = (_: number, at: number): boolean => {
    const face = at - (at % 3);
    return !(clad[indices[face]] && clad[indices[face + 1]] && clad[indices[face + 2]]);
  };
  return { positions, indices: indices.filter(seen), facings: facings.filter(seen) };
}

/** The finest levels that stay within a number of triangles; the densest pieces give way first. */
export function levelsWithin(
  pieces: readonly { readonly counts: readonly number[]; readonly area: number }[], budget: number
): number[] {
  const chosen = pieces.map(() => 0);
  let total = pieces.reduce((sum, { counts }) => sum + counts[0], 0);
  while (total > budget) {
    let densest = -1;
    let most = 0;
    pieces.forEach(({ counts, area }, index) => {
      const level = chosen[index];
      if (level + 1 < counts.length && counts[level] / area > most) {
        most = counts[level] / area;
        densest = index;
      }
    });
    if (densest < 0) {
      break;
    }
    const { counts } = pieces[densest];
    total += counts[chosen[densest] + 1] - counts[chosen[densest]];
    chosen[densest] += 1;
  }
  return chosen;
}
