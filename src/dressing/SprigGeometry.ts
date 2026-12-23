import type { SprigShape } from '../config/dressingConfig';

/**
 * Small plants and litter one unit long: rooted at the origin, growing along +Z
 * with +Y away from the surface. `rise` runs from 0 at the root to 1 at the tip.
 */
export interface SprigGeometry {
  readonly positions: readonly number[];
  readonly rises: readonly number[];
  readonly indices: readonly number[];
}

class Builder {
  public readonly positions: number[] = [];
  public readonly rises: number[] = [];
  public readonly indices: number[] = [];

  public point(x: number, y: number, z: number, rise: number): number {
    this.positions.push(x, y, z);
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

/** Feather with leaflets on both sides, arching up and over. */
function feather(pairs: number, width: number, arch: number, droop: number): Builder {
  const build = new Builder();
  const spine = (t: number): [number, number] => [arch * t - droop * t * t, t];
  for (let pair = 0; pair < pairs; pair += 1) {
    const from = pair / pairs;
    const to = (pair + 0.75) / pairs;
    const [y0, z0] = spine(from);
    const [y1, z1] = spine(to);
    const reach = width * Math.sin(Math.PI * (0.25 + 0.75 * from)) + 0.03;
    for (const side of [-1, 1]) {
      const root = build.point(0, y0, z0, from * 0.7);
      const end = build.point(0, y1, z1, to * 0.8);
      const tip = build.point(side * reach, y1 - 0.05 + 0.04 * side, z1 + 0.5 / pairs, 0.55 + 0.45 * to);
      build.face(root, end, tip);
    }
  }
  const [yEnd, zEnd] = spine((pairs - 0.6) / pairs);
  const [yTip, zTip] = spine(1.06);
  build.face(
    build.point(-0.045, yEnd, zEnd, 0.8),
    build.point(0.045, yEnd, zEnd, 0.8),
    build.point(0, yTip, zTip, 1)
  );
  return build;
}

/** A clump of bending blades fanned round the root. */
function blades(count: number): Builder {
  const build = new Builder();
  for (let blade = 0; blade < count; blade += 1) {
    const angle = (blade / count) * Math.PI * 2 + vary(blade, 1) * 1.4;
    const lean = 0.2 + vary(blade, 2) * 0.6;
    const height = 0.55 + vary(blade, 3) * 0.45;
    const width = 0.022 + vary(blade, 4) * 0.016;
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

/** Three feathers springing from one crown. */
function fern(): Builder {
  const build = new Builder();
  for (let frond = 0; frond < 5; frond += 1) {
    const angle = frond * 1.26 + vary(frond, 9) * 0.8;
    const size = 0.75 + vary(frond, 10) * 0.35;
    const part = feather(14, 0.15, 1.15, 0.85);
    const start = build.rises.length;
    for (let index = 0; index < part.rises.length; index += 1) {
      const [x, y, z] = part.positions.slice(index * 3, index * 3 + 3).map((value) => value * size);
      build.point(
        x * Math.cos(angle) + z * Math.sin(angle),
        y,
        z * Math.cos(angle) - x * Math.sin(angle),
        part.rises[index]
      );
    }
    build.indices.push(...part.indices.map((index) => index + start));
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

const SHAPES: Record<SprigShape, () => SprigGeometry> = {
  blades: () => blades(7),
  frond: () => feather(4, 0.34, 0.75, 0.55),
  fern,
  leaf,
  twig,
  pebble
};

export function sprigGeometry(shape: SprigShape): SprigGeometry {
  return SHAPES[shape]();
}
