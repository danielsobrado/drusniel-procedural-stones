import type { SprigShape } from '../config/dressingConfig';

/**
 * Small plants and litter one unit long: rooted at the origin, growing along +Z
 * with +Y away from the surface. `rise` runs from 0 at the root to 1 at the tip.
 */
export interface SprigGeometry {
  readonly positions: readonly number[];
  readonly rises: readonly number[];
  /** Card coordinates, zero on shapes without a leaf texture. */
  readonly uvs: readonly number[];
  readonly indices: readonly number[];
  /** Facing of solid shapes that are not round; one direction per point. */
  readonly normals?: readonly number[];
}

class Builder {
  public readonly positions: number[] = [];
  public readonly rises: number[] = [];
  public readonly uvs: number[] = [];
  public readonly indices: number[] = [];
  public normals?: number[];

  public point(x: number, y: number, z: number, rise: number, u = 0, v = 0): number {
    this.positions.push(x, y, z);
    this.uvs.push(u, v);
    this.rises.push(rise);
    return this.rises.length - 1;
  }

  public face(...corners: readonly number[]): void {
    for (let corner = 2; corner < corners.length; corner += 1) {
      this.indices.push(corners[0], corners[corner - 1], corners[corner]);
    }
  }
}

/** Deterministic spread of one number, enough to vary hand-sized shapes. */
function vary(index: number, salt: number): number {
  const value = Math.sin(index * 12.9898 + salt * 78.233) * 43758.5453;
  return value - Math.floor(value);
}

/** One curved card, turned about the root by `angle`. */
function card(
  build: Builder,
  segments: number,
  { width, arch, droop, angle = 0, size = 1, cup = 0, run = 1 }: {
    readonly width: number;
    readonly arch: number;
    readonly droop: number;
    readonly angle?: number;
    readonly size?: number;
    /** How far the middle sinks below the edges. */
    readonly cup?: number;
    /** How far it reaches out from the root. */
    readonly run?: number;
  }
): void {
  let previous: number[] = [];
  for (let step = 0; step <= segments; step += 1) {
    const t = step / segments;
    const row = [-1, 1].map((side) => {
      const x = side * width * size;
      const z = t * size * run;
      return build.point(
        x * Math.cos(angle) + z * Math.sin(angle),
        (arch * t - droop * t * t) * size + cup * size * side * (t - 0.5),
        z * Math.cos(angle) - x * Math.sin(angle),
        t,
        (side + 1) / 2,
        t
      );
    });
    if (step > 0) {
      build.face(previous[0], previous[1], row[1], row[0]);
    }
    previous = row;
  }
}

function frond(): Builder {
  const build = new Builder();
  card(build, 1, { width: 0.44, arch: 0.5, droop: 0.45, cup: 0.22 });
  return build;
}

/** A clump of bending blades fanned round the root. */
function blades(count: number, thickness = 1): Builder {
  const build = new Builder();
  for (let blade = 0; blade < count; blade += 1) {
    const angle = (blade / count) * Math.PI * 2 + vary(blade, 1) * 1.4;
    const lean = 0.2 + vary(blade, 2) * 0.6;
    const height = 0.55 + vary(blade, 3) * 0.45;
    const width = (0.024 + vary(blade, 4) * 0.018) * thickness;
    const [dx, dz] = [Math.sin(angle), Math.cos(angle)];
    const root = 0.13 * vary(blade, 5);
    const across = (t: number, half: number, side: number): number => {
      const out = root + lean * height * t * t;
      return build.point(
        dx * out + dz * half * side,
        height * t * (1 - 0.18 * lean * t),
        dz * out - dx * half * side,
        t
      );
    };
    const [a, b] = [across(0, width, -1), across(0, width, 1)];
    const [c, d] = [across(0.55, width * 0.8, -1), across(0.55, width * 0.8, 1)];
    build.face(a, b, d, c);
    build.face(c, d, across(1, 0, 1));
  }
  return build;
}

