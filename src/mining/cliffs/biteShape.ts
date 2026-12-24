import { CLIFF_CONFIG } from '../../config/cliffConfig';
import { MATERIAL_CONFIG } from '../../config/materialConfig';
import { hashStoneCell } from '../../world/stones/StoneRandom';
import { faceRelief, swell, type Relief } from '../FaceRelief';
import type { Point } from '../MiningTypes';
import { frameOf, type Vector } from '../Rubble';
import type { Cutter } from './LatticeSolid';

/** One chunk taken out of a formation; plain JSON. */
export interface Bite {
  readonly point: Point;
  /** Which way the rock faced there. */
  readonly facing: Point;
  readonly direction: Point;
  /** Edge of a cube as large as the chunk is meant to be, in metres. */
  readonly size: number;
}

/** What the breaks of a whole cliff line up with. */
export interface CliffGrain {
  readonly seed: number;
  /** Bearing of the main joints, in radians. */
  readonly azimuth: number;
  /** Rise of the beds per metre along x and z. */
  readonly dip: readonly [number, number];
}

interface Face {
  readonly normal: Vector;
  readonly u: Vector;
  readonly v: Vector;
  readonly offset: number;
  readonly relief: Relief;
  /** Most that the relief adds to the face. */
  readonly proud: number;
}

const dot = (a: Vector, b: Vector): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vector, b: Vector): Vector => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = ([x, y, z]: Vector): Vector => {
  const size = Math.sqrt(x * x + y * y + z * z) || 1;
  return [x / size, y / size, z / size];
};
const mix = (...parts: readonly (readonly [Vector, number])[]): Vector =>
  [0, 1, 2].map((axis) => parts.reduce((sum, [way, share]) => sum + way[axis] * share, 0)) as unknown as Vector;

/** Even numbers from 0 to 1 that stay the same for a place. */
const chance = (a: number, b: number, seed: number): number => (hashStoneCell(a | 0, b | 0, seed | 0) >>> 0) / 4294967296;

function grainAxes({ azimuth, dip }: CliffGrain): readonly [Vector, Vector, Vector] {
  const up = unit([-dip[0], 1, -dip[1]]);
  const across = unit(cross([Math.cos(azimuth), 0, Math.sin(azimuth)], up));
  return [unit(cross(up, across)), up, across];
}

function boxOf(point: Point, reach: number): Pick<Cutter, 'min' | 'max'> {
  return { min: [point[0] - reach, point[1] - reach, point[2] - reach], max: [point[0] + reach, point[1] + reach, point[2] + reach] };
}

/**
 * The shape of a chunk. Rock with grain comes out along the joints and beds of the whole
 * cliff: their planes and the relief on them stay the same from blow to blow, so holes
 * grow into benches and steps. Rock without grain comes out in wedges and shells whose
 * faces run together under the blow.
 */
