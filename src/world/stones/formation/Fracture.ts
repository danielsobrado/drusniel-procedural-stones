import { fieldNoise } from './FieldNoise';
import { bedAt, bedHash, beddingDepth, bedLevel, edgeOf, weaknessOf, type WindRelief } from './WindRelief';

/** Rock parted by upright joints into blocks that stand back by different depths. Lengths are in metres. */
export interface FractureRelief {
  readonly seed: number;
  /** Most that a block stands back. */
  readonly depth: number;
  /** Mean width of the blocks between joints. */
  readonly spacing: number;
  /** Mean height of those blocks: tall ones make sheer walls, low ones make slabs. */
  readonly height: number;
  /** How far faces turn out of line, from 0 to 1. */
  readonly turn: number;
  /** Share of blocks that hold their place. */
  readonly firm: number;
  readonly calm?: Calm;
}

/** Where wind keeps faces whole. Heights are in metres, each with the weight it has beside the noise. */
export interface Calm {
  /** 0 breaks every face alike, 1 leaves breaks only where something calls for them. */
  readonly amount: number;
  /** Size of the patches that breaks gather in. */
  readonly patch: number;
  readonly crown: readonly [number, number];
  readonly foot: readonly [number, number];
  /** Noise range over which breaks fade out. */
  readonly fade: number;
}

/** Threshold at which nothing breaks but crowns and feet. */
const CALMEST = 0.85;

const UNIT = 1 / 4294967296;
const JITTER = 0.84;
/** Two layers of blocks are searched, so upright shifts stay small enough for the nearest to be among them. */
const LAYER_JITTER = 0.3;
/** Joints farther away than this do not shape the surface at a point. */
const REACH = 0.36;
/** Steps smaller than this between two blocks are not worth a break. */
export const FLUSH = 0.03;
const AROUND = 18;
const PATCHES = 512;
/** Least that a block stands back, unless it holds its place. */
const LEAST = 0.25;
/** Lean of a face, as a share of its turn. */
const LEAN_SHARE = 0.26;
const CREST_TURN = 0.9;
/** How much one block differs from the next within the same bed. */
const LOCAL_BEDS = 0.55;

/** One set of joints and one stack of beds: sizes and depths as shares of the first, and how far faces turn, as rise per metre. */
interface Scale {
  readonly joints: number;
  readonly depth: number;
  readonly turn: number;
  readonly crest: number;
  readonly beds: number;
  readonly bedding: number;
}

const COARSE: Scale = { joints: 1, depth: 1, turn: 0.34, crest: 0.55, beds: 1, bedding: 1 };
const FINE: Scale = { joints: 0.37, depth: 0.42, turn: 0.18, crest: 0.45, beds: 0.3, bedding: 0.45 };
/** Place of each stack among the beds beside a point. */
const STACKS = [[0, COARSE], [2, FINE]] as const;

/** What one block takes off a side and off a crest. */
interface Part {
  readonly joint: number;
  readonly bed: number;
  readonly crest: number;
}

const NOTHING: Part = { joint: 0, bed: 0, crest: 0 };

interface Block {
  readonly key: number;
  /** Middle, in block sizes. */
  readonly u: number;
  readonly v: number;
  readonly w: number;
}

/** A block beside a point; `x`, `y` and `z` lead to the point from its middle. */
interface Neighbour {
  key: number;
  x: number;
  y: number;
  z: number;
  /** Squared distance in block sizes. */
  far: number;
  /** Distance to the joint. */
  away: number;
}

interface Patch {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly blocks: readonly Block[];
}

/** The block at a point and those across its joints. */
class JointSet {
  public readonly blocks: readonly Neighbour[] = Array.from({ length: AROUND }, () => ({ key: 0, x: 0, y: 0, z: 0, far: 0, away: 0 }));
  public own: Neighbour = this.blocks[0];
  /** Blocks met lately, by the hash of their cell. */
  private readonly patches: (Patch | undefined)[] = new Array(PATCHES);

  public constructor(
    private readonly size: number,
    private readonly tall: number,
    private readonly seed: number
  ) {}

