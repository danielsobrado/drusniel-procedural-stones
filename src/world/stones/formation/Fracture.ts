import { bedAt, bedHash, bedLevel, edgeOf, weaknessOf, type WindRelief } from './WindRelief';

/** Rock parted by upright joints into blocks that stand back by different depths. Lengths are in metres. */
export interface FractureRelief {
  readonly seed: number;
  /** Most that a block stands back. */
  readonly depth: number;
  /** Mean width of the blocks between joints. */
  readonly spacing: number;
}

const UNIT = 1 / 4294967296;
const JITTER = 0.84;
/** Joints farther away than this do not shape the surface at a point. */
const REACH = 0.5;
/** Steps smaller than this between two blocks are not worth a break. */
const FLUSH = 0.02;
/** Second set of joints and beds: size and depth as shares of the first. */
const FINE_JOINTS = { size: 0.37, depth: 0.42 } as const;
const FINE_BEDS = { size: 0.3, depth: 0.45 } as const;
/** How far faces turn away from the old surface, as rise per metre. */
const FACE_TURN = 0.34;
const CREST_TURN = 0.9;
const CREST_FINE = 0.45;
/** How much one block differs from the next within the same bed. */
const LOCAL_BEDS = 0.55;

interface Block {
  key: number;
  x: number;
  z: number;
  /** Squared distance in block sizes. */
  far: number;
  away: number;
}

const blockOf = (): Block => ({ key: 0, x: 0, z: 0, far: 0, away: 0 });

/** The block at a point and those across its joints, nearest first in slot 0. */
class JointSet {
  public readonly blocks: readonly Block[] = Array.from({ length: 9 }, blockOf);

  public find(x: number, z: number, size: number, seed: number): void {
    const { blocks } = this;
    const [u, v] = [x / size, z / size];
    const [cellX, cellZ] = [Math.floor(u), Math.floor(v)];
    let nearest = 0;
    for (let index = 0; index < 9; index += 1) {
      const block = blocks[index];
      const ix = cellX - 1 + (index % 3);
      const iz = cellZ - 1 + Math.floor(index / 3);
      const key = mix(ix, iz, seed);
      block.key = key;
      block.x = ix + 0.5 + ((key & 1023) / 1023 - 0.5) * JITTER;
      block.z = iz + 0.5 + (((key >>> 10) & 1023) / 1023 - 0.5) * JITTER;
      block.far = (u - block.x) ** 2 + (v - block.z) ** 2;
      if (block.far < blocks[nearest].far) {
        nearest = index;
      }
    }
    const own = blocks[nearest];
    for (const block of blocks) {
      const apart = Math.hypot(block.x - own.x, block.z - own.z);
      block.away = block === own ? 0 : ((block.far - own.far) / (2 * apart)) * size;
    }
    for (const block of blocks) {
      block.x *= size;
      block.z *= size;
    }
    this.own = own;
  }

  public own: Block = this.blocks[0];
}

function mix(a: number, b: number, seed: number): number {
  let value = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ seed;
  value = Math.imul(value ^ (value >>> 13), 1274126177);
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
  return (value ^ (value >>> 15)) >>> 0;
}

/** What the rock at a point, or across a joint near it, has lost. */
export interface Facet {
  /** Distance to the joint; 0 for the point's own block. */
  away: number;
  /** Depths by which the joints and the beds stand back. */
  joint: number;
  bed: number;
  /** Share of the crest broken off, which may lean past 0..1. */
  crest: number;
}

const coarse = new JointSet();
const fine = new JointSet();

const stepOf = ({ key }: Block): number => ((key >>> 4) & 1023) / 1023;
const turnX = ({ key }: Block): number => ((Math.imul(key, 0x2c1b3c6d) >>> 8) & 1023) / 1023 - 0.5;
const turnZ = ({ key }: Block): number => ((Math.imul(key, 0x297a2d39) >>> 8) & 1023) / 1023 - 0.5;

/** Depth of a block's flat, turned face where it passes a point. */
function faceDepth(block: Block, x: number, z: number, depth: number): number {
  const step = stepOf(block);
  return depth * step * step + ((x - block.x) * turnX(block) + (z - block.z) * turnZ(block)) * FACE_TURN;
}

function crestShare(block: Block, x: number, z: number, size: number): number {
  const step = ((Math.imul(block.key, 0x1b873593) >>> 8) & 1023) / 1023;
  return step + (((x - block.x) * turnZ(block) - (z - block.z) * turnX(block)) * CREST_TURN) / size;
}

/**
 * The blocks around a point, bounded by true planes. Joining their faces with
 * `foldFacets` leaves breaks that are sharp wherever the mesh can follow them.
 */
export class FractureField {
  public count = 0;
  public readonly facets: readonly Facet[] = Array.from({ length: 21 }, () => ({ away: 0, joint: 0, bed: 0, crest: 0 }));