/** Overlapping fronds that lean the same way, the upper ones lying over the lower. */
function tuft(): Builder {
  const build = new Builder();
  const fronds = 5;
  for (let index = 0; index < fronds; index += 1) {
    const share = index / (fronds - 1);
    const start = build.rises.length;
    card(build, 1, {
      width: 0.3,
      arch: 0.35 + 0.35 * vary(index, 12),
      droop: 0.35,
      angle: (share - 0.5) * 1.9 + (vary(index, 13) - 0.5) * 0.5,
      size: 0.65 + 0.4 * vary(index, 14),
      cup: 0.2
    });
    for (let point = start; point < build.rises.length; point += 1) {
      build.positions[point * 3 + 1] += 0.09 * (index % 3);
      build.positions[point * 3 + 2] -= 0.16 * (index % 3);
    }
  }
  return build;
}

/** Arching cards springing from one crown. */
function crown(cards: number, width: number, arch: number, droop: number, run = 1): Builder {
  const build = new Builder();
  for (let index = 0; index < cards; index += 1) {
    card(build, 3, {
      width,
      arch: arch * (0.75 + 0.5 * vary(index, 11)),
      droop,
      run,
      angle: (index / cards) * Math.PI * 2 + vary(index, 9) * 0.9,
      size: 0.7 + vary(index, 10) * 0.4
    });
  }
  return build;
}

/** A dry leaf cupped along its midrib. */
function leaf(): Builder {
  const build = new Builder();
  const outline = [0, 0.24, 0.32, 0.22, 0];
  const spine = outline.map((_, step) => {
    const t = step / (outline.length - 1);
    return build.point(0, 0.03 + 0.12 * t * t, t, 0.45);
  });
  for (const side of [-1, 1]) {
    const edge = outline.map((half, step) =>
      build.point(side * half, 0.05 + half * 0.55, step / (outline.length - 1), 0.95)
    );
    for (let step = 1; step < outline.length; step += 1) {
      build.face(spine[step - 1], spine[step], edge[step], edge[step - 1]);
    }
  }
  return build;
}

function twig(): Builder {
  const build = new Builder();
  const limb = (x0: number, z0: number, x1: number, z1: number, half: number): void => {
    const rings = [
      [x0, z0, half],
      [x1, z1, half * 0.5]
    ].map(([x, z, r]) => [
      build.point(x - r, 0.02, z, 0.45),
      build.point(x, 0.02 + r * 1.8, z, 1),
      build.point(x + r, 0.02, z, 0.6)
    ]);
    build.face(rings[0][0], rings[0][1], rings[1][1], rings[1][0]);
    build.face(rings[0][1], rings[0][2], rings[1][2], rings[1][1]);
  };
  limb(0, 0, 0.05, 0.55, 0.018);
  limb(0.05, 0.55, -0.02, 1, 0.012);
  limb(0.03, 0.4, 0.24, 0.72, 0.009);
  return build;
}

