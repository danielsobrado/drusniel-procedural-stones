import * as THREE from 'three';
import type { SprigShape } from '../config/dressingConfig';

const WIDTH = 128;
const HEIGHT = 256;
/** Softness of an outline in card widths; keeps shapes intact in small mips. */
const SOFTNESS = 0.03;

/** A tapering stroke across a card that spans x from -1 to 1 and y from 0 to 1. */
interface Stroke {
  readonly from: readonly [number, number];
  readonly to: readonly [number, number];
  readonly width: readonly [number, number];
  /** Notches along the stroke, and how deep they cut. */
  readonly teeth: number;
  readonly notch: number;
  readonly light: readonly [number, number];
}

function vary(index: number, salt: number): number {
  const value = Math.sin(index * 41.17 + salt * 17.71) * 24634.6345;
  return value - Math.floor(value);
}

function pinnate(
  pairs: number,
  lean: number,
  reach: (t: number) => number,
  width: readonly [number, number],
  teeth: number,
  notch: number
): Stroke[] {
  const strokes: Stroke[] = [
    { from: [0, 0], to: [0, 0.98], width: [0.03, 0.012], teeth: 1, notch: 0, light: [0.5, 1] }
  ];
  for (let index = 0; index < pairs * 2; index += 1) {
    const side = index % 2 === 0 ? 1 : -1;
    const t = 0.04 + ((index + vary(index, 1) * 0.7) / (pairs * 2)) * 0.92;
    const length = reach(t) * (0.85 + vary(index, 2) * 0.25);
    strokes.push({
      from: [0, t],
      to: [side * length, t + lean * length],
      width,
      teeth,
      notch,
      light: [0.45 + 0.2 * vary(index, 3), 0.95 + 0.25 * vary(index, 4)]
    });
  }
  return strokes;
}

/** Oval leaves on a thin stem. */
function leafy(): Stroke[] {
  const strokes: Stroke[] = [
    { from: [0, 0], to: [0.03, 0.9], width: [0.022, 0.012], teeth: 1, notch: 0, light: [0.35, 0.5] }
  ];
  for (let index = 0; index < 8; index += 1) {
    const side = index % 2 === 0 ? 1 : -1;
    const t = 0.14 + (index / 8) * 0.76;
    const length = 0.5 + 0.25 * vary(index, 5);
    strokes.push({
      from: [side * 0.06, t],
      to: [side * length, t + 0.1 * vary(index, 6)],
      width: [0.05, 0.15 + 0.04 * vary(index, 7)],
      teeth: -1,
      notch: 0,
      light: [0.6 + 0.2 * vary(index, 8), 1.05]
    });
  }
  return strokes;
}

const plume = (): Stroke[] =>
    pinnate(7, 0.45, (t) => 0.95 * Math.sin(Math.PI * (0.14 + 0.82 * t)), [0.062, 0.03], 3, 0.35);

/** Dry forking twigs with a scatter of small leaves. */
function brush(): Stroke[] {
  const strokes: Stroke[] = [];
  for (let index = 0; index < 9; index += 1) {
    const foot = 0.06 * index;
    const lean = (vary(index, 51) - 0.5) * 1.5;
    const tip = 0.55 + 0.43 * vary(index, 52);
    strokes.push({
      from: [lean * foot * 0.4, foot],
      to: [lean, tip],
      width: [0.026, 0.012],
      teeth: 1,
      notch: 0,
      light: [0.35, 0.7]
    });
    for (let leaf = 0; leaf < 7; leaf += 1) {
      const along = 0.35 + 0.65 * ((leaf + vary(index * 7 + leaf, 53)) / 7);
      const [x, y] = [lean * along, foot + (tip - foot) * along];
      const side = leaf % 2 === 0 ? 1 : -1;
      strokes.push({
        from: [x, y],
        to: [x + side * (0.09 + 0.06 * vary(leaf, 54)), y + 0.045],
        width: [0.02, 0.04],
        teeth: -1,
        notch: 0,
        light: [0.7, 1.1]
      });
    }
  }
  return strokes;
}

/** A patch of thin blades, bending as they rise. */
function turf(): Stroke[] {
  const strokes: Stroke[] = [];
  const blades = 30;
  for (let index = 0; index < blades; index += 1) {
    const foot = ((index + vary(index, 71)) / blades) * 1.2 - 0.6;
    const lean = foot * 0.45 + (vary(index, 72) - 0.5) * 0.6;
    const tall = (0.3 + 0.67 * vary(index, 73)) * (1 - 0.6 * Math.abs(foot));
    const middle: readonly [number, number] = [foot + lean * 0.3, tall * 0.6];
    const tip: readonly [number, number] = [Math.max(-0.98, Math.min(0.98, foot + lean)), tall];
    const light = 0.5 + 0.55 * vary(index, 74);
    const shared = { teeth: 1, notch: 0 };
    strokes.push(
      { ...shared, from: [foot, 0], to: middle, width: [0.034, 0.03], light: [light * 0.7, light] },
      { ...shared, from: middle, to: tip, width: [0.03, 0.012], light: [light, light * 1.15] }
    );
  }
  return strokes;
}

