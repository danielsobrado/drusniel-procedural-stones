import { MASSIF_CONFIG } from '../../config/massifConfig';
import { raise } from '../raise';
import { splitCreases } from '../stones/formation/CreaseNormals';
import { sampleBlocks, type BlockSample } from '../stones/formation/BlockRelief';
import { meshField, type SolidField } from '../stones/formation/DualContour';
import { fieldNoise } from '../stones/formation/FieldNoise';
import type { Bounds } from '../stones/formation/FormationField';
import { dress } from '../stones/formation/FormationMesh';
import type { StoneMeshData } from '../stones/StoneGeometry';
import { benchDepth, benchShade, type BenchShape } from '../stones/formation/BenchRelief';
import { sampleSheets, type SheetSample, type StoneSheeting } from '../stones/StoneSheeting';

const DEGREE = Math.PI / 180;
/** Most vertices that 16-bit indices reach. */
const MOST = 65535;
/** A mark just short of a whole layer of snow, as that has a border of its own. */
const WHOLE = 0.98;
/** Openness to the sky at which snow and scree begin to lie, and lie everywhere. */
const LIES = [0.42, 0.66] as const;
/** Folds sharper than this, as a cosine, stay hard. */
const SMOOTH = Math.cos(MASSIF_CONFIG.mesh.crease * DEGREE);
/** Bedding of rock whose joints are part of its shape alone. */
const UNDRAWN = -1;
/** Height over which slabs come out of the foot of the slope. */
const RISEN = 5;
/** Reach over which the parts of the slope run into each other, in metres. */
const BLEND = 6;

/** A mountainside round one side of a stage. */
export interface MassifControls {
  /** Mean height of its crest; 0 for none. */
  readonly height: number;
  /** Distance of its foot from the middle of the stage. */
  readonly start: number;
  /** Where it stands and how much of the horizon it takes, in degrees. */
  readonly bearing: number;
  readonly arc: number;
  /** How far slabs stand out of the slope, as a share of the usual. */
  readonly crags: number;
  /** Snow in its gullies and on its foot, 0 to 1. */
  readonly snow: number;
}

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));
const smooth = (value: number): number => {
  const t = clamp01(value);
  return t * t * (3 - 2 * t);
};
const smoothMax = (a: number, b: number, reach: number): number => Math.max(a, b) + Math.max(0, reach - Math.abs(a - b)) ** 2 / (4 * reach);

/** The slope at a spot: its height, metres along it from its middle, and the share of its rock that stands out there. */
interface Slope {
  readonly risen: number;
  readonly along: number;
  readonly rocky: number;
}

/** The mountainside as a solid. Its plain shape runs along the outsides of the slabs; everything else cuts into it. */
export class MassifField implements SolidField<number> {
  public readonly parts = [0];
  public readonly bounds: Bounds;
  public readonly slack: number;
  public readonly proud = 0;
  /** Seen from afar, steps that its mesh cannot follow would turn into dark spikes. */
  public readonly soft = MASSIF_CONFIG.mesh.soft;
  private readonly stand: number;
  private readonly bearing: number;
  private readonly sheeting: StoneSheeting;
  private readonly benches: BenchShape;
  /** Side of the summit. */
  private readonly side: 1 | -1;
  private readonly block: BlockSample = { depth: 0, joint: 0, seam: 0 };
  private readonly sheet: SheetSample = { recess: 0, below: 0, open: 0 };