  public find(x: number, y: number, z: number): void {
    const { blocks, size, tall } = this;
    const slim = (size / tall) ** 2;
    const u = x / size;
    const v = y / tall;
    const w = z / size;
    const near = this.patch(Math.floor(u), Math.floor(v - 0.5), Math.floor(w));
    let own = blocks[0];
    for (let index = 0; index < AROUND; index += 1) {
      const block = blocks[index];
      const { key, u: middleU, v: middleV, w: middleW } = near[index];
      const dx = u - middleU;
      const dy = v - middleV;
      const dz = w - middleW;
      block.key = key;
      block.far = dx * dx + dy * dy + dz * dz;
      block.x = dx * size;
      block.y = dy * tall;
      block.z = dz * size;
      if (block.far < own.far) {
        own = block;
      }
    }
    for (const block of blocks) {
      const dx = block.x - own.x;
      const dy = (block.y - own.y) * slim;
      const dz = block.z - own.z;
      block.away = block === own ? 0 : ((block.far - own.far) * size * size) / (2 * Math.sqrt(dx * dx + dy * dy + dz * dz));
    }
    this.own = own;
  }

  private patch(x: number, y: number, z: number): readonly Block[] {
    const { patches, seed } = this;
    const slot = mix(x, z, y) % PATCHES;
    const known = patches[slot];
    if (known !== undefined && known.x === x && known.y === y && known.z === z) {
      return known.blocks;
    }
    const blocks = Array.from({ length: AROUND }, (_, index) => {
      const ix = x - 1 + (index % 3);
      const iz = z - 1 + (Math.floor(index / 3) % 3);
      const iy = y + (index < AROUND / 2 ? 0 : 1);
      const key = mix(ix, iz, Math.imul(iy, 1103515245) ^ seed);
      return {
        key,
        u: ix + 0.5 + ((key & 1023) / 1023 - 0.5) * JITTER,
        v: iy + 0.5 + ((key >>> 22) / 1023 - 0.5) * LAYER_JITTER,
        w: iz + 0.5 + (((key >>> 10) & 1023) / 1023 - 0.5) * JITTER
      };
    });
    patches[slot] = { x, y, z, blocks };
    return blocks;
  }
}

function mix(a: number, b: number, seed: number): number {
  let value = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ seed;
  value = Math.imul(value ^ (value >>> 13), 1274126177);
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
  return (value ^ (value >>> 15)) >>> 0;
}

/** What the rock at a point, or across a joint near it, has lost. */
export interface Facet {
  /** Distance to the joint or bedding plane; 0 for the point's own block. */
  away: number;
  /** Depths by which the joints and the beds stand back. */
  joint: number;
  bed: number;
  /** Share of the crest broken off, which may lean past 0..1. */
  crest: number;
  /** What lies across: a block of either joint set, or the bed this many beds up in either stack. */
  readonly of: 'own' | 'coarse' | 'fine' | 'beds' | 'laminae';
  readonly at: number;
  known: boolean;
}

const stepOf = ({ key }: Neighbour): number => ((key >>> 4) & 1023) / 1023;
/** Blocks stand flush or well back: slight steps would fray a mesh. */
const setback = (step: number, firm: number): number => (step < firm ? 0 : LEAST + ((1 - LEAST) * (step - firm)) / (1 - firm));
const turnX = ({ key }: Neighbour): number => ((Math.imul(key, 0x2c1b3c6d) >>> 8) & 1023) / 1023 - 0.5;
const turnZ = ({ key }: Neighbour): number => ((Math.imul(key, 0x297a2d39) >>> 8) & 1023) / 1023 - 0.5;

/** Depth of a block's flat, turned face where it passes a point. */
function faceDepth(block: Neighbour, depth: number, turn: number, firm: number): number {
  const step = stepOf(block);
  const turned = (block.x * turnX(block) + block.z * turnZ(block)) * turn;
  return depth * setback(step, firm) + turned + block.y * (step - 0.5) * turn * LEAN_SHARE;
}

function crestShare(block: Neighbour, size: number): number {
  const step = ((Math.imul(block.key, 0x1b873593) >>> 8) & 1023) / 1023;
  return step + ((block.x * turnZ(block) - block.z * turnX(block)) * CREST_TURN) / size;
}

