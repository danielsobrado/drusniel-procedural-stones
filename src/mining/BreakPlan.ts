import type { BreakStyle, RockMaterial } from '../config/materialConfig';
import { StoneRandom } from '../world/stones/StoneRandom';
import { CutChoice, type Cut } from './CutChoice';
import { faceRelief, swell, type Relief } from './FaceRelief';
import { frameOf, type Break, type Lump, type Rubble, type Vector } from './Rubble';

/** What the breaks of one rock line up with. */
export interface Grain {
  readonly along: Vector;
  readonly up: Vector;
  readonly across: Vector;
}

export interface BreakSettings {
  readonly material: RockMaterial;
  readonly style: BreakStyle;
  readonly grain: Grain;
  /** Where the rock was hit, and along which direction. */
  readonly impact: Vector;
  readonly direction: Vector;
  /** Distance between the vertices of fresh faces. */
  readonly spacing: number;
  readonly seed: number;
}

const RADIAN = Math.PI / 180;
const HEXAGON = Math.sqrt(3);

export const dot = (a: Vector, b: Vector): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const minus = (a: Vector, b: Vector): Vector => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

export function unit([x, y, z]: Vector, fallback: Vector = [0, 1, 0]): Vector {
  const length = Math.sqrt(x * x + y * y + z * z);
  return length > 1e-9 ? [x / length, y / length, z / length] : fallback;
}

/** Turn a direction by up to `most` degrees. */
function lean(direction: Vector, most: number, random: StoneRandom): Vector {
  const [u, v] = frameOf(direction);
  const reach = Math.tan(most * RADIAN);
  const [a, b] = [random.signed(reach), random.signed(reach)];
  return unit([0, 1, 2].map((axis) => direction[axis] + u[axis] * a + v[axis] * b) as unknown as Vector);
}

/** Axes with `second` as given and the first as close to `first` as that allows. */
function axes(first: Vector, second: Vector): Grain {
  const share = dot(first, second);
  const along = unit([first[0] - second[0] * share, first[1] - second[1] * share, first[2] - second[2] * share], frameOf(second)[0]);
  const across: Vector = [
    along[1] * second[2] - along[2] * second[1],
    along[2] * second[0] - along[0] * second[2],
    along[0] * second[1] - along[1] * second[0]
  ];
  return { along, up: second, across };
}

/**
 * Grain of a rock with a joint set at an azimuth. Its level joints dip towards whoever struck it:
 * a rock is worked from the side that its blocks can slide out of.
 */
export function rockGrain(azimuth: number, style: BreakStyle, blow: Vector, random: StoneRandom): Grain {
  const { along, dip } = style;
  const [x, , z] = unit([blow[0], 0, blow[2]], [Math.cos(azimuth), 0, Math.sin(azimuth)]);
  const slope = Math.tan(dip * random.range(0.75, 1.25) * RADIAN);
  const up = unit([-x * slope, 1, -z * slope]);
  return axes([Math.cos(azimuth), 0, Math.sin(azimuth)], along === 'grid' ? up : lean(up, 5, random));
}

/** Axes that the next break of a lump may be square to. */
function localGrain(lump: Lump, { style, grain, impact, direction }: BreakSettings, random: StoneRandom): Grain {
  if (style.along === 'impact') {
    // Radial breaks run along the way out from the blow, shells lie across it.
    const out = unit(minus(lump.center, impact), direction);
    const { along, up, across } = axes(grain.up, unit([out[0] + direction[0], out[1] + direction[1], out[2] + direction[2]], direction));
    return { along, up: across, across: up };
  }
  if (style.along === 'none') {
    return axes(unit([random.signed(1), random.signed(0.4), random.signed(1)], grain.along), lean(grain.up, style.lean, random));
  }
  return grain;
}

function relief(settings: BreakSettings, normal: Vector, size: number, center: readonly [number, number], tag: number, share: number): Relief {
  const { material, style, spacing, seed, grain } = settings;
  const [, v] = frameOf(normal);
  return faceRelief({
    size,
    depth: material.rough * size * share,
    style: share === 1 ? style : { ...style, flatness: 1 - (1 - style.flatness) * share, bowl: style.bowl * share },
    climb: Math.abs(dot(v, grain.up)) ** 2,
    center,
    seed: seed + tag * 104729,
    finest: spacing
  });
}

/** Breaks a lump could take, best first; later ones are for when the first cannot be made. */
export function planBreaks(rubble: Rubble, lump: Lump, settings: BreakSettings, depth: number, tag: number, least: number, attempts: number): Break[] {
  const { style, material, impact, spacing, seed } = settings;
  const random = StoneRandom.fromSeed(seed).fork(`break-${tag}`);
  const normals = Array.from({ length: style.tries }).flatMap(() => {
    const grain = localGrain(lump, settings, random);
    return [grain.along, grain.up, grain.across].map((axis) => (style.lean > 0 ? lean(axis, style.lean, random) : axis));
  });
  // From halves to small corners, the more so the less even the material breaks.
  const share = 0.5 - random.range(0, 0.08 + 0.42 * material.vary);
  const cuts = new CutChoice(rubble, lump).best(normals, { stretch: style.stretch, share, least }, () => random.range(0.94, 1.06));
  if (depth < 2 && style.along === 'impact') {
    // Glassy rock splits from the very point it was struck at.
    const through = (normal: Vector, offset: number): number => Math.abs(dot(impact, normal) - offset) / Math.cbrt(lump.volume);
    cuts.sort((a, b) => a.cost + through(a.normal, a.offset) - b.cost - through(b.normal, b.offset));
  }
  const size = Math.cbrt(lump.volume);
  const chosen: Cut[] = [];
  for (const cut of cuts) {
    if (chosen.length === attempts) {
      break;
    }
    if (chosen.every((other) => dot(other.normal, cut.normal) < 0.98 || Math.abs(other.offset - cut.offset) > size * 0.12)) {
      chosen.push(cut);
    }
  }
  return chosen.map(({ normal, offset }, attempt) => {
    const [u, v] = frameOf(normal);
    const shape = relief(settings, normal, size, [dot(impact, u), dot(impact, v)], tag, attempt < 2 ? 1 : attempt < 4 ? 0.35 : 0);
    const middle = shape(dot(lump.center, u), dot(lump.center, v));
    return { u, v, normal, offset: offset - middle, relief: shape, spacing, tag };
  });
}

