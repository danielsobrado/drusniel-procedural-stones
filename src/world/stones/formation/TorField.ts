import { sampleSheets, type SheetSample, type StoneSheeting } from '../StoneSheeting';
import { sampleBlocks, type BlockSample } from './BlockRelief';
import type { SolidField } from './DualContour';
import type { Bounds } from './FormationField';
import { fieldNoise } from './FieldNoise';

/** A flat break through a mass: outward normal and distance from its centre, in metres. */
export interface TorPlane {
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
  readonly reach: number;
}

/** An upright fracture; the rock beyond it stands back by `shift`. */
export interface TorSplit {
  readonly nx: number;
  readonly nz: number;
  readonly offset: number;
  readonly shift: number;
}

/** One rounded, broken mass of granite. */
export interface TorMass {
  readonly seed: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly radii: readonly [number, number, number];
  /** 2 is an ellipsoid, more is boxier. */
  readonly squareness: number;
  readonly planes: readonly TorPlane[];
  readonly splits: readonly TorSplit[];
  /** Size of mesh cells as a multiple of the usual one, for rock seen from afar. */
  readonly coarse?: number;
}

export interface TorRelief {
  readonly sheeting: StoneSheeting;
  /** How far sheets step back below their joints, in metres. */
  readonly step: number;
  /** Depth of flat broken faces, and their width and height. */
  readonly breaks: number;
  readonly block: readonly [number, number];
  readonly splitDepth: number;
  readonly splitWidth: number;
  /** How ragged fractures run: uneven width, chipped lips and stretches where they close. */
  readonly splitRagged?: number;
  readonly swell: number;
  readonly swellPeriod: number;
  /** Radius of the edges between flat breaks. */
  readonly round: number;
  /** Reach over which masses flow into each other; 0 leaves a crease between them. */
  readonly blend?: number;
}

const FAR = 1e3;
/** Smaller masses take proportionally shallower relief. */
const FULL_RELIEF = 2.6;
const LEAST_SHARE = 0.16;
/** Chips along the lips of a ragged fracture, and the lengths over which it opens and closes, in metres. */
const SPLIT_CHIP = { period: 0.33, reach: 0.24 } as const;
const SPLIT_RUN = { period: 1.3, rise: 0.6 } as const;
const SPLIT_WANDER = { period: 1.8, reach: 0.7 } as const;

interface Placed extends TorMass {
  readonly cos: number;
  readonly sin: number;
  readonly share: number;
}

function roundMax(a: number, b: number, radius: number): number {
  const overlap = radius - Math.abs(a - b);
  const larger = a > b ? a : b;
  return overlap <= 0 ? larger : larger + (overlap * overlap) / (4 * radius);
}

function smoothMin(a: number, b: number, radius: number): number {
  return radius === 0 ? Math.min(a, b) : -roundMax(-a, -b, radius);
}

/** Distance field of one or more masses joined into a solid. */
export class TorField implements SolidField<Placed> {
  public readonly parts: readonly Placed[];
  public readonly bounds: Bounds;
  public readonly slack: number;
  /** Relief cuts inwards; only the swell reaches out. */
  public readonly proud: number;
  private readonly blend: number;
  private readonly sheet: SheetSample = { recess: 0, below: 0, open: 0 };
  private readonly blocks: BlockSample = { depth: 0, joint: 0, seam: 0 };

  public constructor(
    masses: readonly TorMass[],
    private readonly relief: TorRelief
  ) {
    this.parts = masses.map((mass) => ({
      ...mass,
      cos: Math.cos(mass.yaw),
      sin: Math.sin(mass.yaw),
      share: Math.max(LEAST_SHARE, Math.min(1, Math.min(...mass.radii) / FULL_RELIEF))
    }));
    const shift = Math.max(
      0,
      ...masses.flatMap(({ splits }) => splits.map((split) => Math.abs(split.shift)))
    );
    this.slack = relief.step * 1.25 + relief.breaks * 1.6 + relief.splitDepth + relief.swell + shift + (relief.blend ?? 0) / 2;
    this.blend = relief.blend ?? 0;
    this.proud = relief.swell + this.blend / 4;
    const boxes = this.parts.map((part) => this.boxOf(part, relief.swell + 0.1));
    const end = (side: 0 | 1, axis: 0 | 1 | 2): number =>
      boxes.reduce(
        (most, box) => (side === 0 ? Math.min(most, box[0][axis]) : Math.max(most, box[1][axis])),
        side === 0 ? FAR : -FAR
      );
    this.bounds = {
      min: [end(0, 0), end(0, 1), end(0, 2)],
      max: [end(1, 0), end(1, 1), end(1, 2)]
    };
  }