  public constructor(
    private readonly relief: FractureRelief,
    private readonly wind: WindRelief | undefined
  ) {}

  /** Most that the blocks take off a side. */
  public static reachOf({ depth, spacing }: FractureRelief, wind: WindRelief | undefined): number {
    const turned = spacing * FACE_TURN * (1 + FINE_JOINTS.size);
    return depth * (1 + FINE_JOINTS.depth) + turned + (wind?.bedding ?? 0) * (1 + FINE_BEDS.depth);
  }

  public sample(x: number, y: number, z: number): void {
    const { depth, spacing, seed } = this.relief;
    const small = spacing * FINE_JOINTS.size;
    coarse.find(x, z, spacing, seed);
    fine.find(x, z, small, seed + 7);
    const smallDepth = depth * FINE_JOINTS.depth;
    const main = coarse.own;
    const minor = fine.own;
    const mainStep = faceDepth(main, x, z, depth);
    const minorStep = faceDepth(minor, x, z, smallDepth);
    const mainCrest = crestShare(main, x, z, spacing) * (1 - CREST_FINE);
    const minorCrest = crestShare(minor, x, z, small) * CREST_FINE;
    const level = this.wind === undefined ? 0 : bedLevel(x, y, z, this.wind);
    const thick = this.bed(level, main.key, 1, 0);
    const thin = this.bed(level, minor.key, FINE_BEDS.size, FINE_BEDS.depth);

    this.count = 0;
    this.put(0, mainStep + minorStep, thick + thin, mainCrest + minorCrest);
    for (const block of coarse.blocks) {
      if (block !== main && block.away < REACH) {
        const bed = this.bed(level, block.key, 1, 0);
        const crest = crestShare(block, x, z, spacing) * (1 - CREST_FINE);
        this.put(block.away, faceDepth(block, x, z, depth) + minorStep, bed + thin, crest + minorCrest);
      }
    }
    for (const block of fine.blocks) {
      if (block !== minor && block.away < REACH) {
        const bed = this.bed(level, block.key, FINE_BEDS.size, FINE_BEDS.depth);
        const crest = crestShare(block, x, z, small) * CREST_FINE;
        this.put(block.away, mainStep + faceDepth(block, x, z, smallDepth), thick + bed, mainCrest + crest);
      }
    }
    if (this.wind === undefined || this.wind.bedding <= 0) {
      return;
    }
    const joint = mainStep + minorStep;
    const crest = mainCrest + minorCrest;
    this.beside(level, main.key, 1, 0, joint, thin, crest);
    this.beside(level, minor.key, FINE_BEDS.size, FINE_BEDS.depth, joint, thick, crest);
  }

  private put(away: number, joint: number, bed: number, crest: number): void {
    const facet = this.facets[this.count];
    facet.away = away;
    facet.joint = joint;
    facet.bed = bed;
    facet.crest = crest;
    this.count += 1;
  }

  /** Add the beds above and below, where their boundaries are near. */
  private beside(level: number, key: number, size: number, share: number, joint: number, rest: number, crest: number): void {
    const { seed, bedThickness } = this.wind!;
    const thickness = bedThickness * size;
    const own = seed + size * 100;
    const at = level / thickness;
    const bed = bedAt(at, own);
    const down = (at - edgeOf(bed, own)) * thickness;
    const up = (edgeOf(bed + 1, own) - at) * thickness;
    if (down < REACH) {
      this.put(down, joint, rest + this.bedDepth(bed - 1, key, own, share), crest);
    }
    if (up < REACH) {
      this.put(up, joint, rest + this.bedDepth(bed + 1, key, own, share), crest);
    }
  }

  private bed(level: number, key: number, size: number, share: number): number {
    if (this.wind === undefined || this.wind.bedding <= 0) {
      return 0;
    }
    const own = this.wind.seed + size * 100;
    return this.bedDepth(bedAt(level / (this.wind.bedThickness * size), own), key, own, share);
  }

  /** How far a bed stands back within one block, so that ledges break off at joints. */
  private bedDepth(bed: number, key: number, seed: number, share: number): number {
    const local = mix(bed, key, seed) * UNIT;
    const common = bedHash(bed, seed + 19);
    return this.wind!.bedding * (share || 1) * weaknessOf(common + (local - common) * LOCAL_BEDS);
  }
}

/** Distance to the blocks around a point, given how far each face lies from it. */
export function foldFacets(facets: readonly Facet[], faces: Float64Array, count: number): number {
  const own = faces[0];
  let distance = own;
  for (let index = 1; index < count; index += 1) {
    const { away } = facets[index];
    const other = faces[index];
    if (Math.abs(other - own) < FLUSH) {
      continue;
    }
    if (own < 0) {
      distance = Math.max(distance, -Math.hypot(away, Math.min(0, other)));
    } else {
      distance = Math.min(distance, Math.hypot(away, Math.max(0, other)));
    }
  }
  return distance;
}
