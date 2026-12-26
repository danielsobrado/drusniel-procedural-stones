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

/** How far the blocks of one bed stand back in plan, 0 to 1; joints ramp over `joint` block widths. */
function setBack(bed: number, x: number, z: number, joint: number, seed: number): number {
  // Every bed has joints of its own, so that none runs through the whole rock.
  const [px, pz] = [x + (hash(bed, 3, 1, seed) & 1023) * UNIT * 7, z + (hash(bed, 5, 2, seed) & 1023) * UNIT * 7];
  const [baseX, baseZ] = [Math.floor(px - 0.5), Math.floor(pz - 0.5)];
  let [first, second, own, other] = [Infinity, Infinity, 0, 0];
  for (let corner = 0; corner < 4; corner += 1) {
    const [cellX, cellZ] = [baseX + (corner & 1), baseZ + (corner >> 1)];
    const mixed = hash(cellX, bed, cellZ, seed);
    const away = Math.hypot(px - cellX - 0.5 - ((mixed & 1023) * UNIT - 0.5) * STRAY, pz - cellZ - 0.5 - (((mixed >>> 10) & 1023) * UNIT - 0.5) * STRAY);
    // Most blocks stand flush and make up large faces; a few have fallen out.
    const share = ((mixed >>> 20) & 1023) * UNIT;
    const depth = share * share * share;
    if (away < first) {
      [second, other, first, own] = [first, own, away, depth];
    } else if (away < second) {
      [second, other] = [away, depth];
    }
  }
  const beside = second - first;
  return beside < joint ? own + (other - own) * 0.5 * (1 - beside / joint) : own;
}

/** How far rock stands back at a point, in metres: level treads where a block ends, hollows where the one above leans out. */
export function benchDepth(x: number, y: number, z: number, shape: BenchShape): number {
  const { height, width, tilt, depth, bend, bendPeriod, tread, joint, batter, calm, calmPeriod, seed } = shape;
  const broken = Math.min(1, Math.max(0, (fieldNoise(x / calmPeriod, y / calmPeriod, z / calmPeriod, seed & 0xffff) - calm) * 5));
  const most = depth * (0.25 + 0.75 * broken);
  const level = (y - x * tilt[0] - z * tilt[1]) / height + (fieldNoise(x / bendPeriod, 2.5, z / bendPeriod, 931) - 0.5) * 2 * bend;
  let bed = Math.floor(level);
  bed += level < edgeOf(bed, seed) ? -1 : level >= edgeOf(bed + 1, seed) ? 1 : 0;
  const [low, high] = [edgeOf(bed, seed), edgeOf(bed + 1, seed)];
  const [px, pz] = [x / width, z / width];
  const back = (which: number, risen: number): number => setBack(which, px, pz, joint / width, seed) * (1 - batter) + risen * batter;
  const here = back(bed, (level - low) / (high - low));
  const half = tread / height / 2;
  if (high - level < half) {
    return most * (here + (back(bed + 1, 0) - here) * 0.5 * (1 - (high - level) / half));
  }
  if (level - low < half) {
    return most * (here + (back(bed - 1, 1) - here) * 0.5 * (1 - (level - low) / half));
  }
  return most * here;
}
