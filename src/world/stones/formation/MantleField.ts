import type { SolidField } from './DualContour';
import type { Bounds } from './FormationField';
import { fieldNoise } from './FieldNoise';

/** Habit of a soft layer lying on rock. Lengths are in metres. */
export interface MantleForm {
  readonly cell: number;
  /** Height over which the layer feels for open sky; it rolls over edges by a share of this. */
  readonly roll: number;
  /** Openness at which the layer begins, and at which it is whole. */
  readonly hold: readonly [number, number];
  /** How far patches move that limit, and their size. */
  readonly fray: number;
  readonly patch: number;
  /** Uneven thickness, as a share of the depth, and the size of its cushions. */
  readonly lumps: number;
  readonly lump: number;
  /** Depth at which the layer's border passes into the rock. */
  readonly sink: number;
  /** Least height of the layer's rim over the rock, so that the two never lie in one plane. */
  readonly lip?: number;
  /** Largest gap in the rock that the layer closes. */
  readonly bridge: number;
  /** Reach over which corners of the rock are rounded off. */
  readonly round?: number;
}

/** The same layer when deep and settled: whole, smooth and hanging over every edge. */
export interface PillowForm extends Pick<MantleForm, 'cell' | 'hold' | 'fray' | 'lumps' | 'lump'> {
  /** Looking height, closed gaps and rounding, per metre of depth. */
  readonly roll: number;
  readonly bridge: number;
  readonly round: number;
}

/** Blend from torn patches at 0 to deep rounded pillows at 1. */
export function settleMantle(form: MantleForm, pillow: PillowForm, depth: number, amount: number): MantleForm {
  const mix = (from: number, to: number): number => from + (to - from) * amount;
  return {
    ...form,
    cell: mix(form.cell, pillow.cell),
    hold: [mix(form.hold[0], pillow.hold[0]), mix(form.hold[1], pillow.hold[1])],
    fray: mix(form.fray, pillow.fray),
    lumps: mix(form.lumps, pillow.lumps),
    lump: mix(form.lump, pillow.lump),
    roll: form.roll + pillow.roll * depth * amount,
    bridge: form.bridge + pillow.bridge * depth * amount,
    round: pillow.round * depth * amount
  };
}

export type RockDistance = (x: number, y: number, z: number) => number;

const CORNERS = [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1], [-1, -1, -1], [-1, 1, 1], [1, -1, 1], [1, 1, -1]] as const;
/** Share of the lip over which the rim rises. */
const LIP_RISE = 0.15;
const FINE_SHARE = 0.37;
const FINE_WEIGHT = 0.35;

function smoothstep(from: number, to: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

/** Moss or snow with a body: the rock's own field, raised wherever it lies open to the sky. */
export class MantleField<Part> implements SolidField<Part> {
  public readonly parts: readonly Part[];
  public readonly bounds: Bounds;
  public readonly slack: number;
  public readonly proud?: number;

  public constructor(
    private readonly rock: SolidField<Part>,
    private readonly around: RockDistance,
    private readonly form: MantleForm,
    private readonly depth: number,
    private readonly seed: number
  ) {
    const { min, max } = rock.bounds;
    this.parts = rock.parts;
    this.bounds = {
      min: [min[0] - depth, min[1] - depth, min[2] - depth],
      max: [max[0] + depth, max[1] + depth, max[2] + depth]
    };
    this.proud = rock.proud === undefined ? undefined : rock.proud + depth * (1 + form.lumps) + (form.lip ?? 0);
    this.slack = rock.slack + depth * (1 + form.lumps) + form.sink + form.bridge + (form.lip ?? 0);
  }

  public boxOf(part: Part, margin: number): ReturnType<SolidField<Part>['boxOf']> {
    return this.rock.boxOf(part, margin + this.depth);
  }

  public shape(x: number, y: number, z: number, parts: readonly Part[]): number {
    return this.rock.shape(x, y, z, parts);
  }

  public surface(x: number, y: number, z: number, parts: readonly Part[]): number {
    const { rock, form, depth, seed } = this;
    const { roll, hold, fray, patch, lumps, lump, sink, bridge, lip = 0 } = form;
    const plain = rock.shape(x, y, z, parts);
    const most = depth * (1 + lumps) + bridge + lip;
    // Too far out for relief to matter: no need to carve the rock here.
    if (rock.proud !== undefined && plain - rock.proud > most) {
      return plain - rock.proud + sink;
    }
    const carved = rock.surface(x, y, z, parts);
    if (carved < -sink * 2 || carved > most) {
      return carved + sink;
    }
    const free = rock.shape(x, y + roll, z, parts);
    if ((free - plain) / roll + fray < hold[0]) {
      return carved + sink;
    }
    const open = (Math.min(free, this.around(x, y + roll, z)) - plain) / roll;
    const amount = smoothstep(hold[0], hold[1], open + (this.noise(x / patch, y / patch, z / patch, seed) - 0.5) * 2 * fray);
    const cushion = this.noise(x / lump, y / lump, z / lump, seed + 9);
    const thickness = depth * (1 + (cushion - 0.5) * 2 * lumps) * amount - sink * (1 - amount);
    const rim = lip === 0 ? 0 : lip * Math.max(-1, Math.min(1, thickness / (lip * LIP_RISE)));
    // Narrow cracks close under the layer, wide ones stay open.
    const base = carved - Math.min(bridge, Math.max(0, carved - plain)) * amount;
    return base + (amount > 0 ? this.corner(x, y, z, plain, parts) * amount : 0) - thickness - rim;
  }

  /** How far a corner stands out from the mean of the rock around it; 0 on flat faces. */
  private corner(x: number, y: number, z: number, plain: number, parts: readonly Part[]): number {
    const { round = 0 } = this.form;
    if (round === 0) {
      return 0;
    }
    let mean = 0;
    for (const [dx, dy, dz] of CORNERS) {
      mean += this.rock.shape(x + dx * round, y + dy * round, z + dz * round, parts) / CORNERS.length;
    }
    return Math.min(this.depth, Math.max(0, mean - plain));
  }

  private noise(x: number, y: number, z: number, seed: number): number {
    const broad = fieldNoise(x, y, z, seed);
    const fine = fieldNoise(x / FINE_SHARE, y / FINE_SHARE, z / FINE_SHARE, seed + 5);
    return broad * (1 - FINE_WEIGHT) + fine * FINE_WEIGHT;
  }
}