/** A knocked-about octahedron split once; its corners double as its normals. */
function pebble(): Builder {
  const build = new Builder();
  const corners = [
    [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]
  ];
  const faces = [
    [2, 4, 0], [2, 0, 5], [2, 5, 1], [2, 1, 4], [3, 0, 4], [3, 5, 0], [3, 1, 5], [3, 4, 1]
  ];
  const made = new Map<string, number>();
  const place = (x: number, y: number, z: number): number => {
    const key = `${x},${y},${z}`;
    const known = made.get(key);
    if (known !== undefined) {
      return known;
    }
    const length = Math.hypot(x, y, z);
    const bump = 0.4 + vary(made.size, 21) * 0.14;
    const index = build.point(
      (x / length) * bump,
      (y / length) * bump * 0.68 + 0.12,
      (z / length) * bump * 0.82,
      0.55 + 0.45 * Math.max(0, y / length)
    );
    made.set(key, index);
    return index;
  };
  for (const face of faces) {
    const [a, b, c] = face.map((corner) => corners[corner]);
    const middle = (p: number[], q: number[]): number =>
      place((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2);
    const [pa, pb, pc] = [a, b, c].map(([x, y, z]) => place(x, y, z));
    const [ab, bc, ca] = [middle(a, b), middle(b, c), middle(c, a)];
    build.face(pa, ab, ca);
    build.face(ab, pb, bc);
    build.face(ca, bc, pc);
    build.face(ab, bc, ca);
  }
  return build;
}

/** Ribbed columns of several heights rising from one root. */
function cactus(): Builder {
  const build = new Builder();
  const normals: number[] = [];
  const columns = 5;
  const ribs = 7;
  const rings = [0, 0.3, 0.62, 0.86, 0.96, 1];
  const girth = [0.8, 1, 1.02, 0.86, 0.5, 0];
  for (let column = 0; column < columns; column += 1) {
    const angle = column * 2.4 + vary(column, 31);
    const away = column === 0 ? 0 : 0.1 + 0.09 * vary(column, 32);
    const height = column === 0 ? 1 : 0.4 + 0.45 * vary(column, 33);
    const radius = 0.05 + 0.014 * vary(column, 34);
    let previous: number[] = [];
    rings.forEach((level, ring) => {
      const lean = away * (1 + 0.3 * level);
      const points = Array.from({ length: ribs * 2 }, (_, side) => {
        const turn = (side / (ribs * 2)) * Math.PI * 2;
        const edge = side % 2 === 0;
        const reach = radius * girth[ring] * (edge ? 1 : 0.72);
        const up = level > 0.8 ? (level - 0.8) * 5 : 0;
        normals.push(Math.cos(turn), up, Math.sin(turn));
        return build.point(
          Math.cos(angle) * lean + Math.cos(turn) * reach,
          level * height,
          Math.sin(angle) * lean + Math.sin(turn) * reach,
          (edge ? 0.95 : 0.35) * (0.55 + 0.45 * level)
        );
      });
      points.forEach((point, side) => {
        const next = (side + 1) % points.length;
        if (previous.length > 0) {
          build.face(previous[side], point, points[next], previous[next]);
        }
      });
      previous = points;
    });
  }
  build.normals = normals;
  return build;
}

/** Cards standing across each other, for a drawn patch of grass. */
function sward(): Builder {
  const build = new Builder();
  const cards = 3;
  for (let index = 0; index < cards; index += 1) {
    const angle = (index / cards) * Math.PI + 0.5 * vary(index, 61);
    const [dx, dz] = [Math.cos(angle), Math.sin(angle)];
    const lean = (vary(index, 62) - 0.5) * 0.5;
    const out = (vary(index, 63) - 0.5) * 0.3;
    const at = (across: number, up: number): number =>
      build.point(
        dx * across * 0.62 - dz * (out + lean * up),
        up,
        dz * across * 0.62 + dx * (out + lean * up),
        up,
        (across + 1) / 2,
        up
      );
    build.face(at(-1, 0), at(1, 0), at(1, 1), at(-1, 1));
  }
  return build;
}

interface FlakeShape {
  readonly sides: number;
  readonly thickness: readonly [number, number];
  /** Least and most size of the top against the outline. */
  readonly top: readonly [number, number];
  /** How uneven the outline is. */
  readonly ragged: number;
  readonly salt: number;
}

/** A piece of stone with a broken outline. */
function flake({ sides, thickness: [thin, thick], top: [narrow, wide], ragged, salt }: FlakeShape): Builder {
  const build = new Builder();
  const normals: number[] = [];
  const corners = Array.from({ length: sides }, (_, side) => {
    const turn = ((side + 0.5 * vary(side, salt)) / sides) * Math.PI * 2;
    const reach = 0.36 + ragged * vary(side, salt + 1);
    return [Math.cos(turn) * reach, Math.sin(turn) * reach * 0.8] as const;
  });
  const place = ([x, z]: readonly [number, number], y: number, rise: number, facing: readonly number[]): number => {
    normals.push(...facing);
    return build.point(x, y, z, rise);
  };
  const thickness = (side: number): number => thin + (thick - thin) * vary(side, salt + 2);
  const inner = (side: number): readonly [number, number] => {
    const share = narrow + (wide - narrow) * vary(side, salt + 3);
    return [corners[side][0] * share, corners[side][1] * share];
  };
  build.face(...corners.map((_, side) => place(inner(side), thickness(side), 0.95, [0, 1, 0])).reverse());
  corners.forEach((corner, side) => {
    const next = (side + 1) % sides;
    const across = [corner[1] - corners[next][1], corners[next][0] - corner[0]];
    const outward = across[0] * corner[0] + across[1] * corner[1] > 0 ? 1 : -1;
    const length = Math.hypot(...across) * outward;
    const facing = [across[0] / length, 0.35, across[1] / length];
    build.face(
      place(corner, -0.08, 0.3, facing),
      place(inner(side), thickness(side), 0.8, facing),
      place(inner(next), thickness(next), 0.8, facing),
      place(corners[next], -0.08, 0.3, facing)
    );
  });
  build.normals = normals;
  return build;
}

/** Whorls of drooping boughs round a trunk; each bough is a card folded along its spine. */
function conifer(whorls: number, boughs: number, segments: number, slim = whorls < 9 ? 1.35 : 1): Builder {
  const build = new Builder();
  const normals: number[] = [];
  const place = (x: number, y: number, z: number, rise: number, u: number, v: number): number => {
    const out = Math.hypot(x, z) || 1;
    normals.push(x / out, 0.75, z / out);
    return build.point(x, y, z, rise, u, v);
  };
  const sides = 5;
  const ring = Array.from({ length: sides }, (_, side) => {
    const turn = (side / sides) * Math.PI * 2;
    return place(Math.cos(turn) * 0.017, 0, Math.sin(turn) * 0.017, 0.35, 0.5, 0.01);
  });
  const tip = place(0, 0.95, 0, 0.35, 0.5, 0.01);
  ring.forEach((point, side) => build.face(point, tip, ring[(side + 1) % sides]));

  for (let whorl = 0; whorl < whorls; whorl += 1) {
    const level = whorl / (whorls - 1);
    const height = 0.13 + 0.84 * level ** 0.92;
    const count = Math.max(3, Math.round(boughs * (1 - 0.45 * level)));
    for (let bough = 0; bough < count; bough += 1) {
      const salt = whorl * 13 + bough;
      const angle = ((bough + 0.8 * vary(salt, 91)) / count + whorl * 0.38) * Math.PI * 2;
      const length = (0.03 + 0.2 * (1 - level) ** 0.8) * (0.72 + 0.5 * vary(salt, 92));
      const half = (length * 0.46 + 0.014) * slim;
      const lift = -0.15 + 0.6 * level;
      const droop = 0.62 + 0.35 * vary(salt, 93);
      const root = height + (vary(salt, 94) - 0.5) * 0.03;
      const [dx, dz] = [Math.sin(angle), Math.cos(angle)];
      let previous: number[] = [];
      for (let step = 0; step <= segments; step += 1) {
        const t = step / segments;
        const spine = root + length * (lift * t - droop * t * t);
        const row = [-1, 0, 1].map((side) =>
          place(
            dx * length * t + dz * half * side,
            spine - Math.abs(side) * half * 0.6,
            dz * length * t - dx * half * side,
            (0.3 + 0.7 * t) * (0.7 + 0.3 * level),
            (side + 1) / 2,
            t
          )
        );
        if (step > 0) {
          build.face(row[0], row[1], previous[1], previous[0]);
          build.face(row[1], row[2], previous[2], previous[1]);
        }
        previous = row;
      }
    }
  }
  build.normals = normals;
  return build;
}

const SHAPES: Record<SprigShape, () => SprigGeometry> = {
  blades: () => blades(4),
  frond,
  tuft,
  fern: () => crown(6, 0.19, 1.05, 0.8),
  spray: () => crown(4, 0.36, 1.5, 0.7),
  leaf,
  twig,
  pebble,
  straw: () => blades(15, 0.55),
  scrub: () => crown(9, 0.3, 1.5, 0.55),
  thicket: () => crown(9, 0.62, 1.05, 0.3, 0.75),
  snag: () => crown(5, 0.5, 1.75, 0.2, 0.45),
  cactus,
  slab: () => flake({ sides: 7, thickness: [0.13, 0.19], top: [0.9, 0.9], ragged: 0.2, salt: 41 }),
  block: () => flake({ sides: 6, thickness: [0.22, 0.6], top: [0.4, 0.95], ragged: 0.32, salt: 71 }),
  sward,
  plume: () => crown(6, 0.13, 1.45, 0.45, 0.5),
  fir: () => conifer(15, 8, 2),
  farFir: () => conifer(8, 6, 1),
  nearFir: () => conifer(14, 7, 4, 1.05)
};

export function sprigGeometry(shape: SprigShape): SprigGeometry {
  return SHAPES[shape]();
}
