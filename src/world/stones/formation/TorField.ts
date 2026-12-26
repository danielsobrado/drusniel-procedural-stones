import { sampleSheets, type SheetSample, type StoneSheeting } from '../StoneSheeting';
import { benchDepth, benchShade, type BenchShape } from './BenchRelief';
import { sampleBlocks, type BlockSample } from './BlockRelief';
import type { SolidField } from './DualContour';
import type { Bounds } from './FormationField';
import { fieldNoise } from './FieldNoise';
import { raise } from '../../raise';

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
  /** How far sides rise in steep walls with level shoulders between them, 0 to 1, and the mean height of a wall. */
  readonly terraces?: number;
  readonly terraceHeight?: number;
  /** Depth of the gullies that run down the sides, and the distance between them. */
  readonly gullies?: number;
  readonly gullyPeriod?: number;
  /** Beds that break into large blocks and leave ledges between them. */
  readonly benches?: BenchShape;
}

const FAR = 1e3;
/** Smaller masses take proportionally shallower relief. */
const FULL_RELIEF = 2.6;
const LEAST_SHARE = 0.16;
/** Inside this share of its radii a mass counts as solid throughout. */
const HEART = 0.05;
/** Chips along the lips of a ragged fracture, and the lengths over which it opens and closes, in metres. */
const SPLIT_CHIP = { period: 0.33, reach: 0.24 } as const;
const SPLIT_RUN = { period: 1.3, rise: 0.6 } as const;
const SPLIT_WANDER = { period: 1.8, reach: 0.7 } as const;
/** Share of a terrace that is wall, and how unevenly walls follow each other and wander along the rock. */
const TERRACE = { wall: 0.66, uneven: 0.17, wander: 1.8, period: 9, faulted: 0.9 } as const;
/** Width of a gully beside the distance to the next, how it stretches upright, and its smaller side channels. */
const GULLY = { wide: 0.3, tall: 3.6, side: 0.38, share: 0.35 } as const;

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
  private readonly terraces: number;
  private readonly local: [number, number, number] = [0, 0, 0];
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
    this.terraces = (relief.terraces ?? 0) * (relief.terraceHeight ?? 0);
    this.slack = this.terraces + (relief.benches === undefined ? 0 : relief.benches.depth + relief.benches.fine.depth * 1.5 + relief.benches.fault.step) + (relief.gullies ?? 0) * (1 + GULLY.share) + relief.step * 1.25 + relief.breaks * 1.6 + relief.splitDepth + relief.swell + shift + (relief.blend ?? 0) / 2;
    this.blend = relief.blend ?? 0;
    this.proud = relief.swell + this.blend / 4 + this.terraces / 2;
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
    const back = this.benchAt(x, y, z);
    let distance = FAR;
    for (const part of parts) {
      distance = smoothMin(distance, this.quickDistance(part, x, y, z) + back * part.share, this.blend);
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
    const back = this.sheet.recess * relief.step + this.blocks.depth * relief.breaks + this.gullyAt(x, y, z) +
      this.benchAt(x, y, z);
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

  /** Distance to a carved mass. Its rounding is part of the shape of saved rocks. */
  private massDistance(part: Placed, x: number, y: number, z: number): number {
    const { radii, squareness } = part;
    const local = this.toLocal(part, x, y, z);
    const ax = Math.abs(local[0]) / radii[0];
    const ay = Math.abs(local[1]) / radii[1];
    const az = Math.abs(local[2]) / radii[2];
    const level = raise(raise(ax, squareness) + raise(ay, squareness) + raise(az, squareness), 1 / squareness);
    let distance: number;
    if (level < HEART) {
      distance = -Math.min(...radii);
    } else {
      const power = squareness - 1;
      const slope = Math.hypot(
        raise(ax / level, power) / radii[0],
        raise(ay / level, power) / radii[1],
        raise(az / level, power) / radii[2]
      );
      distance = (level - 1) / slope;
    }
    return this.breakOff(part, distance, local);
  }

  /** The same distance to within rounding, at half the cost, for the many questions about nearby rock. */
  private quickDistance(part: Placed, x: number, y: number, z: number): number {
    const { radii: [rx, ry, rz], squareness } = part;
    const local = this.toLocal(part, x, y, z);
    const ax = Math.abs(local[0]) / rx;
    const ay = Math.abs(local[1]) / ry;
    const az = Math.abs(local[2]) / rz;
    const power = squareness - 1;
    const [wx, wy, wz] = [raise(ax, power), raise(ay, power), raise(az, power)];
    const sum = wx * ax + wy * ay + wz * az;
    const level = raise(sum, 1 / squareness);
    if (level < HEART) {
      return this.breakOff(part, -Math.min(rx, ry, rz), local);
    }
    const [gx, gy, gz] = [wx / rx, wy / ry, wz / rz];
    return this.breakOff(part, ((level - 1) * sum) / (level * Math.sqrt(gx * gx + gy * gy + gz * gz)), local);
  }

  /**
   * Metres by which a height is moved so that a wall keeps the outline of its foot and a shoulder takes up the
   * slope. Shoulders start again higher up where the rock is faulted, so that none runs all the way round.
   */
  private terraceShift(x: number, y: number, z: number): number {
    const { terraceHeight = 1, sheeting: { tilt } } = this.relief;
    const { wall, uneven, wander, period } = TERRACE;
    const plain = (y + x * tilt[0] + z * tilt[1]) / terraceHeight + (fieldNoise(x / period, 3.5, z / period, 911) - 0.5) * wander +
      Math.min(1, Math.max(0, (fieldNoise(x / 5.3 + z / 7.1, 9.5, z / 5.3 - x / 9.7, 912) - 0.47) * 12)) * TERRACE.faulted;
    const phase = plain + uneven * Math.sin(plain * 2.3);
    const within = phase - Math.floor(phase);
    const risen = Math.max(0, (within - wall) / (1 - wall));
    // Some stretches keep their plain slope.
    const share = Math.min(1, Math.max(0, (fieldNoise(x / 6.1, y / 6.1, z / 6.1, 917) - 0.28) * 4));
    return (risen - within + wall / 2) * this.terraces * share;
  }

  /** Shade of the rock at a point, as a share of its usual tone; blocks between breaks differ. */
  public shadeAt(x: number, y: number, z: number): number {
    const { benches } = this.relief;
    return benches === undefined || benches.depth === 0 ? 0 : benchShade(x, y, z, benches) * benches.tint;
  }

  /** Ledges are wide enough to hold snow and people, so that the plain shape has them too. */
  private benchAt(x: number, y: number, z: number): number {
    const { benches } = this.relief;
    return benches === undefined ? 0 : benchDepth(x, y, z, benches);
  }

  /** Depth of the gullies at a point: narrow, winding and deepest where they have gathered. */
  private gullyAt(x: number, y: number, z: number): number {
    const { gullies = 0, gullyPeriod = 1 } = this.relief;
    if (gullies === 0) {
      return 0;
    }
    const channel = (period: number, seed: number): number => {
      const beside = Math.abs(fieldNoise(x / period, y / (period * GULLY.tall), z / period, seed) - 0.5) * 2;
      return Math.max(0, 1 - beside / GULLY.wide);
    };
    const gathered = fieldNoise(x / (gullyPeriod * 2.2), 7.5, z / (gullyPeriod * 2.2), 919);
    return gullies * (channel(gullyPeriod, 907) * (0.35 + 0.9 * gathered) + channel(gullyPeriod * GULLY.side, 913) * GULLY.share * gathered);
  }

  /** A point in the frame of a mass; the array is used again by the next call. */
  private toLocal({ x, y, z, cos, sin, share }: Placed, px: number, py: number, pz: number): readonly [number, number, number] {
    const dx = px - x;
    const dz = pz - z;
    this.local[0] = dx * cos - dz * sin;
    this.local[1] = py - y + (this.terraces > 0 ? this.terraceShift(px, py, pz) * share : 0);
    this.local[2] = dx * sin + dz * cos;
    return this.local;
  }

  private breakOff(part: Placed, distance: number, [px, py, pz]: readonly [number, number, number]): number {
    const round = this.relief.round * part.share;
    for (const { nx, ny, nz, reach } of part.planes) {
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
