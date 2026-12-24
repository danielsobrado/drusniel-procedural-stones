import { PIECE_CONFIG } from '../../../config/pieceConfig';
import { meshField, type FacetNet, type SolidField } from '../formation/DualContour';
import type { CoreBody } from '../formation/FormationMesh';
import { StoneRandom } from '../StoneRandom';
import { smoothstep } from '../StoneVertexShading';
import type { LaidPiece } from './LaidBuilder';
import { standPiece, type Stance } from './LoosePieces';
import { finestNormals, type PieceFront, type PieceShape } from './PieceShape';
import { intrudes, RESERVED_SLACK, type Point, type ReservedSpace } from './PieceTypes';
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
/** How much farther back the core stands for every size its cells grow by. */
const COARSE_INSET = 0.04;
const BELOW_GROUND = -0.12;
/** Pieces laid nearby whose kind and turn are not repeated. */
const REMEMBERED = 4;
const KEY = 2048;
const OVERLAPS = 1.6;
/** Farthest that a net may miss the rock, and the depth of rock it needs below. */
const OFF_ROCK = 0.1;
const FIRM = 0.32;
const HELD = 0.4;
const UNLAID = -9;
/** Whole stones round slim rock: their width and height relative to it, and their level. */
const CAP_ROOM = 1.1;
const CAP_TALL = 2;
const CAP_LEVEL = 2;
/** Share of a body's height from which no level leaves out a piece, so that its outline stays. */
const CREST = 0.85;
/** Cosine to the rock's own normal below which a triangle has turned over. */
const FLIPPED = -0.25;
/** Share of its full height from which a patch counts as covering the rock. */
const WHOLE = 0.6;
const CLEARING_STEPS = 5;
const RUN_STEP = 0.3;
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
  /** The rock behind the pieces, meshed in cells this many times the usual ones. */
  readonly core: (growth: number) => FacetNet;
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
  readonly normals: () => Float32Array;
  /** Height over the rough shape per vertex, and the cell of its foot. */
  readonly rise: Float32Array;
  readonly cells: Float64Array;
  /** Normal of the rough shape per vertex. */
  readonly feet: Float32Array;
  /** 1 for vertices that cannot leave reserved space. */
  readonly barred: Uint8Array;
  readonly area: number;
  /** Finest level that was bent. */
  readonly first: number;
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

