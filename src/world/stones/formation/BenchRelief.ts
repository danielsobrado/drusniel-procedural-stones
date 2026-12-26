import { fieldNoise } from './FieldNoise';

/** Beds of rock that lie aslant and break into large blocks; lengths in metres. */
export interface BenchShape {
  /** Mean height of a bed and mean width of its blocks. */
  readonly height: number;
  readonly width: number;
  /** Rise of the beds per metre along x and z. */
  readonly tilt: readonly [number, number];
  /** Greatest distance that a block stands back. */
  readonly depth: number;
  /** How far beds bend, in bed heights, and the distance over which they do. */
  readonly bend: number;
  readonly bendPeriod: number;
  /** Height over which one bed gives way to the next, and width over which one block does. */
  readonly tread: number;
  readonly joint: number;
  /** Share of the rock that stays whole, and the size of such places. */
  readonly calm: number;
  readonly calmPeriod: number;
  /** Share of its depth by which a face leans back towards its top. */
  readonly batter: number;
  /** Smaller breaks within the blocks: how many to one bed, and how deep. */
  readonly fine: { readonly split: number; readonly depth: number };
  /** Greatest difference in tone between blocks. */
  readonly tint: number;
  /** Leaning faults that part the rock: mean width of a part, how far its beds turn (radians), and how far it stands back. */
  readonly fault: { readonly width: number; readonly lean: number; readonly turn: number; readonly step: number };
  readonly seed: number;
}

const UNIT = 1 / 1023;
/** How far the edges of beds and the hearts of blocks stray from an even grid. */
const UNEVEN = 0.86;
const STRAY = 0.7;

function hash(x: number, y: number, z: number, seed: number): number {
  let value = Math.imul(x, 374761393) ^ Math.imul(y, 1103515245) ^ Math.imul(z, 668265263) ^ seed;
  value = Math.imul(value ^ (value >>> 13), 1274126177);
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
  return (value ^ (value >>> 15)) >>> 0;
}

/** Height at which a bed begins, in bed heights. */
const edgeOf = (bed: number, seed: number): number => bed + ((hash(bed, 11, 5, seed) & 1023) * UNIT - 0.5) * UNEVEN;

interface Part {
  readonly own: number;
  readonly other: number;
  /** How much farther the next heart is than the nearest one. */
  readonly beside: number;
}

/** The part of a plan around a point, among hearts strewn unevenly on a grid. */
function partAt(x: number, z: number, layer: number, seed: number): Part {
  const [baseX, baseZ] = [Math.floor(x - 0.5), Math.floor(z - 0.5)];
  let [first, second, own, other] = [Infinity, Infinity, 0, 0];
  for (let corner = 0; corner < 4; corner += 1) {
    const [cellX, cellZ] = [baseX + (corner & 1), baseZ + (corner >> 1)];
    const mixed = hash(cellX, layer, cellZ, seed);
    const away = Math.hypot(x - cellX - 0.5 - ((mixed & 1023) * UNIT - 0.5) * STRAY, z - cellZ - 0.5 - (((mixed >>> 10) & 1023) * UNIT - 0.5) * STRAY);
    if (away < first) {
      [second, other, first, own] = [first, own, away, mixed];
    } else if (away < second) {
      [second, other] = [away, mixed];
    }
  }
  return { own, other, beside: second - first };
}

const share = (mixed: number): number => ((mixed >>> 20) & 1023) * UNIT;

/** Most blocks stand flush and make up large faces; a few have fallen out. */
const fallen = (value: number): number => value * value * value;

/** Every bed has joints of its own, so that none runs through the whole rock. */
const blockAt = (bed: number, x: number, z: number, seed: number): Part =>
  partAt(x + (hash(bed, 3, 1, seed) & 1023) * UNIT * 7, z + (hash(bed, 5, 2, seed) & 1023) * UNIT * 7, bed, seed);

/** How far the blocks of one bed stand back in plan, 0 to 1; joints ramp over `joint` block widths. */
function setBack(bed: number, x: number, z: number, joint: number, seed: number): number {
  const { own, other, beside } = blockAt(bed, x, z, seed);
  const [here, next] = [fallen(share(own)), fallen(share(other))];
  return beside < joint ? here + (next - here) * 0.5 * (1 - beside / joint) : here;
}