/** A break that takes the thin tip off a lump. */
export function planSnap(lump: Lump, settings: BreakSettings, direction: Vector, reach: number, tag: number): Break {
  const normal = lean(direction, Math.max(8, settings.style.lean), StoneRandom.fromSeed(settings.seed).fork(`snap-${tag}`));
  const [u, v] = frameOf(normal);
  const shape = relief(settings, normal, Math.cbrt(lump.volume) * 0.6, [0, 0], tag, 1);
  // Turned about the middle of the lump, the plane still passes where the tip starts.
  const offset = dot(lump.center, normal) + reach - dot(lump.center, direction);
  return { u, v, normal, offset: offset - shape(dot(lump.center, u), dot(lump.center, v)), relief: shape, spacing: settings.spacing * 0.8, tag };
}

/**
 * Six-sided columns as a tree of breaks: zigzag walls that run across the rock,
 * then a short wall from each fold to the fold across the row.
 */
export function columnWalls(settings: BreakSettings, radius: number, reach: number, center: Vector): { readonly rows: Break[]; readonly links: (row: number) => Break[] } {
  const { grain, spacing, seed } = settings;
  const { along, up, across } = grain;
  const pitch = HEXAGON * radius;
  const [middleU, middleRow] = [dot(center, along), dot(center, across)];
  const count = Math.ceil(reach / (1.5 * radius)) + 1;
  const columns = Math.ceil(reach / pitch) + 2;
  /** Folds of a wall: position along it and height over its middle. */
  const fold = (row: number, index: number): readonly [number, number] => {
    const random = StoneRandom.fromSeed(seed).fork(`fold-${row}-${index}`);
    const peak = ((index + row) & 1) === 0 ? 1 : -1;
    return [
      middleU + (index * 0.5 + random.signed(0.13)) * pitch,
      middleRow + (row + 0.5) * 1.5 * radius + (peak * 0.25 + random.signed(0.13)) * radius
    ];
  };
  // Right-handed: along, up, and the side that faces lower rows.
  const facing: Vector = [
    along[1] * up[2] - along[2] * up[1],
    along[2] * up[0] - along[0] * up[2],
    along[0] * up[1] - along[1] * up[0]
  ];
  const side = Math.sign(dot(facing, across)) || 1;
  const rows: Break[] = [];
  for (let row = -count; row <= count; row += 1) {
    const folds = Array.from({ length: columns * 4 + 1 }, (_, index) => fold(row, index - columns * 2));
    const rough = relief(settings, facing, radius * 1.6, [0, 0], row + 401, 0.6);
    rows.push({
      u: along,
      v: up,
      normal: facing,
      offset: 0,
      spacing,
      tag: 0,
      relief: (x, y) => {
        const bend = x + swell(y / (radius * 3), row, seed) * radius * 0.08;
        let index = Math.min(folds.length - 2, Math.max(0, Math.floor(((bend - middleU) / pitch) * 2) + columns * 2));
        while (index > 0 && folds[index][0] > bend) {
          index -= 1;
        }
        while (index < folds.length - 2 && folds[index + 1][0] < bend) {
          index += 1;
        }
        const [[fromX, fromY], [toX, toY]] = [folds[index], folds[index + 1]];
        return side * (fromY + ((toY - fromY) * (bend - fromX)) / (toX - fromX)) + rough(x, y);
      }
    });
  }
  const links = (row: number): Break[] => {
    const walls: Break[] = [];
    for (let index = -columns * 2; index <= columns * 2; index += 1) {
      // Rows meet where the wall above folds down and the wall below folds up.
      if (((index + row) & 1) === 0) {
        continue;
      }
      const [high, low] = [fold(row, index), fold(row - 1, index)];
      const line: Vector = [0, 1, 2].map((axis) => along[axis] * (high[0] - low[0]) + across[axis] * (high[1] - low[1])) as unknown as Vector;
      const normal = unit([line[1] * up[2] - line[2] * up[1], line[2] * up[0] - line[0] * up[2], line[0] * up[1] - line[1] * up[0]]);
      const [u, v] = frameOf(normal);
      const spot: Vector = [0, 1, 2].map((axis) => along[axis] * high[0] + across[axis] * high[1]) as unknown as Vector;
      walls.push({ u, v, normal, offset: dot(spot, normal), relief: relief(settings, normal, radius * 1.6, [0, 0], row * 97 + index, 0.6), spacing, tag: 0 });
    }
    return walls;
  };
  return { rows, links };
}
