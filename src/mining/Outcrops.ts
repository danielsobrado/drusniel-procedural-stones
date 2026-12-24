import type { OutcropHabit } from '../config/materialConfig';
import type { StoneMeshData } from '../world/stones/StoneGeometry';
import { materialOf, type MaterialSettings } from './MaterialSettings';
import type { Point } from './MiningTypes';
import { hash3, veinDepth, veinShape } from './VeinField';

/** Pieces of ore that stand proud of the skin where veins come out: crystals, cubes, blades and nuggets. */

/** Clusters on one rock, the richest first. */
const MOST_CLUSTERS = 150;
/** Samples on the skin between one cluster and the next. */
const PROBES = 3;
/** Share of the places that bear a cluster on rock that is the material itself. */
const BARE_SHARE = 0.4;
/** The same where a vein comes out; the rest of it lies flush with the rock. */
const ORE_SHARE = 0.62;
/** Clusters keep off overhangs and the ground. */
const LEAST_UP = -0.35;
const LEAST_HEIGHT = 0.06;
/** Vein depth in metres at which pieces reach their full size. */
const FULL_DEPTH = 0.035;

type Vector = readonly [number, number, number];

const add = (a: Vector, b: Vector, by = 1): Vector => [a[0] + b[0] * by, a[1] + b[1] * by, a[2] + b[2] * by];
const cross = (a: Vector, b: Vector): Vector => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: Vector): Vector => {
  const length = Math.hypot(...a) || 1;
  return [a[0] / length, a[1] / length, a[2] / length];
};

interface Spot {
  readonly point: Vector;
  readonly normal: Vector;
  readonly away: number;
  readonly cell: Vector;
  /** 0 to 1: how much ore comes out here, and how large it may grow. */
  readonly rich: number;
}

/** Triangles with their own corners, which keeps crystal faces crisp. */
class PieceBuilder {
  public readonly positions: number[] = [];
  public readonly normals: number[] = [];

  public face(corners: readonly Vector[], normals?: readonly Vector[]): void {
    const flat = unit(cross(add(corners[1], corners[0], -1), add(corners[2], corners[0], -1)));
    for (let next = 1; next + 1 < corners.length; next += 1) {
      for (const corner of [0, next, next + 1]) {
        this.positions.push(...corners[corner]);
        this.normals.push(...(normals?.[corner] ?? flat));
      }
    }
  }
}