  public constructor(private readonly seed: number, private readonly controls: MassifControls) {
    const { slabs, breaks, beds, benches, slope, mesh } = MASSIF_CONFIG;
    this.benches = { ...benches, seed };
    this.stand = slabs.stand * controls.crags;
    this.bearing = controls.bearing * DEGREE;
    this.side = fieldNoise(0.5, 0.5, 0.5, seed + 27) < 0.5 ? 1 : -1;
    this.sheeting = { thickness: beds.thickness, wander: 0.7, sag: 0, centre: [0, 0], tilt: [0.16, -0.1], open: 0.8 };
    this.slack = this.stand + beds.step * 1.3 + breaks.reduce((sum, { depth }) => sum + depth * 1.6, 0) + benches.depth + benches.fine.depth * 1.5 + benches.fault.step;
    const far = controls.start * (1 + slope.wander[1]) + slope.spurs[1] + (controls.height * (2 * (1 + slope.crest[1]) * (1 + MASSIF_CONFIG.summit.rise) / Math.tan(slope.rise * DEGREE) + slope.ridge + MASSIF_CONFIG.ends.back)) + BLEND * 2;
    const half = Math.min(Math.PI, (controls.arc / 2 + MASSIF_CONFIG.ends.over) * DEGREE);
    const near = controls.start * (1 - slope.wander[1]) - this.stand;
    const spots = Array.from({ length: 49 }, (_, at) => this.bearing + (at / 24 - 1) * half).flatMap((angle) =>
      [near, far].map((away) => [Math.sin(angle) * away, Math.cos(angle) * away])
    );
    const end = (pick: (...values: number[]) => number, axis: 0 | 1): number => pick(...spots.map((spot) => spot[axis]));
    this.bounds = {
      min: [end(Math.min, 0), -mesh.buried, end(Math.min, 1)],
      max: [end(Math.max, 0), controls.height * (1 + slope.crest[1] / 2) * (1 + MASSIF_CONFIG.summit.rise) + this.stand, end(Math.max, 1)]
    };
  }

  public boxOf(_: number, margin: number): readonly [readonly [number, number, number], readonly [number, number, number]] {
    const { min, max } = this.bounds;
    return [[min[0] - margin, min[1] - margin, min[2] - margin], [max[0] + margin, max[1] + margin, max[2] + margin]];
  }

  private slopeAt(x: number, z: number): Slope {
    const { slope, ends, summit } = MASSIF_CONFIG;
    const { start, height, arc } = this.controls;
    const away = Math.hypot(x, z);
    const turn = Math.atan2(x, z) - this.bearing;
    const angle = turn - Math.round(turn / (2 * Math.PI)) * 2 * Math.PI;
    const [ringX, ringZ] = away < 1e-6 ? [0, 0] : [(x / away) * start, (z / away) * start];
    const ring = (period: number, salt: number): number => fieldNoise(ringX / period, 0.5, ringZ / period, this.seed + salt);
    const beyond = smooth((Math.abs(angle) - (arc / 2) * DEGREE) / (ends.over * DEGREE));
    const spur = Math.abs(ring(slope.spurs[0], 23) - 0.5) * 2;
    const foot = start * (1 + (ring(slope.wander[0], 21) - 0.5) * 2 * slope.wander[1]) - (1 - spur) * slope.spurs[1] * 0.5 + spur * slope.spurs[1] + beyond * ends.back * height;
    const depth = away - foot;
    const gentle = depth * Math.tan(slope.foot * DEGREE);
    const gathered = height * slope.gathered;
    const steep = gathered + (depth - gathered / Math.tan(slope.foot * DEGREE)) * Math.tan(slope.rise * DEGREE);
    // The summit stands off the middle, across from the pass, so that the skyline leans.
    const hump = (side: number): number => Math.exp(-(((angle / (arc * DEGREE) - side * summit.aside) / summit.wide) ** 2));
    const leaning = 1 + summit.rise * hump(this.side) - summit.pass * hump(-this.side);
    const crest = height * leaning * (1 - (1 - ends.least) * beyond) * (1 + (ring(slope.crest[0], 25) - 0.5) * 2 * slope.crest[1] + (ring(slope.crest[0] * 0.31, 26) - 0.5) * slope.crest[1] * 0.5);
    const risen = -smoothMax(-smoothMax(gentle, steep, BLEND), -crest, BLEND);
    // Behind the crest it falls off in a plain slope, which nobody looks at from the stage.
    const over = depth - crest / Math.tan(slope.rise * DEGREE) - height * slope.ridge - BLEND;
    const bare = smooth(over / BLEND + 1);
    return { risen: -smoothMax(-risen, over * Math.tan(slope.rise * DEGREE) - crest, BLEND), along: angle * (start + height * 0.5), rocky: (1 - beyond) * (1 - bare) };
  }

  /** Share of the way from the slope up to its normal. */
  private lean(risen: number): number {
    const { slope } = MASSIF_CONFIG;
    const share = smooth(risen / (this.controls.height * slope.gathered) - 0.5);
    return Math.cos((slope.foot + (slope.rise - slope.foot) * share) * DEGREE);
  }