  public boxOf(
    { x, y, z, radii }: Placed,
    margin: number
  ): readonly [[number, number, number], [number, number, number]] {
    const flat = Math.hypot(radii[0], radii[2]) + margin;
    const high = radii[1] + margin;
    return [
      [x - flat, y - high, z - flat],
      [x + flat, y + high, z + flat]
    ];
  }

  public shape(x: number, y: number, z: number, parts: readonly Placed[] = this.parts): number {
    let distance = FAR;
    for (const part of parts) {
      distance = smoothMin(distance, this.massDistance(part, x, y, z), this.blend);
    }
    return distance;
  }

  public surface(x: number, y: number, z: number, parts: readonly Placed[] = this.parts): number {
    if (parts.length === 0) {
      return FAR;
    }
    const { relief } = this;
    sampleSheets(x, y, z, relief.sheeting, this.sheet);
    const [width, height] = relief.block;
    sampleBlocks((x * 0.86 + z * 0.51) / width, y / height, (z * 0.86 - x * 0.51) / width, 7, this.blocks);
    const back = this.sheet.recess * relief.step + this.blocks.depth * relief.breaks;
    let distance = FAR;
    for (const part of parts) {
      const swell =
        (fieldNoise(x / relief.swellPeriod, y / relief.swellPeriod, z / relief.swellPeriod, part.seed) - 0.5) *
        2 *
        relief.swell;
      distance = smoothMin(
        distance,
        this.massDistance(part, x, y, z) + (back + swell) * part.share + this.splitDepth(part, x, y, z),
        this.blend
      );
    }
    return distance;
  }

  private massDistance(part: Placed, x: number, y: number, z: number): number {
    const { cos, sin, radii, squareness, planes } = part;
    const dx = x - part.x;
    const dz = z - part.z;
    const px = dx * cos - dz * sin;
    const py = y - part.y;
    const pz = dx * sin + dz * cos;
    const ax = Math.abs(px) / radii[0];
    const ay = Math.abs(py) / radii[1];
    const az = Math.abs(pz) / radii[2];
    const power = squareness - 1;
    const [wx, wy, wz] = [ax ** power, ay ** power, az ** power];
    const sum = wx * ax + wy * ay + wz * az;
    const level = sum ** (1 / squareness);
    let distance: number;
    if (level < 0.05) {
      distance = -Math.min(radii[0], radii[1], radii[2]);
    } else {
      const [gx, gy, gz] = [wx / radii[0], wy / radii[1], wz / radii[2]];
      distance = ((level - 1) * sum) / (level * Math.sqrt(gx * gx + gy * gy + gz * gz));
    }
    const round = this.relief.round * part.share;
    for (const { nx, ny, nz, reach } of planes) {
      distance = roundMax(distance, px * nx + py * ny + pz * nz - reach, round);
    }
    return distance;
  }

  private splitDepth(part: Placed, x: number, y: number, z: number): number {
    if (part.splits.length === 0) {
      return 0;
    }
    const { splitDepth, splitWidth } = this.relief;
    const dx = x - part.x;
    const dz = z - part.z;
    const px = dx * part.cos - dz * part.sin;
    const pz = dx * part.sin + dz * part.cos;
    const { period, reach } = SPLIT_WANDER;
    const wander = (fieldNoise(x / period, y / period, z / period, part.seed + 3) - 0.5) * reach;
    const ragged = this.relief.splitRagged ?? 0;
    let depth = 0;
    if (ragged === 0) {
      for (const { nx, nz, offset, shift } of part.splits) {
        const beyond = px * nx + pz * nz - offset + wander;
        const ramp = Math.min(1, Math.max(0, beyond / splitWidth + 0.5));
        depth += shift * ramp + splitDepth * part.share * Math.max(0, 1 - Math.abs(beyond) / splitWidth);
      }
      return depth;
    }
    const chip = (fieldNoise(x / SPLIT_CHIP.period, y / SPLIT_CHIP.period, z / SPLIT_CHIP.period, part.seed + 11) - 0.5) *
      SPLIT_CHIP.reach * ragged;
    const run = fieldNoise(x / SPLIT_RUN.period, (y / SPLIT_RUN.period) * SPLIT_RUN.rise, z / SPLIT_RUN.period, part.seed + 17);
    // Open stretches gape, closed ones leave only the step.
    const gape = 1 + ragged * Math.max(-0.95, (run - 0.45) * 3);
    const width = splitWidth * (0.5 + 0.5 * gape);
    for (const { nx, nz, offset, shift } of part.splits) {
      const beyond = px * nx + pz * nz - offset + wander + chip;
      const ramp = Math.min(1, Math.max(0, beyond / splitWidth + 0.5));
      depth += shift * ramp + splitDepth * part.share * Math.min(1, gape) * Math.max(0, 1 - Math.abs(beyond) / width);
    }
    return depth;
  }
}
