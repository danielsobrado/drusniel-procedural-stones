import { CARVING_CONFIG, type CarveKind } from '../../../config/carvingConfig';
import { StoneRandom } from '../StoneRandom';
import { carveAt, type Carve, type CarvePoint } from './Carve';

export interface RockHit {
  readonly point: CarvePoint;
  /** Direction out of the rock. */
  readonly normal: CarvePoint;
}

/** The rock as rays find it. */
export interface ScannedRock {
  readonly radius: number;
  readonly height: number;
  /** Angle about the vertical axis from +z at which the viewer stands; places on that side come first. */
  readonly facing: number;
  /** Every surface between two places, nearest first. */
  cast(from: CarvePoint, to: CarvePoint): readonly RockHit[];
}

const DEGREE = 180 / Math.PI;
/** Rays start and end this many radii from the middle, short of far scenery. */
const OUTSIDE = 1.15;
/** How far to either side of the viewer places still count as seen, in radians. */
const SEEN = 1.2;
/** Least horizontal share of a face that tells which way it looks. */
const FACING = 0.25;

interface Face extends RockHit {
  /** Angle of the ray round the rock. */
  readonly angle: number;
  /** Metres of rock behind it: up to the first gap, and up to where the ray comes out for good. */
  readonly solid: number;
  readonly thick: number;
}

function faceAt({ radius, cast }: ScannedRock, angle: number, y: number): Face | undefined {
  const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
  const reach = radius * OUTSIDE;
  const hits = cast([sin * reach, y, cos * reach], [-sin * reach, y, -cos * reach]);
  const [first, last] = [hits[0], hits[hits.length - 1]];
  const depthOf = ({ point }: RockHit): number => Math.hypot(point[0] - first.point[0], point[2] - first.point[2]);
  return first && { ...first, angle, solid: depthOf(hits[1] ?? first), thick: depthOf(last) };
}

/** Direction into the rock behind a face, in degrees about the vertical axis. */
function yawInto({ normal: [nx, , nz], angle }: Face): number {
  return Math.hypot(nx, nz) < FACING ? (angle + Math.PI) * DEGREE : Math.atan2(-nx, -nz) * DEGREE;
}

/** Straight through along the ray, so that the way out is where the ray found it. */
const yawAlong = ({ angle }: Face): number => (angle + Math.PI) * DEGREE;

/** Ledges that rise from a place at the foot, each within a jump of the one before. */
function climbFrom(rock: ScannedRock, start: number, round: 1 | -1): Carve[] {
  const { suggest: { climb: { rise, headroom, width, depth, most, inset, step: [near, far], behind }, top, rays } } = CARVING_CONFIG;
  const carves: Carve[] = [];
  let angle = start;
  for (let floor = rise; floor < rock.height * top && carves.length < most; floor += rise) {
    const before = carves.at(-1)?.at;
    const faces = (before === undefined ? [0] : Array.from({ length: Math.ceil(rays / 3) }, (_, turn) => (round * (turn + 1) * Math.PI * 2) / rays))
      .map((turn) => faceAt(rock, angle + turn, floor + inset))
      .filter((face) => {
        if (face === undefined || face.solid < depth + behind) {
          return false;
        }
        const away = ([x, , z]: CarvePoint): number => Math.hypot(face.point[0] - x, face.point[2] - z);
        // Room over a lower ledge would take the floor from under one that stands too near to it.
        const clear = carves.every(({ at }) => floor - at[1] >= headroom || away(at) >= near);
        return clear && (before === undefined || away(before) <= far);
      });
    const [face] = faces;
    if (face === undefined) {
      break;
    }
    carves.push(carveAt('ledge', [face.point[0], floor, face.point[2]], yawInto(face), { width, height: headroom, depth }));
    angle = face.angle;
  }
  return carves;
}

/** The way up that comes highest; one that the viewer can see beats a somewhat higher one behind the rock. */
function climb(rock: ScannedRock, turn: number): Carve[] {
  const { starts, seen } = CARVING_CONFIG.suggest.climb;
  const ways = Array.from({ length: starts }, (_, start) => turn + (start / starts - 0.5) * Math.PI * 2).flatMap((away) =>
    ([1, -1] as const).map((round) => {
      const way = climbFrom(rock, rock.facing + away, round);
      return { way, worth: way.length * (Math.abs(away) < SEEN ? seen : 1) };
    })
  );
  return ways.reduce((best, other) => (other.worth > best.worth ? other : best)).way;
}

function cracks(rock: ScannedRock, random: StoneRandom): Carve[] {
  const { suggest: { crack: { count, apart }, rays }, kinds } = CARVING_CONFIG;
  const { width, depth } = kinds.crack.start;
  const carves: Carve[] = [];
  for (let attempt = 0; attempt < rays && carves.length < count; attempt += 1) {
    const face = faceAt(rock, rock.facing + random.signed(SEEN), rock.height * random.range(0.35, 0.65));
    if (face !== undefined && carves.every(({ at }) => Math.hypot(at[0] - face.point[0], at[2] - face.point[2]) > apart)) {
      carves.push(carveAt('crack', face.point, yawInto(face), { width: width * random.range(0.6, 1.4), height: rock.height * random.range(0.6, 1.1), depth: depth * random.range(0.7, 1.4), turn: random.range(-18, 18) }));
    }
  }
  return carves;
}

/** A way through the rock where it is thinnest, or a cave mouth where it is too thick. */
function opening(rock: ScannedRock, random: StoneRandom): Carve[] {
  const { suggest: { opening: { longest, beyond }, rays }, kinds: { opening: { start } } } = CARVING_CONFIG;
  const turn = rock.facing + random.signed(SEEN / 3);
  // A way through is seen from both ends, so half the way round is all of it.
  const faces = Array.from({ length: rays }, (_, ray) => faceAt(rock, turn + (ray / rays - 0.5) * SEEN * 2, start.height / 2)).filter((face) => face !== undefined);
  const through = faces.filter(({ thick }) => thick > start.width && thick < longest).sort((a, b) => a.thick - b.thick)[0];
  const face = through ?? faces[0];
  return face === undefined
    ? []
    : [carveAt('opening', [face.point[0], 0, face.point[2]], yawAlong(face), through && { depth: through.thick + beyond + start.height / 2 })];
}

/** Level the top a little below its highest place. */
function plateau(rock: ScannedRock): Carve[] {
  const { suggest: { top } } = CARVING_CONFIG;
  const [peak] = rock.cast([0, rock.height * 2, 0], [0, 0, 0]);
  return peak === undefined ? [] : [carveAt('plateau', [peak.point[0], Math.min(peak.point[1], rock.height) * top, peak.point[2]], 0)];
}

/** Carvings of a kind where they suit the rock; another seed finds other places. */
export function suggestCarves(kind: CarveKind, rock: ScannedRock, seed: number): Carve[] {
  const random = StoneRandom.fromSeed(seed).fork(`carve:${kind}`);
  switch (kind) {
    case 'crack':
      return cracks(rock, random);
    case 'opening':
      return opening(rock, random);
    case 'ledge':
      return climb(rock, random.signed(SEEN / 3));
    case 'plateau':
      return plateau(rock);
  }
}