/** The part between faults that holds a point; faults lean, so that they cross the beds aslant. */
const faultAt = (x: number, y: number, z: number, { fault: { width, lean }, seed }: BenchShape): Part =>
  partAt((x + y * lean) / width, (z - y * lean * 0.5) / width, 17, seed);

/** Height in the beds of one part between faults: each lies at an angle and a level of its own. */
function levelIn(part: number, x: number, y: number, z: number, { height, tilt, bend, bendPeriod, fault }: BenchShape): number {
  const angle = ((part & 1023) * UNIT - 0.5) * 2 * fault.turn;
  const steep = 0.5 + ((part >>> 10) & 1023) * UNIT;
  const [tx, tz] = [(tilt[0] * Math.cos(angle) - tilt[1] * Math.sin(angle)) * steep, (tilt[0] * Math.sin(angle) + tilt[1] * Math.cos(angle)) * steep];
  return (y - x * tx - z * tz) / height + share(part) * 5 + (fieldNoise(x / bendPeriod, 2.5, z / bendPeriod, 931) - 0.5) * 2 * bend;
}

function bedOf(level: number, seed: number): number {
  const bed = Math.floor(level);
  return bed + (level < edgeOf(bed, seed) ? -1 : level >= edgeOf(bed + 1, seed) ? 1 : 0);
}

/** How far rock stands back within one part, 0 to about 1. */
function backIn(part: number, x: number, y: number, z: number, shape: BenchShape, split = 1): number {
  const { tread, joint, batter, seed } = shape;
  const [height, width] = [shape.height / split, shape.width / split];
  const level = levelIn(part, x, y, z, shape) * split;
  const bed = bedOf(level, seed);
  const [low, high] = [edgeOf(bed, seed), edgeOf(bed + 1, seed)];
  const back = (which: number, risen: number): number => setBack(which, x / width, z / width, joint / width, seed) * (1 - batter) + risen * batter;
  const here = back(bed, (level - low) / (high - low));
  const half = tread / height / 2;
  if (high - level < half) {
    return here + (back(bed + 1, 0) - here) * 0.5 * (1 - (high - level) / half);
  }
  return level - low < half ? here + (back(bed - 1, 1) - here) * 0.5 * (1 - (level - low) / half) : here;
}

/** How far rock stands back at a point, in metres: level treads where a block ends, hollows where the one above leans out. */
export function benchDepth(x: number, y: number, z: number, shape: BenchShape): number {
  const { depth, joint, calm, calmPeriod, fault, fine, seed } = shape;
  const broken = Math.min(1, Math.max(0, (fieldNoise(x / calmPeriod, y / calmPeriod, z / calmPeriod, seed & 0xffff) - calm) * 5));
  const most = depth * (0.25 + 0.75 * broken);
  // Smaller breaks run through every block and go deeper in some places.
  const small = fine.depth * (0.75 + 0.75 * Math.min(1, Math.max(0, (fieldNoise(x / (calmPeriod * 0.8) + 9, y / (calmPeriod * 0.8), z / (calmPeriod * 0.8), (seed & 0xffff) + 5) - 0.3) * 3)));
  const { own, other, beside } = faultAt(x, y, z, shape);
  const standing = (part: number): number => most * backIn(part, x, y, z, shape) + small * backIn(part, x, y, z, shape, fine.split) + fault.step * share(Math.imul(part, 0x2c1b3c6d) >>> 0);
  const here = standing(own);
  const soft = joint / fault.width;
  return beside < soft ? here + (standing(other) - here) * 0.5 * (1 - beside / soft) : here;
}

/** Shade of the block that holds a point, -1 to 1: beds differ most, blocks of a bed a little. */
export function benchShade(x: number, y: number, z: number, shape: BenchShape): number {
  const { width, seed } = shape;
  const part = faultAt(x, y, z, shape).own;
  const bed = bedOf(levelIn(part, x, y, z, shape), seed);
  const mixed = blockAt(bed, x / width, z / width, seed).own;
  return ((hash(bed, 7, part & 7, seed) & 1023) * UNIT - 0.5) * 1.3 + (((mixed >>> 5) & 1023) * UNIT - 0.5) * 0.7;
}