/** A bare stalk under a drooping, silky head. */
function plumeHead(): Stroke[] {
  const strokes: Stroke[] = [
    { from: [0, 0], to: [0, 0.95], width: [0.05, 0.03], teeth: 1, notch: 0, light: [0.35, 0.8] }
  ];
  for (let index = 0; index < 44; index += 1) {
    const side = index % 2 === 0 ? 1 : -1;
    const along = vary(index, 81);
    const from = 0.5 + along * 0.44;
    const length = Math.sin(Math.PI * (0.12 + 0.8 * along)) * (0.55 + 0.4 * vary(index, 82));
    strokes.push({
      from: [0, from],
      to: [side * length, Math.min(0.99, from + 0.05 + 0.14 * vary(index, 83))],
      width: [0.05, 0.02],
      teeth: 1,
      notch: 0,
      light: [0.75 + 0.2 * vary(index, 84), 1.25]
    });
  }
  return strokes;
}

/** Dense needles on side twigs that sweep towards the tip. */
const needles = (): Stroke[] =>
  pinnate(22, 0.5, (t) => 0.92 * (0.45 + 0.55 * Math.sin(Math.PI * (0.2 + 0.62 * t))) * (1 - 0.55 * t ** 3), [0.05, 0.016], 7, 0.45);

/** Share of snow lying along the spine of a bough, in lumps with a torn edge. */
function snowOnBough(x: number, y: number): number {
  const lumps = 0.12 * Math.sin(y * 21 + 1.3) + 0.08 * Math.sin(y * 47 + x * 3) + 0.05 * Math.sin(x * 23 + y * 31);
  const wide = 0.72 * (0.55 + 0.45 * Math.sin(Math.PI * (0.18 + 0.66 * y))) * (1 - 0.5 * y ** 4);
  return Math.min(1, Math.max(0, (wide + lumps - Math.abs(x)) * 6 + 0.5)) * (y > 0.04 ? 1 : 0);
}

/** Side twigs of a bough seen from close by, from the root of the bough to its tip. */
function twigs(): { readonly from: readonly [number, number]; readonly to: readonly [number, number] }[] {
  const pairs = 13;
  return Array.from({ length: pairs * 2 }, (_, index) => {
    const side = index % 2 === 0 ? 1 : -1;
    const t = 0.05 + ((index + vary(index, 21) * 0.8) / (pairs * 2)) * 0.88;
    const length = 0.86 * (0.4 + 0.6 * Math.sin(Math.PI * (0.2 + 0.6 * t))) * (1 - 0.6 * t ** 3) * (0.7 + 0.35 * vary(index, 22));
    return { from: [0, t], to: [side * length, Math.min(0.97, t + (0.24 + 0.12 * vary(index, 23)) * length)] };
  });
}