const wayTo = (of: Facet['of'], at: number): Facet => ({ away: 0, joint: 0, bed: 0, crest: 0, of, at, known: false });

/**
 * The blocks around a point, bounded by true planes. Joining their faces with
 * `foldFacets` leaves breaks that are sharp wherever the mesh can follow them.
 */
export class FractureField {
  public count = 0;
  /** Most that two blocks can stand apart. */
  public readonly reach: number;
  /** Blocks and beds within reach of the point, its own first. */
  public readonly facets: Facet[] = [];
  private readonly coarse: JointSet;
  private readonly fine: JointSet;
  private readonly ways: readonly Facet[] = [
    wayTo('own', 0),
    ...Array.from({ length: AROUND }, (_, at) => wayTo('coarse', at)),
    ...Array.from({ length: AROUND }, (_, at) => wayTo('fine', at)),
    wayTo('beds', -1),
    wayTo('beds', 1),
    wayTo('laminae', -1),
    wayTo('laminae', 1)
  ];
  private mainPart: Part = NOTHING;
  private minorPart: Part = NOTHING;
  private level = 0;
  private patch = -1;
  private smooth = -1;
  private x = 0;
  private y = 0;
  private z = 0;

  public constructor(
    private readonly relief: FractureRelief,
    private readonly wind: WindRelief | undefined
  ) {
    const { spacing, height, seed } = relief;
    this.reach = FractureField.reachOf(relief, wind);
    this.coarse = new JointSet(spacing, height, seed);
    this.fine = new JointSet(spacing * FINE.joints, height * FINE.joints, seed + 7);
  }

  /** Most that the blocks take off a side. */
  public static reachOf({ depth, spacing, height, turn }: FractureRelief, wind: WindRelief | undefined): number {
    const turned = (spacing + height * LEAN_SHARE) * COARSE.turn * turn * (1 + FINE.joints) * 0.5;
    return depth * (1 + FINE.depth) + turned + (wind?.bedding ?? 0) * (1 + FINE.bedding);
  }

  /** Move to a point; its blocks are looked up when a shaft proves near enough to need them. */
  public moveTo(x: number, y: number, z: number): void {
    this.x = x;
    this.y = y;
    this.z = z;
    this.count = 0;
    this.patch = -1;
    this.smooth = -1;
  }

  /** How broken the rock is, from 0 to 1, at a depth below a crown and a height over the foot. */
  public brokenness(kept: number, below: number, over: number): number {
    const { calm } = this.relief;
    if (calm === undefined || calm.amount * kept <= 0) {
      return 1;
    }
    const { crown, foot, fade } = calm;
    const near = (away: number, [reach, weight]: readonly [number, number]): number =>
      Math.min(1, Math.max(0, 1 - away / reach)) * weight;
    const least = calm.amount * kept * (CALMEST + fade) - fade;
    const share = (this.patchAt(calm.patch) + near(below, crown) + near(over, foot) - least) / fade;
    return share <= 0 ? 0 : share >= 1 ? 1 : share * share * (3 - 2 * share);
  }

  private patchAt(size: number): number {
    if (this.patch < 0) {
      this.patch = fieldNoise(this.x / size, this.y / size, this.z / size, this.relief.seed + 11);
    }
    return this.patch;
  }

  /** Depth to which wind has eaten the beds where no joint breaks them. */
  public wornBeds(): number {
    if (this.smooth < 0) {
      this.smooth = this.wind === undefined ? 0 : beddingDepth(this.x, this.y, this.z, this.wind);
    }
    return this.smooth;
  }

  public settle(): void {
    if (this.count === 0) {
      this.sample(this.x, this.y, this.z);
    }
  }