/** Two directions square to an axis. */
function frameOf(axis: Vector, turn: number): readonly [Vector, Vector] {
  const side = unit(cross(axis, Math.abs(axis[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
  const other = cross(axis, side);
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  return [add([side[0] * cos, side[1] * cos, side[2] * cos], other, sin), add([other[0] * cos, other[1] * cos, other[2] * cos], side, -sin)];
}

interface Prism {
  readonly base: Vector;
  readonly axis: Vector;
  readonly length: number;
  readonly radius: number;
  readonly sides: number;
  /** Share of the length that the point takes. */
  readonly tip: number;
  /** Width across the second direction, as a share of the first. */
  readonly flat: number;
  readonly roll: (index: number) => number;
}

function addPrism(builder: PieceBuilder, { base, axis, length, radius, sides, tip, flat, roll }: Prism): void {
  const [u, v] = frameOf(axis, roll(1) * Math.PI);
  const ring = (at: number, scale: number, uneven: number): Vector[] =>
    Array.from({ length: sides }, (_, side) => {
      const angle = ((side + 0.5) / sides) * Math.PI * 2;
      const reach = radius * scale * (0.82 + 0.36 * roll(10 + side));
      return add(add(add(base, axis, at + (roll(20 + side) - 0.5) * uneven), u, Math.cos(angle) * reach), v, Math.sin(angle) * reach * flat);
    });
  const foot = ring(0, 1, 0);
  const shoulder = ring(length * (1 - tip), tip === 0 ? 1 : 0.9, length * tip * 0.4);
  // The point sits off the middle, as one face outgrows the others.
  const point = add(add(add(base, axis, length), u, (roll(2) - 0.5) * radius * 0.7), v, (roll(3) - 0.5) * radius * 0.7 * flat);
  for (let side = 0; side < sides; side += 1) {
    const next = (side + 1) % sides;
    builder.face([foot[side], foot[next], shoulder[next], shoulder[side]]);
    if (tip > 0) {
      builder.face([shoulder[side], shoulder[next], point]);
    }
  }
  if (tip === 0) {
    builder.face(shoulder);
  }
}

const RINGS = 4;
const SPOKES = 6;

/** A lump with dents, round enough to look worn by its own growth. */
function addNugget(builder: PieceBuilder, middle: Vector, axis: Vector, radius: number, roll: (index: number) => number): void {
  const [u, v] = frameOf(axis, roll(1) * Math.PI);
  const shift = roll(2) * 50;
  const stretch: Vector = [0.8 + 0.6 * roll(3), 0.8 + 0.6 * roll(4), 0.6 + 0.3 * roll(5)];
  const place = (ring: number, spoke: number): Vector => {
    const down = (ring / RINGS) * Math.PI;
    const angle = (spoke / SPOKES) * Math.PI * 2;
    const at: Vector = [Math.sin(down) * Math.cos(angle), Math.sin(down) * Math.sin(angle), Math.cos(down)];
    const dent = 0.72 + 0.5 * hash3(Math.round(at[0] * 9) + shift, Math.round(at[1] * 9), Math.round(at[2] * 9));
    const reach = radius * dent;
    return add(add(add(middle, u, at[0] * reach * stretch[0]), v, at[1] * reach * stretch[1]), axis, at[2] * reach * stretch[2]);
  };
  const outward = (corner: Vector): Vector => unit(add(corner, middle, -1));
  for (let ring = 0; ring < RINGS; ring += 1) {
    for (let spoke = 0; spoke < SPOKES; spoke += 1) {
      const corners = [place(ring, spoke), place(ring + 1, spoke), place(ring + 1, (spoke + 1) % SPOKES), place(ring, (spoke + 1) % SPOKES)];
      builder.face(ring === 0 ? corners.slice(0, 3) : ring === RINGS - 1 ? [corners[0], corners[1], corners[3]] : corners, undefined);
      // Half way between facets and a smooth ball.
      const count = ring === 0 || ring === RINGS - 1 ? 3 : 6;
      for (let back = count; back > 0; back -= 1) {
        const at = builder.positions.length - back * 3;
        const [x, y, z] = builder.positions.slice(at, at + 3);
        const soft = outward([x, y, z]);
        const mixed = unit(add([builder.normals[at], builder.normals[at + 1], builder.normals[at + 2]], soft, 1.6));
        builder.normals.splice(at, 3, ...mixed);
      }
    }
  }
}

function addCluster(builder: PieceBuilder, { kind, size, every }: OutcropHabit, spot: Spot): void {
  const roll = (index: number): number => hash3(spot.cell[0] + index * 1.7, spot.cell[1] + 211, spot.cell[2] + index * 0.9);
  const count = kind === 'nuggets' ? 2 + Math.floor(roll(0) * 4) : 4 + Math.floor(roll(0) * 6);
  const [u, v] = frameOf(spot.normal, 0);
  // Crystals reach for the open, so clusters on a wall still rise.
  const lean = unit(add(spot.normal, [0, 1, 0], kind === 'crystals' ? 0.45 : 0));
  for (let piece = 0; piece < count; piece += 1) {
    const own = (index: number): number => roll(37 * (piece + 1) + index);
    // One piece leads, the others crowd round it.
    const share = piece === 0 ? 1 : 0.28 + 0.42 * own(1);
    const long = size * share * (0.22 + 0.95 * spot.rich) * (0.75 + 0.4 * own(2));
    const angle = own(3) * Math.PI * 2;
    const out = piece === 0 ? 0 : every * (0.08 + 0.26 * own(4));
    const aside = add([u[0] * Math.cos(angle), u[1] * Math.cos(angle), u[2] * Math.cos(angle)], v, Math.sin(angle));
    const base = add(spot.point, aside, out);
    const axis = unit(add(lean, aside, (piece === 0 ? 0.12 : 0.15 + 0.5 * own(5))));
    if (kind === 'nuggets') {
      addNugget(builder, add(base, spot.normal, long * 0.12), spot.normal, long * 0.5, own);
    } else if (kind === 'cubes') {
      const tilted = unit(add(spot.normal, aside, 0.5 * own(5)));
      addPrism(builder, { base: add(base, tilted, -long * 0.45), axis: tilted, length: long, radius: long * 0.68, sides: 4, tip: 0, flat: 1, roll: (index) => (index >= 10 ? 0.5 : own(index)) });
    } else if (kind === 'blades') {
      addPrism(builder, { base: add(base, axis, -long * 0.3), axis, length: long, radius: long * 0.52, sides: 7, tip: 0.45, flat: 0.13, roll: own });
    } else {
      addPrism(builder, { base: add(base, axis, -long * 0.22), axis, length: long * 1.22, radius: long * (0.14 + 0.08 * own(6)), sides: 6, tip: 0.3, flat: 0.85, roll: own });
    }
  }
}

/** Where veins come out: the nearest point of the skin to each cell of a lattice, so that every level of detail finds the same. */
function spotsOn(mesh: StoneMeshData, scale: number, settings: MaterialSettings, origin: Point, every: number): Spot[] {
  const { positions, normals, indices } = mesh;
  const shape = veinShape(settings);
  const best = new Map<string, Spot>();
  const corner = (index: number): Vector => [positions[index * 3] * scale, positions[index * 3 + 1] * scale, positions[index * 3 + 2] * scale];
  for (let at = 0; at < indices.length; at += 3) {
    const [a, b, c] = [corner(indices[at]), corner(indices[at + 1]), corner(indices[at + 2])];
    const longest = Math.max(Math.hypot(...add(b, a, -1)), Math.hypot(...add(c, a, -1)), Math.hypot(...add(c, b, -1)));
    const steps = Math.min(24, Math.max(1, Math.ceil((longest * PROBES) / every)));
    for (let i = 0; i < steps; i += 1) {
      for (let j = 0; j < steps - i; j += 1) {
        const [s, t] = [(i + 1 / 3) / steps, (j + 1 / 3) / steps];
        const point = add(add(a, add(b, a, -1), s), add(c, a, -1), t);
        if (point[1] < LEAST_HEIGHT) {
          continue;
        }
        const place = add(point, origin);
        const depth = shape === undefined ? 0 : veinDepth(shape, ...place, 0);
        if (shape !== undefined && depth < 0.004) {
          continue;
        }
        const cell: Vector = [Math.floor(place[0] / every), Math.floor(place[1] / every), Math.floor(place[2] / every)];
        if (hash3(cell[0], cell[1], cell[2] + 9) > (shape === undefined ? BARE_SHARE : ORE_SHARE)) {
          continue;
        }
        const wanted: Vector = [0.25 + 0.5 * hash3(...cell), 0.25 + 0.5 * hash3(cell[0] + 5, cell[1], cell[2]), 0.25 + 0.5 * hash3(cell[0], cell[1] + 5, cell[2])];
        const away = Math.hypot(...([0, 1, 2] as const).map((axis) => place[axis] / every - cell[axis] - wanted[axis]));
        const key = cell.join();
        if ((best.get(key)?.away ?? Infinity) <= away) {
          continue;
        }
        const normal = unit(([0, 1, 2] as const).map((axis) =>
          normals[indices[at] * 3 + axis] * (1 - s - t) + normals[indices[at + 1] * 3 + axis] * s + normals[indices[at + 2] * 3 + axis] * t
        ) as unknown as Vector);
        if (normal[1] < LEAST_UP) {
          continue;
        }
        const vigour = hash3(cell[0] + 3, cell[1] + 3, cell[2]) ** 2;
        const rich = (shape === undefined ? 1 : Math.min(1, depth / (FULL_DEPTH * settings.size))) * vigour;
        best.set(key, { point, normal, away, cell, rich });
      }
    }
  }
  return [...best.values()].sort((a, b) => b.rich - a.rich || a.away - b.away).slice(0, MOST_CLUSTERS);
}

/** Ore standing out of a rock, in the rock's own space, or nothing. */
export function growOutcrops(mesh: StoneMeshData, scale: number, settings: MaterialSettings, origin: Point): StoneMeshData | undefined {
  const { grows } = materialOf(settings);
  if (grows === undefined || settings.growth === 0) {
    return undefined;
  }
  const every = grows.every * settings.size;
  const habit = { ...grows, every, size: grows.size * settings.size * settings.growth };
  const builder = new PieceBuilder();
  for (const spot of spotsOn(mesh, scale, settings, origin, every)) {
    addCluster(builder, habit, spot);
  }
  const vertexCount = builder.positions.length / 3;
  if (vertexCount === 0) {
    return undefined;
  }
  const filled = (value: number): Float32Array => new Float32Array(vertexCount).fill(value);
  const positions = Float32Array.from(builder.positions, (value) => value / scale);
  let fingerprint = 0;
  for (const value of positions) {
    fingerprint = (Math.imul(fingerprint, 31) + Math.round(value * 1e4)) >>> 0;
  }
  return {
    positions,
    normals: Float32Array.from(builder.normals),
    tones: filled(0.5),
    wears: filled(0),
    bounces: filled(0),
    mosses: filled(0),
    minerals: filled(0),
    weatherings: filled(0.4),
    cavities: filled(0),
    indices: Uint16Array.from({ length: vertexCount }, (_, index) => index),
    metrics: { ...mesh.metrics, vertexCount, triangleCount: vertexCount / 3, fingerprint }
  };
}