/** Single needles that sweep forwards from both sides of every twig. */
function closeNeedles(): Stroke[] {
  const stem = { from: [0, 0], to: [0, 0.97] } as const;
  return [stem, ...twigs()].flatMap(({ from, to }, twig) => {
    const [dx, dy] = [to[0] - from[0], (to[1] - from[1]) * 2];
    const long = Math.hypot(dx, dy);
    const count = Math.round(long * 34);
    const wood: Stroke = { from, to, width: twig === 0 ? [0.022, 0.008] : [0.01, 0.005], teeth: 1, notch: 0, light: [0.3, 0.4] };
    return [wood, ...Array.from({ length: count }, (_, index): Stroke => {
      const t = (index + vary(index + twig * 31, 24)) / count;
      const side = index % 2 === 0 ? 1 : -1;
      const reach = (0.075 + 0.04 * vary(index + twig * 17, 25)) * (1 - 0.35 * t);
      const [x, y] = [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
      const [ax, ay] = [dx / long, dy / long];
      return {
        from: [x, y],
        to: [x + (ax * 0.75 - ay * side) * reach, y + ((ay * 0.75 + ax * side) * reach) / 2],
        width: [0.009, 0.004], teeth: 1, notch: 0,
        light: [0.5, 0.75 + 0.4 * vary(index + twig * 13, 26)]
      };
    })];
  });
}

/** Lumps of snow on the stem and along the twigs of a bough, with gaps between them. */
function clumps(): Stroke[] {
  return [{ from: [0, 0.1], to: [0, 0.9] } as const, ...twigs()].flatMap(({ from, to }, twig) =>
    Array.from({ length: twig === 0 ? 7 : 2 }, (_, index): Stroke => {
      const own = index + twig * 5;
      const [a, b] = [(index + 0.35 * vary(own, 27)) / (twig === 0 ? 7 : 2), 0.16 + 0.12 * vary(own, 28)];
      const at = (t: number): readonly [number, number] => [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t];
      const wide = (twig === 0 ? 0.1 : 0.06) * (0.5 + 0.8 * vary(own, 29));
      return { from: at(a), to: at(Math.min(1, a + b)), width: [wide, wide], teeth: -1, notch: 0, light: [1, 1] };
    })
  );
}

type Twig = Pick<Stroke, 'from' | 'to'> & { readonly rank: number };

/** Bare wood that forks again and again: stems from one foot, each split in two until it is as thin as a twig. */
function forked(stems: number, ranks: number, spread: number, salt: number): Twig[] {
  const grow = (from: readonly [number, number], turn: number, long: number, rank: number, own: number): Twig[] => {
    const to: readonly [number, number] = [
      Math.max(-0.96, Math.min(0.96, from[0] + Math.sin(turn) * long * 1.5)), Math.min(0.98, from[1] + Math.cos(turn) * long)
    ];
    const forks = rank >= ranks ? [] : [-1, 1].flatMap((side) =>
      grow(to, turn * 0.8 + side * (0.18 + 0.4 * vary(own * 2 + side, salt)), long * (0.62 + 0.26 * vary(own, salt + 1)), rank + 1, own * 2 + (side > 0 ? 1 : 0)));
    return [{ from, to, rank }, ...forks];
  };
  return Array.from({ length: stems }, (_, stem) => {
    const share = stems === 1 ? 0 : (stem / (stems - 1)) * 2 - 1;
    return grow([share * 0.12, 0], share * spread + (vary(stem, salt + 2) - 0.5) * 0.3, 0.2 + 0.1 * vary(stem, salt + 3), 0, 64 * (stem + 1));
  }).flat();
}

const thicketWood = (): Twig[] => forked(6, 4, 0.95, 91);
const snagWood = (): Twig[] => forked(2, 5, 0.28, 95);

const wood = (twigs: readonly Twig[], girth: number): Stroke[] => twigs.map(({ from, to, rank }) => {
  const wide = girth * 0.68 ** rank;
  return { from, to, width: [wide, wide * 0.72], teeth: 1, notch: 0, light: [0.45 + rank * 0.08, 0.55 + rank * 0.1] };
});

/** Snow that lies along the upper side of twigs that lean. */
const laden = (twigs: readonly Twig[], girth: number): Stroke[] => twigs.flatMap(({ from, to, rank }, index) => {
  const lean = Math.abs(to[0] - from[0]) / (Math.abs(to[0] - from[0]) + 2 * Math.abs(to[1] - from[1]) + 1e-6);
  if (rank === 0 || lean < 0.22 || vary(index, 99) > 0.72) {
    return [];
  }
  const lift = girth * 0.45;
  return [{ from: [from[0], from[1] + lift], to: [to[0], to[1] + lift], width: [girth * 0.5, girth * 0.9], teeth: -1, notch: 0, light: [1, 1] } satisfies Stroke];
});

/** Shapes whose blue channel holds snow instead of light. */
const SNOWY: ReadonlySet<SprigShape> = new Set(['fir', 'farFir', 'nearFir', 'thicket', 'snag']);

export const holdsSnow = (shape: SprigShape): boolean => SNOWY.has(shape);
/** Shapes that are drawn larger, for a look from close by. */
const FINE: Partial<Record<SprigShape, { readonly scale: number; readonly snow: () => Stroke[] }>> = {
  nearFir: { scale: 4, snow: clumps },
  thicket: { scale: 2, snow: () => laden(thicketWood(), 0.034) },
  snag: { scale: 2, snow: () => laden(snagWood(), 0.04) }
};

const DRAWINGS: Partial<Record<SprigShape, () => Stroke[]>> = {
  frond: plume,
  tuft: plume,
  fern: () =>
    pinnate(19, 0.12, (t) => 0.95 * Math.sin(Math.PI * (0.22 + 0.76 * t)), [0.075, 0.012], 9, 0.5),
  spray: leafy,
  scrub: brush,
  thicket: () => wood(thicketWood(), 0.03),
  snag: () => wood(snagWood(), 0.045),
  sward: turf,
  plume: plumeHead,
  fir: needles,
  farFir: needles,
  nearFir: closeNeedles
};

/** Coverage and brightness of a stroke at a point of the card. */
function coverage(stroke: Stroke, x: number, y: number, softness: number): readonly [number, number] {
  const [ax, ay] = [stroke.from[0], stroke.from[1] * 2];
  const [dx, dy] = [stroke.to[0] - ax, stroke.to[1] * 2 - ay];
  const along = Math.min(1, Math.max(0, ((x - ax) * dx + (y * 2 - ay) * dy) / (dx * dx + dy * dy)));
  const distance = Math.hypot(x - ax - dx * along, y * 2 - ay - dy * along);
  // Negative teeth mark an oval leaf, widest in its middle.
  const half =
    stroke.teeth < 0
      ? Math.max(0.012, stroke.width[1] * Math.sin(Math.PI * along) ** 0.7)
      : (stroke.width[0] + (stroke.width[1] - stroke.width[0]) * along) *
        (1 - stroke.notch * ((along * stroke.teeth) % 1));
  const rib = stroke.teeth < 0 && distance < 0.018 ? 1.25 : 1;
  const edge = 1 - 0.25 * Math.min(1, distance / half);
  return [
    0.5 + (half - distance) / softness,
    (stroke.light[0] + (stroke.light[1] - stroke.light[0]) * along) * edge * rib
  ];
}

/** Coverage and light of strokes over a card; each stroke touches only the points around it. */
function paint(strokes: readonly Stroke[], width: number, height: number): { readonly covers: Float32Array; readonly lights: Float32Array } {
  const covers = new Float32Array(width * height);
  const lights = new Float32Array(width * height).fill(0.6);
  for (const stroke of strokes) {
    const { from, to } = stroke;
    const margin = Math.max(...stroke.width) + SOFTNESS;
    const columns = [Math.min(from[0], to[0]) - margin, Math.max(from[0], to[0]) + margin].map((x) => ((x + 1) / 2) * width);
    const rows = [Math.min(from[1], to[1]) - margin / 2, Math.max(from[1], to[1]) + margin / 2].map((y) => y * height);
    for (let row = Math.max(0, Math.floor(rows[0])); row < Math.min(height, Math.ceil(rows[1])); row += 1) {
      for (let column = Math.max(0, Math.floor(columns[0])); column < Math.min(width, Math.ceil(columns[1])); column += 1) {
        const [cover, shade] = coverage(stroke, ((column + 0.5) / width) * 2 - 1, (row + 0.5) / height, SOFTNESS * (WIDTH / width));
        const point = row * width + column;
        if (cover > covers[point]) {
          covers[point] = cover;
          lights[point] = shade;
        }
      }
    }
  }
  return { covers, lights };
}

function draw(strokes: readonly Stroke[], snowy: boolean, fine?: { readonly scale: number; readonly snow: () => Stroke[] }): THREE.DataTexture {
  const [width, height] = [WIDTH * (fine?.scale ?? 1), HEIGHT * (fine?.scale ?? 1)];
  const data = new Uint8Array(width * height * 4);
  const { covers, lights } = paint(strokes, width, height);
  const lying = fine && paint(fine.snow(), width, height);
  covers.forEach((cover, point) => {
    const offset = point * 4;
    let alpha = cover;
    data.fill(Math.min(255, lights[point] * 200), offset, offset + 3);
    if (snowy) {
      const snow = lying === undefined
        ? snowOnBough((((point % width) + 0.5) / width) * 2 - 1, (Math.floor(point / width) + 0.5) / height)
        : Math.min(1, Math.max(0, lying.covers[point])) * Math.min(1, 0.62 + 0.38 * (4 * lying.lights[point] - 3));
      data[offset + 2] = snow * 255;
      alpha = Math.max(alpha, snow);
    }
    data[offset + 3] = Math.min(1, Math.max(0, alpha)) * 255;
  });
  const texture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

const drawn = new Map<SprigShape, THREE.DataTexture>();

/** Share of snow that shows where a picture holds so much of it, as the shader of the stage has it. */
export function lyingSnow(held: number, snow: number): number {
  const t = Math.min(1, Math.max(0, (held - 1 + snow) / 0.25));
  return snow <= 0 ? 0 : t * t * (3 - 2 * t);
}

/** Leaf outline of a shape drawn on cards; undefined for solid shapes. */
export function sprigTexture(shape: SprigShape): THREE.DataTexture | undefined {
  const drawing = DRAWINGS[shape];
  if (drawing === undefined) {
    return undefined;
  }
  let texture = drawn.get(shape);
  if (texture === undefined) {
    texture = draw(drawing(), SNOWY.has(shape), FINE[shape]);
    drawn.set(shape, texture);
  }
  return texture;
}