  private sample(x: number, y: number, z: number): void {
    const { coarse, fine, wind } = this;
    coarse.find(x, y, z);
    fine.find(x, y, z);
    this.level = wind === undefined ? 0 : bedLevel(x, y, z, wind);
    const [own] = this.ways;
    this.count = 0;
    this.meet(own, 0);
    this.minorPart = this.partOf(fine.own, FINE);
    this.mainPart = this.partOf(coarse.own, COARSE);
    this.fill(own, this.mainPart, this.minorPart);
    for (let index = 0; index < AROUND; index += 1) {
      this.meet(this.ways[1 + index], coarse.blocks[index] === coarse.own ? Infinity : coarse.blocks[index].away);
      this.meet(this.ways[1 + AROUND + index], fine.blocks[index] === fine.own ? Infinity : fine.blocks[index].away);
    }
    if (wind !== undefined && wind.bedding > 0) {
      const first = 1 + AROUND * 2;
      for (const [offset, scale] of STACKS) {
        const thickness = wind.bedThickness * scale.beds;
        const at = this.level / thickness;
        const seed = wind.seed + scale.beds * 100;
        const bed = bedAt(at, seed);
        this.meet(this.ways[first + offset], (at - edgeOf(bed, seed)) * thickness);
        this.meet(this.ways[first + offset + 1], (edgeOf(bed + 1, seed) - at) * thickness);
      }
    }
  }

  private meet(facet: Facet, away: number): void {
    if (away < REACH) {
      facet.away = away;
      facet.known = false;
      this.facets[this.count] = facet;
      this.count += 1;
    }
  }

  /** Work out what lies across a joint, once a shaft asks for it. */
  public resolve(facet: Facet): Facet {
    if (facet.known) {
      return facet;
    }
    const { coarse, fine, mainPart, minorPart } = this;
    switch (facet.of) {
      case 'coarse':
        this.fill(facet, this.partOf(coarse.blocks[facet.at], COARSE), minorPart);
        break;
      case 'fine':
        this.fill(facet, mainPart, this.partOf(fine.blocks[facet.at], FINE));
        break;
      case 'beds':
        this.fill(facet, this.partOf(coarse.own, COARSE, facet.at), minorPart);
        break;
      case 'laminae':
        this.fill(facet, mainPart, this.partOf(fine.own, FINE, facet.at));
        break;
      default:
    }
    return facet;
  }

  private fill(facet: Facet, main: Part, minor: Part): void {
    facet.joint = main.joint + minor.joint;
    facet.bed = main.bed + minor.bed;
    facet.crest = main.crest + minor.crest;
    facet.known = true;
  }

  /** What one block of a joint set has lost, in the bed at the point or one beside it. */
  private partOf(block: Neighbour, scale: Scale, up = 0): Part {
    const { depth, spacing, turn, firm } = this.relief;
    let lost = 0;
    if (this.wind !== undefined && this.wind.bedding > 0) {
      const seed = this.wind.seed + scale.beds * 100;
      const bed = bedAt(this.level / (this.wind.bedThickness * scale.beds), seed) + up;
      lost = this.bedDepth(bed, block.key, seed, scale.bedding);
    }
    return {
      joint: faceDepth(block, depth * scale.depth, turn * scale.turn, firm),
      bed: lost,
      crest: crestShare(block, spacing * scale.joints) * scale.crest
    };
  }

  /** How far a bed stands back within one block, so that ledges break off at joints. */
  private bedDepth(bed: number, key: number, seed: number, share: number): number {
    const local = mix(bed, key, seed) * UNIT;
    const common = bedHash(bed, seed + 19);
    return this.wind!.bedding * share * weaknessOf(common + (local - common) * LOCAL_BEDS);
  }
}

/** Distance to the blocks around a point: `faceOf` tells how far the face of each lies from it. */
export function foldFacets(field: FractureField, faceOf: (facet: Facet) => number): number {
  const { facets } = field;
  const own = faceOf(facets[0]);
  // No neighbour steps this far, so none can meet the surface here.
  if (Math.abs(own) > field.reach) {
    return own;
  }
  let distance = own;
  for (let index = 1; index < field.count; index += 1) {
    const { away } = facets[index];
    // Whatever lies across a joint is no nearer than the joint.
    if (away >= Math.abs(distance)) {
      continue;
    }
    const other = faceOf(field.resolve(facets[index]));
    if (Math.abs(other - own) < FLUSH) {
      continue;
    }
    if (own < 0) {
      const open = Math.min(0, other);
      distance = Math.max(distance, -Math.sqrt(away * away + open * open));
    } else {
      const open = Math.max(0, other);
      distance = Math.min(distance, Math.sqrt(away * away + open * open));
    }
  }
  return distance;
}