export function biteShape(bite: Bite, material: string, grain: CliffGrain): Cutter {
  const { chunk } = CLIFF_CONFIG;
  const rock = MATERIAL_CONFIG.materials[material];
  const style = MATERIAL_CONFIG.styles[rock.breaks];
  const { point, size } = bite;
  const facing = unit(bite.facing as Vector);
  const faces: Face[] = [];
  const own = hashStoneCell(Math.round(point[0] * 1e3), Math.round(point[1] * 1e3) ^ Math.imul(Math.round(point[2] * 1e3), 7919), grain.seed | 0) | 0;

  const add = (normal: Vector, through: number, seed: number, scale: number, center: Vector, share = 1): void => {
    const [u, v] = frameOf(normal);
    const plain = faceRelief({
      size: scale,
      depth: rock.rough * scale * chunk.rough * share,
      style: { ...style, bowl: style.bowl * chunk.bowl },
      climb: Math.abs(v[1]) ** 2,
      center: [dot(center, u), dot(center, v)],
      seed,
      finest: chunk.finest
    });
    const lean = Math.tan((style.lean * chunk.lean * Math.PI) / 180) * share;
    // Joints run in slow waves instead of leaning, as they go on beyond a single chunk.
    const relief: Relief = (a, b) => plain(a, b) + lean * chunk.wave * swell(a / chunk.wave / 2.4 + 0.3, b / chunk.wave / 2.4, seed + 71);
    let proud = 0;
    const [pu, pv] = [dot(point as Vector, u), dot(point as Vector, v)];
    for (let index = 0; index < 49; index += 1) {
      proud = Math.max(proud, Math.abs(relief(pu + ((index % 7) - 3) * size * 0.4, pv + (Math.floor(index / 7) - 3) * size * 0.4)));
    }
    faces.push({ normal, u, v, offset: through, relief, proud: proud * 1.35 + 0.02 });
  };

  if (style.along === 'impact' || style.along === 'none') {
    const inwards = unit(mix([facing, -1], [bite.direction as Vector, style.along === 'impact' ? 0.5 : 0.25]));
    const [u, v] = frameOf(inwards);
    const depth = size * (style.along === 'impact' ? chunk.shell : chunk.wedge);
    const seedOf = (index: number): number => own + index * 104729;
    const tip = mix([point as Vector, 1], [inwards, depth]);
    add(unit(mix([inwards, 1], [u, (chance(own, 1, 3) - 0.5) * 0.5], [v, (chance(own, 2, 3) - 0.5) * 0.5])), dot(tip, inwards), seedOf(1), size * 1.3, point as Vector);
    const base = faces[0];
    faces[0] = { ...base, offset: dot(tip, base.normal) - base.relief(dot(tip, base.u), dot(tip, base.v)) };
    // Behind the one who strikes nothing comes off, however narrow the hole is.
    add(facing, dot(point as Vector, facing) + size * chunk.front, 0, 1, point as Vector, 0);
    const sides = 5 + Math.floor(chance(own, 3, 5) * 3);
    const start = chance(own, 4, 7) * Math.PI * 2;
    for (let index = 0; index < sides; index += 1) {
      const turn = start + ((index + (chance(own, index, 11) - 0.5) * 0.7) / sides) * Math.PI * 2;
      const slope = 0.35 + chance(own, index, 13) * 0.75;
      const out = mix([u, Math.cos(turn)], [v, Math.sin(turn)]);
      const normal = unit(mix([out, 1], [inwards, slope]));
      const reach = size * chunk.breadth * (0.72 + chance(own, index, 17) * 0.62);
      const through = mix([point as Vector, 1], [out, reach]);
      add(normal, dot(through, normal), seedOf(index + 2), size, point as Vector);
      const made = faces[faces.length - 1];
      faces[faces.length - 1] = { ...made, offset: made.offset - made.relief(dot(through, made.u), dot(through, made.v)) };
    }
  } else {
    const axes = grainAxes(grain);
    const even = Math.cbrt(style.stretch[0] * style.stretch[1] * style.stretch[2]);
    const stretch = style.stretch.map((value) => value / even);
    axes.forEach((axis, way) => {
      const pitch = chunk.pitch * stretch[way];
      const planeAt = (index: number): number => (index + (chance(index, way, grain.seed + 101) - 0.5) * chunk.uneven * (style.along === 'grid' ? 0 : 1)) * pitch;
      const out = dot(facing, axis);
      const level = dot(point as Vector, axis);
      // The struck face lies in front; the chunk reaches into the rock behind it.
      const middle = level - out * size * stretch[way] * chunk.inset;
      let span = Math.max(1, Math.round((size * (0.75 + chance(own, way, 23) * 0.5)) / chunk.pitch));
      let first = Math.floor(middle / pitch - (span - 1) / 2);
      while (planeAt(first) > middle - pitch * 0.12) first -= 1;
      while (planeAt(first + span) < middle + pitch * 0.12) first += 1;
      // A joint right behind the face would free no more than a flake.
      const deep = size * stretch[way] * chunk.deep;
      while (out > chunk.open && planeAt(first) > level - deep) [first, span] = [first - 1, span + 1];
      while (out < -chunk.open && planeAt(first + span) < level + deep) span += 1;
      const scale = chunk.pitch * chunk.waves;
      const side = (index: number, sign: number): void => {
        const plane = planeAt(index);
        if (out * sign > chunk.open) {
          // Nothing holds the chunk on this side but the skin itself.
          add(mix([axis, sign]), level * sign + size * chunk.front, 0, 1, point as Vector, 0);
          return;
        }
        add(axis, plane, grain.seed + index * 7919 + way * 104729, scale, [0, 0, 0]);
        if (sign < 0) {
          const made = faces[faces.length - 1];
          // Both sides of a joint share one surface, whichever side the chunk is on.
          faces[faces.length - 1] = { ...made, normal: mix([axis, -1]), offset: -made.offset, relief: (a, b) => -made.relief(a, b) };
        }
      };
      side(first, -1);
      side(first + span, 1);
    });
    if (style.along !== 'grid') {
      // Inner corners break across, never square.
      for (let index = 0; index < chunk.corners; index += 1) {
        const way = unit(axes.map((_, axis) => chance(own, index * 3 + axis, 31) * 2 - 1) as unknown as Vector);
        const normal = unit(mix([axes[0], way[0]], [axes[1], way[1]], [axes[2], way[2]], [facing, -0.8]));
        const middle = mix([point as Vector, 1], [facing, -size * chunk.inset]);
        add(normal, dot(middle, normal) + size * chunk.corner * (0.85 + chance(own, index, 37) * 0.4), own + index * 7907, size, point as Vector);
      }
    }
  }

  const distance = (x: number, y: number, z: number): number => {
    let most = -Infinity;
    for (const { normal, offset, proud } of faces) {
      const plain = normal[0] * x + normal[1] * y + normal[2] * z - offset - proud;
      if (plain > most) {
        most = plain;
      }
    }
    if (most > 0.25) {
      return most;
    }
    let value = -Infinity;
    for (const { normal, u, v, offset, relief, proud } of faces) {
      const plain = normal[0] * x + normal[1] * y + normal[2] * z - offset;
      if (plain + proud > value) {
        value = Math.max(value, plain - relief(u[0] * x + u[1] * y + u[2] * z, v[0] * x + v[1] * y + v[2] * z));
      }
    }
    return value;
  };
  // The planes close the shape well within this.
  return { ...boxOf(point, size * chunk.reach), distance };
}