/** Smooth every body, closing joints narrower than `bridge`, mesh its hidden core and scatter spots over what can be seen of it. */
export function prepareBodies(bodies: readonly CoreBody[], seed: number, bridge = 0): PreparedBody[] {
  const { pitch, inset, floor } = PIECE_CONFIG.laying;
  const surfaces = bodies.map(({ distance, bounds, distant }) =>
    new SmoothSurface(distance, bounds, distant ? pitch * 2 : pitch, floor, REACH, bridge)
  );
  return bodies.map((body, place) => {
    const surface = surfaces[place];
    const around = (x: number, y: number, z: number): number =>
      surfaces.reduce(
        (nearest, other, index) =>
          index === place || !within(other.bounds, x, y, z, REACH) ? nearest : Math.min(nearest, other.distance(x, y, z)),
        REACH
      );
    const { min, max } = body.bounds;
    /** The core and the middles of its triangles, without what other rock hides. */
    const mesh = (growth: number): { net: FacetNet; faces: readonly { corners: readonly Point[]; middle: Point }[] } => {
      const cell = pitch * growth * (body.distant ? 2 : 1);
      // Coarse cells cut corners, so their core stands farther back.
      const back = inset + (growth - 1) * COARSE_INSET;
      const inside = (x: number, y: number, z: number): number => surface.distance(x, y, z) + back;
      const field: SolidField<number> = {
        parts: [0],
        bounds: { min: [min[0] - cell, CORE_FLOOR, min[2] - cell], max: [max[0] + cell, max[1] + cell, max[2] + cell] },
        slack: 0,
        boxOf: () => [[-Infinity, -Infinity, -Infinity], [Infinity, Infinity, Infinity]],
        shape: inside,
        surface: inside
      };
      const net = meshField(field, cell, CORE_FLOOR);
      const indices: number[] = [];
      const facings: number[] = [];
      const faces: { corners: readonly Point[]; middle: Point }[] = [];
      for (let face = 0; face < net.indices.length; face += 3) {
        const corners = [0, 1, 2].map((corner) => {
          const at = net.indices[face + corner] * 3;
          return [net.positions[at], net.positions[at + 1], net.positions[at + 2]] as Point;
        });
        const [a, b, c] = corners;
        const middle: Point = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];
        if (around(...middle) < -BURIED) {
          continue;
        }
        indices.push(net.indices[face], net.indices[face + 1], net.indices[face + 2]);
        facings.push(net.facings[face], net.facings[face + 1], net.facings[face + 2]);
        faces.push({ corners, middle });
      }
      return { net: { positions: net.positions, indices, facings }, faces };
    };
    const { net, faces } = mesh(1);
    const cores = new Map([[1, net]]);
    const core = (growth: number): FacetNet => {
      const known = cores.get(growth) ?? mesh(growth).net;
      cores.set(growth, known);
      return known;
    };
    const random = StoneRandom.fromSeed(seed).fork(`spots:${place}`);
    const spots: SurfaceSpot[] = [];
    let area = 0;
    for (const { corners: [a, b, c], middle } of faces) {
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
    return { body, surface, around, spots, area, height: Math.max(1, max[1]), core };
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

/** Whether a net has found rock at a point that is thick enough to carry a piece, so that the core shows behind it. */
function isFirm({ surface }: PreparedBody, point: Point, [nx, ny, nz]: Point): boolean {
  const [x, y, z] = point;
  return Math.abs(surface.offset(point)) < OFF_ROCK && surface.distance(x - nx * FIRM, y - ny * FIRM, z - nz * FIRM) < -PIECE_CONFIG.laying.inset;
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
  /** Finest level that is worth bending. */
  readonly first: number;
}

/** Bend a section over the rock: its plane follows the surface, its relief stands on it. */
function layPatch(prepared: PreparedBody, net: SurfaceNet, section: Section, { width, height, deep, base, first }: Lay, reserved?: ReservedSpace): Patch {
  const { room, border } = PIECE_CONFIG.laying.face;
  const { front, from, to, mirror } = section;
  const { shape, relief, rim } = front;
  const { columns, rows, points, normals } = net;
  const rooms = points.map((point, at) => roomAt(prepared, point, normals[at], room));
  const firm = points.map((point, at) => (isFirm(prepared, point, normals[at]) ? 1 : 0));
  const count = relief.length;
  const positions = new Float32Array(count * 3);
  const rise = new Float32Array(count);
  const cells = new Float64Array(count).fill(-1);
  const feet = new Float32Array(count * 3);
  const barred = new Uint8Array(count);
  const natural = shape.size[1];
  const middle = new Set<number>();
  const edge = Math.min(to - from, natural) * border;
  const sunk = -(PIECE_CONFIG.laying.inset + BELOW_CORE * 2);
  const margin = (to - from) * 0.1;
  for (const vertex of front.from[first].used) {
    const px = shape.positions[vertex * 3];
    if (px < from - margin || px > to + margin) {
      continue;
    }
    const share = (px - from) / (to - from);
    const u = Math.min(1, Math.max(0, mirror ? 1 - share : share)) * (columns - 1);
    const v = Math.min(1, Math.max(0, shape.positions[vertex * 3 + 1] / natural)) * (rows - 1);
    const column = Math.round(u);
    const row = Math.round(v);
    let [fx, fy, fz, nx, ny, nz, clear, held] = [0, 0, 0, 0, 0, 0, 0, 0];
    // Quadratic splines round off the net, or its lines would show in the bent piece.
    for (let up = -1; up <= 1; up += 1) {
      const high = Math.min(rows - 1, Math.max(0, row + up));
      const lift = splineWeight(v - row, up);
      for (let right = -1; right <= 1; right += 1) {
        const at = high * columns + Math.min(columns - 1, Math.max(0, column + right));
        const weight = lift * splineWeight(u - column, right);
        const [point, normal] = [points[at], normals[at]];
        fx += point[0] * weight;
        fy += point[1] * weight;
        fz += point[2] * weight;
        nx += normal[0] * weight;
        ny += normal[1] * weight;
        nz += normal[2] * weight;
        clear += rooms[at] * weight;
        held += firm[at] * weight;
      }
    }
    const foot: Point = [fx, fy, fz];
    const normal = unit([nx, ny, nz]);
    // Pieces dive into the core at their borders and where the rock grows too thin for them.
    const inner = smoothstep(Math.min(rim[vertex], px - from, to - px), 0, edge) * smoothstep(held, HELD, 1);
    let stand = base + relief[vertex] * deep;
    // Relief stays out of openings and corners that have no room for it.
    const most = clear * (clear < room * 0.9 ? 0.35 : 0.9);
    stand = stand > most * 0.6 ? Math.min(stand, most * (0.6 + 0.4 * Math.min(1, (stand - most * 0.6) / Math.max(most, 0.01)))) : stand;
    stand = sunk + (stand - sunk) * inner;
    if (reserved !== undefined) {
      const height = clearOf(reserved, foot, normal, stand, sunk);
      barred[vertex] = height === undefined ? 1 : 0;
      stand = height ?? sunk;
    }
    feet.set(normal, vertex * 3);
    rise[vertex] = stand;
    cells[vertex] = keyOf(foot, OVERLAP_CELL);
    if (held < HELD) {
      rise[vertex] = UNLAID;
    } else if (inner > WHOLE) {
      middle.add(keyOf(foot, NET_STEP));
    }
    positions[vertex * 3] = foot[0] + normal[0] * stand;
    positions[vertex * 3 + 1] = foot[1] + normal[1] * stand;
    positions[vertex * 3 + 2] = foot[2] + normal[2] * stand;
  }
  return { section, positions, normals: () => finestNormals(positions, front.from[first].levels, (level) => oriented(level, mirror)), rise, cells, feet, barred, area: width * height, first, stretch: Math.max(width / (to - from), height / natural), middle };
}

/** Weight of the knot `side` steps from the nearest one, for a point `offset` past it. */
function splineWeight(offset: number, side: number): number {
  return side === 0 ? 0.75 - offset * offset : 0.5 * (0.5 + side * offset) ** 2;
}

/** The height over a foot, `sunk` or more, at which a point stays out of reserved space, if there is one. */
function clearOf(reserved: ReservedSpace, foot: Point, normal: Point, wanted: number, sunk: number): number | undefined {
  let stand = wanted;
  for (let step = 0; step < CLEARING_STEPS; step += 1) {
    const away = reserved(foot[0] + normal[0] * stand, foot[1] + normal[1] * stand, foot[2] + normal[2] * stand);
    if (away >= -RESERVED_SLACK) {
      return stand;
    }
    stand += away;
    if (stand <= sunk) {
      return undefined;
    }
  }
  return undefined;
}

/** Triangles of a level, turned round for a mirrored piece. */
function oriented(level: Uint16Array, mirror: boolean): Uint16Array {
  return mirror ? level.map((_, at) => level[at % 3 === 1 ? at + 1 : at % 3 === 2 ? at - 1 : at]) : level;
}

export interface FaceWish {
  /** Changes with the kit of the rock only. */
  readonly seed: number;
  readonly cover: number;
  readonly size: number;
  readonly sink: number;
  /** Triangles this body may use. */
  readonly budget: number;
  /** The same at the nearest level, whose pieces the coarser ones share. */
  readonly near: number;
  /** Share of the nearest level's covered rock that is still clad; the core shows on the rest. */
  readonly kept: number;
  /** Relief sinks into the rock where it would enter this space. */
  readonly reserved?: ReservedSpace;
}

/** A patch before it is bent: where it goes and how large it is. */
interface PlannedPatch {
  readonly section: Section;
  readonly spot: SurfaceSpot;
  readonly heading: Point;
  readonly level: boolean;
  readonly lay: Omit<Lay, 'first'>;
  /** Spots that were covered before it. */
  readonly after: number;
}

interface PlannedCap {
  readonly shape: PieceShape;
  readonly stance: Stance;
}

/** What is laid on a body, the same at every level of detail. */
interface Plan {
  readonly patches: readonly PlannedPatch[];
  readonly caps: readonly PlannedCap[];
  readonly covered: number;
}

const plans = new WeakMap<PreparedBody, { readonly key: string; readonly plan: Plan }>();

/** Finest level of a section that its budget can pay for, before overlaps are cut away. */
function firstLevel({ front, from, to }: Section, { width, height }: Omit<Lay, 'first'>, area: number, budget: number): number {
  const needed = (budget / Math.max(1, area)) * OVERLAPS;
  const share = (to - from) / front.shape.size[0];
  return Math.max(0, front.levels.filter(({ length }) => ((length / 3) * share) / (width * height) >= needed).length - 1);
}

function bend(prepared: PreparedBody, { section, spot, heading, level, lay }: PlannedPatch, first: number, reserved?: ReservedSpace): Patch {
  const net = walkSurface(prepared.surface, spot.point, heading, netOf(lay.width / 2), netOf(lay.height / 2), level);
  return layPatch(prepared, net, section, { ...lay, first }, reserved);
}

/** Lay faces over a body until they cover it. */
export function cladBody(prepared: PreparedBody, fronts: readonly PieceFront[], stones: readonly PieceShape[], wish: FaceWish): LaidPiece[] {
  const { budget, near, kept, reserved, seed, cover, size, sink } = wish;
  const bent = new Map<PlannedPatch, Patch>();
  const key = JSON.stringify([seed, cover, size, sink, near, [...fronts.map(({ shape }) => shape), ...stones].map((shape) => shape.key)]);
  let plan = plans.get(prepared)?.key === key ? plans.get(prepared)?.plan : undefined;
  if (plan === undefined) {
    plan = planBody(prepared, fronts, stones, wish, (planned) => {
      const first = firstLevel(planned.section, planned.lay, prepared.area, near);
      const patch = bend(prepared, planned, first, reserved);
      if (first === firstLevel(planned.section, planned.lay, prepared.area, budget)) {
        bent.set(planned, patch);
      }
      return patch.middle;
    });
    plans.set(prepared, { key, plan });
  }
  const { patches, caps, covered } = plan;
  const laid = patches
    .filter(({ after, spot, lay }) => after <= covered * kept || spot.point[1] + lay.height / 2 > prepared.height * CREST)
    .map((planned) => bent.get(planned) ?? bend(prepared, planned, firstLevel(planned.section, planned.lay, prepared.area, budget), reserved));
  const level = budget < near ? CAP_LEVEL + 1 : CAP_LEVEL;
  const standing = caps
    .map(({ shape, stance }) => standPiece(shape, stance, level))
    .filter(({ positions }) => reserved === undefined || !intrudes(positions, reserved));
  return [...trimPatches(prepared, laid, budget), ...standing];
}

/** Deal faces out over a body; `lay` bends one and returns the cells that it covers. */
function planBody(
  prepared: PreparedBody, fronts: readonly PieceFront[], stones: readonly PieceShape[], wish: FaceWish,
  lay: (planned: PlannedPatch) => ReadonlySet<number>
): Plan {
  const { face } = PIECE_CONFIG.laying;
  const { spots } = prepared;
  const sections = sectionsOf(fronts);
  if (sections.length === 0 || spots.length === 0) {
    return { patches: [], caps: [], covered: 0 };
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
  const patches: PlannedPatch[] = [];
  const order = spots.map((_, index) => ({ index, turn: random.next() })).sort((a, b) => a.turn - b.turn);

  /** Stand a whole stone round rock too slim to clad. Returns how many spots it takes. */
  const caps: PlannedCap[] = [];
  const capWith = ({ point, normal }: SurfaceSpot, thick: number, stream: StoneRandom): number => {
    const reach = Math.max(thick, face.thinnest / 2) * CAP_ROOM;
    const middle: Point = [point[0] - normal[0] * thick, point[1] - normal[1] * thick, point[2] - normal[2] * thick];
    if (stones.length > 0 && prepared.surface.distance(middle[0], middle[1] - reach, middle[2]) < 0) {
      const shape = stones[stream.integer(0, stones.length - 1)];
      const wide = (reach * 2) / Math.max(shape.size[0], shape.size[2]);
      const high = Math.min(wide * CAP_TALL, (reach * 2 * CAP_TALL) / shape.size[1]);
      caps.push({ shape, stance: {
        at: [middle[0], middle[1] - (shape.size[1] * high) / 2, middle[2]], scale: [wide, high, wide], yaw: stream.range(0, Math.PI * 2), tilt: [0, 0]
      } });
    }
    let taken = 0;
    spots.forEach((other, at) => {
      if (covered[at] === 0 && Math.hypot(other.point[0] - middle[0], (other.point[1] - middle[1]) / CAP_TALL, other.point[2] - middle[2]) < reach) {
        covered[at] = 1;
        taken += 1;
      }
    });
    return taken;
  };

  for (const { index } of order) {
    if (done >= spots.length * wish.cover) {
      break;
    }
    if (covered[index] === 1) {
      continue;
    }
    const spot = spots[index];
    const stream = random.fork(`patch:${index}`);
    const near = patches
      .map(({ section, spot: { point: at } }) => ({ section, away: Math.hypot(at[0] - spot.point[0], at[1] - spot.point[1], at[2] - spot.point[2]) }))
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
    const thick = runOf(prepared, spot.point, spot.normal, -1) / 2;
    // A piece that wraps too far round slim rock would crease and tear.
    const bend = thick * 2 < REACH - RUN_STEP ? thick * face.wrap : Infinity;
    const [width, tall] = natural.map((side, axis) => {
      const own = life[axis] / side;
      return Math.min(axis === 0 || !level ? bend : Infinity, side * Math.min(even * face.stretch, Math.max(even / face.stretch, own)));
    });
    if (!isFirm(prepared, spot.point, spot.normal) && thick >= face.thinnest) {
      covered[index] = 1;
      done += 1;
      continue;
    }
    if (thick < face.thinnest) {
      done += capWith(spot, thick, stream);
      continue;
    }
    const [low, high] = [front.reliefAt(wish.sink * 0.5), front.reliefAt(0.98)];
    const calm = level ? 1 : face.topRelief;
    const deep = calm * Math.min(even * face.relief, Math.max(face.leastRelief, thick * face.mostRelief) / Math.max(high - low, 0.01));

    const planned = { section, spot, heading, level, lay: { width, height: tall, deep, base: -low * deep }, after: done };
    patches.push(planned);
    for (const key of lay(planned)) {
      for (const other of nearby.get(key) ?? []) {
        covered[other] = 1;
        done += 1;
      }
      nearby.delete(key);
    }
  }
  return { patches, caps, covered: done };
}

/** Drop what lies under other pieces, under the core or in other rock, and pick levels that fit the budget. */
function trimPatches({ around }: PreparedBody, patches: readonly Patch[], budget: number): LaidPiece[] {
  const { inset } = PIECE_CONFIG.laying;
  /** Mean height of each patch per cell, as patch, sum and count in turn. */
  const heights = new Map<number, number[]>();
  patches.forEach(({ section, rise, cells, first }, patch) => {
    for (const vertex of section.front.from[first].used) {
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

  const kept = patches.map(({ section, positions, rise, cells, feet, barred, stretch, first }, patch) => {
    const { front, mirror, from, to } = section;
    const reachOf = front.edges.slice(first);
    const hidden = new Uint8Array(rise.length);
    const seams = new Float32Array(rise.length);
    for (const vertex of front.from[first].used) {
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
    const levels = front.from[first].levels.map((level, step) => {
      const longest = stretch * reachOf[step];
      const turned = oriented(level, mirror);
      const triangles: number[] = [];
      for (let at = 0; at < turned.length; at += 3) {
        const [a, b, c] = [turned[at], turned[at + 1], turned[at + 2]];
        if (barred[a] || barred[b] || barred[c] || torn(positions, a, b, c, longest) || turnedOver(positions, feet, a, b, c)) {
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
  return patches.map(({ section, positions, normals }, patch) => ({
    shape: section.front.shape,
    positions,
    normals: normals(),
    seams: kept[patch].seams,
    indices: kept[patch].levels[chosen[patch]]
  }));
}

function turnedOver(positions: Float32Array, feet: Float32Array, a: number, b: number, c: number): boolean {
  const [i, j, k] = [a * 3, b * 3, c * 3];
  const ux = positions[j] - positions[i];
  const uy = positions[j + 1] - positions[i + 1];
  const uz = positions[j + 2] - positions[i + 2];
  const vx = positions[k] - positions[i];
  const vy = positions[k + 1] - positions[i + 1];
  const vz = positions[k + 2] - positions[i + 2];
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  return nx * feet[i] + ny * feet[i + 1] + nz * feet[i + 2] < FLIPPED * Math.sqrt(nx * nx + ny * ny + nz * nz);
}

function apart(positions: Float32Array, from: number, to: number): number {
  const x = positions[from * 3] - positions[to * 3];
  const y = positions[from * 3 + 1] - positions[to * 3 + 1];
  const z = positions[from * 3 + 2] - positions[to * 3 + 2];
  return Math.sqrt(x * x + y * y + z * z);
}

/** Whether bending pulled a triangle apart, as it does where a piece folds over itself. */
function torn(positions: Float32Array, a: number, b: number, c: number, longest: number): boolean {
  return apart(positions, a, b) > longest || apart(positions, b, c) > longest || apart(positions, c, a) > longest;
}

/** Levels that pieces show from near by; coarser ones are for far scenery, or a last resort. */
export const NEAR_LEVELS = 3;

/** The finest levels that stay within a number of triangles; the densest pieces give way first. */
export function levelsWithin(
  pieces: readonly { readonly counts: readonly number[]; readonly area: number }[], budget: number
): number[] {
  const chosen = pieces.map(() => 0);
  let total = pieces.reduce((sum, { counts }) => sum + counts[0], 0);
  let coarsest = NEAR_LEVELS;
  while (total > budget) {
    let densest = -1;
    let most = 0;
    pieces.forEach(({ counts, area }, index) => {
      const level = chosen[index];
      if (level + 1 < Math.min(coarsest, counts.length) && counts[level] / area > most) {
        most = counts[level] / area;
        densest = index;
      }
    });
    if (densest < 0) {
      if (coarsest === Infinity) {
        break;
      }
      coarsest = Infinity;
      continue;
    }
    const { counts } = pieces[densest];
    total += counts[chosen[densest] + 1] - counts[chosen[densest]];
    chosen[densest] += 1;
  }
  return chosen;
}