  public shape(x: number, y: number, z: number): number {
    const { risen } = this.slopeAt(x, z);
    return (y - risen) * this.lean(risen) - this.stand;
  }

  /** Metres by which rock stands out of the slope. */
  public standing(x: number, y: number, z: number, { along, rocky } = this.slopeAt(x, z)): number {
    if (rocky === 0) {
      return 0;
    }
    const { slabs } = MASSIF_CONFIG;
    const { block, seed } = this;
    const warp = (fieldNoise(x / 11, y / 11, z / 11, seed + 31) - 0.5) * 0.7;
    const u = (along + y * slabs.lean) / slabs.size[0] + warp;
    const v = y / slabs.size[1] + warp * 0.6;
    sampleBlocks(u, v, 0.5, seed + 33, block);
    const present = smooth((fieldNoise(u * 0.9, v * 0.9, 4.5, seed + 35) - slabs.missing) * 5);
    // Slabs end in steep sides, and narrow gullies part them.
    const side = raise(smooth(block.joint / slabs.gully), 0.6);
    return this.stand * rocky * clamp01(1.05 - block.depth * 0.7) * side * present * (0.35 + 0.65 * smooth(y / RISEN));
  }

  public surface(x: number, y: number, z: number): number {
    const { breaks, beds } = MASSIF_CONFIG;
    const slope = this.slopeAt(x, z);
    const { risen } = slope;
    const standing = this.standing(x, y, z, slope);
    const share = clamp01(standing / 2);
    let back = 0;
    if (share > 0) {
      sampleSheets(x, y, z, this.sheeting, this.sheet);
      back = this.sheet.recess * beds.step + benchDepth(x, y, z, this.benches);
      for (const [index, { size: [wide, high], depth }] of breaks.entries()) {
        sampleBlocks((x * 0.86 + z * 0.51) / wide, y / high, (z * 0.86 - x * 0.51) / wide, this.seed + 41 + index, this.block);
        back += this.block.depth * depth;
      }
    }
    return (y - risen) * this.lean(risen) - standing + back * share;
  }

  /** Shade of its rock at a point, as a share of the usual tone. */
  public shadeAt(x: number, y: number, z: number): number {
    return benchShade(x, y, z, this.benches) * this.benches.tint;
  }

  /** Height of the ground on it at a spot; below the floor where it has not begun. */
  public heightAt(x: number, z: number): number {
    const { risen } = this.slopeAt(x, z);
    let y = risen + this.stand / this.lean(risen);
    for (let step = 0; step < 60 && y > -1; step += 1) {
      const over = this.surface(x, y, z);
      if (over < 0.05) {
        break;
      }
      y -= over * 0.7;
    }
    return y;
  }
}

/** Mesh a mountainside. A finer `detail` than 1 takes more triangles. */
export function generateMassif(seed: number, controls: MassifControls, detail = 1): StoneMeshData {
  const { mesh: { cell: usual }, gathers } = MASSIF_CONFIG;
  const field = new MassifField(seed, controls);
  const { bounds } = field;
  let cell = usual / detail;
  for (;;) {
    const net = meshField(field, cell, bounds.min[1]);
    const creased = splitCreases(net, SMOOTH);
    if (creased.positions.length / 3 > MOST) {
      cell *= 1.15;
      continue;
    }
    const mesh = dress(creased, 'block', {
      index: { distance: (x, y, z) => field.surface(x, y, z) },
      shade: (x, y, z) => field.shadeAt(x, y, z),
      seed, height: controls.height, moss: 0, openGround: true, bedding: UNDRAWN
    });
    const mosses = mesh.mosses.map((_, vertex) => {
      const at = vertex * 3;
      const [x, y, z] = [mesh.positions[at], mesh.positions[at + 1], mesh.positions[at + 2]];
      const lies = smooth((mesh.normals[at + 1] - LIES[0]) / (LIES[1] - LIES[0]));
      return -WHOLE * controls.snow * lies * (1 - smooth((field.standing(x, y, z) - gathers.below) / gathers.over));
    });
    return { ...mesh, mosses };
  }
}
