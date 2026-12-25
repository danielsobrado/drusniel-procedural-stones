import {
  FORMATION_CONFIG,
  type FormationConfig,
  type FormationControls,
  type FormationId,
  type FormationPart,
  type FormationSpec
} from '../../../config/formationConfig';
import { StoneRandom } from '../StoneRandom';
import { normalize, type Vector3 } from '../faceted/ConvexCut';
import type { RockBlock } from './BlockNet';
import type { CrownCut, FormationBody, Segment, Shaft } from './FormationField';
import { jointPlan } from './JointPlan';
import { planCells, type PlanCell, type PlanSide } from './PlanCells';
import { ShaftIndex } from './ShaftIndex';
import { fractureRelief, windBodies, windRelief, windWaist } from './WindLayout';
import type { WindHole, WindRelief } from './WindRelief';
import { raise } from '../../raise';

const TWO_PI = Math.PI * 2;
const SEED_LIMIT = 0x7fffffff;
const MERGE = [0.45, 0.02] as const;
/** Terraces step down faster at the ends than in front. */
const SIDE_STEP = 0.6;
/** How far each bed runs in under the one above it, in terrace depths. */
const BED_OVERLAP = 1.3;
const BED_SINK = 0.25;
/** Bottom of every polygonal column, and a drum length that never ends above it. */
const PRISM_FOOT = -0.4;
/** How far loose rock runs out past the rock itself, in column widths. */
const SCREE_FAN = 0.3;
const FAR_BELOW = 100;
/** Columns are drawn in one piece, without cross-joints, below this mesh density. */
const JOINTED_DETAIL = 0.3;
/** Half height and edge wear of loose blocks, as shares of their width. */
const LOOSE_FLAT = [0.35, 0.75] as const;
const LOOSE_BEVEL = 0.08;
/** Towers farther apart than this many widths stand alone. */
const CURTAIN_SPREAD = 1;
/** Level room a person needs, and how uneven it may be. */
const STAND_ROOM = 0.35;
const STAND_STEP = 0.06;
const STAND_CLEARANCE = 1.1;
const STAND_TRIES = 220;

type Range = readonly [number, number];

/** A place a person can stand, for scale. */
export interface FormationStand {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** Loose or packed blocks meshed as one piece. */
export interface BlockGroup {
  readonly part: FormationPart;
  readonly blocks: readonly RockBlock[];
}

export interface FormationPlan {
  readonly bodies: readonly FormationBody[];
  readonly groups: readonly BlockGroup[];
  /** Every upright shaft, blocks included, for questions about the whole rock. */
  readonly index: ShaftIndex;
  readonly stand: FormationStand;
}

function pick(random: StoneRandom, [from, to]: Range): number {
  return random.range(from, to);
}

function lerp([from, to]: Range, amount: number): number {
  return from + (to - from) * amount;
}

/** Outward sides of an irregular polygon around the origin. */
function roughSides(random: StoneRandom, count: number, radiusX: number, radiusZ: number): PlanSide[] {
  const turn = random.range(0, TWO_PI);
  return Array.from({ length: count }, (_, index) => {
    const angle = turn + ((index + random.signed(0.3)) / count) * TWO_PI;
    const nx = Math.cos(angle);
    const nz = Math.sin(angle);
    return { nx, nz, reach: Math.hypot(nx * radiusX, nz * radiusZ) * random.range(0.72, 0.98) };
  });
}

/** Distance from the axis to the farthest corner of a polygon given by ordered sides. */
function cornerRadius(sides: readonly PlanSide[]): number {
  return sides.reduce((most, side, index) => {
    const next = sides[(index + 1) % sides.length];
    const cross = side.nx * next.nz - side.nz * next.nx;
    if (Math.abs(cross) < 0.05) {
      return most;
    }
    return Math.max(
      most,
      Math.hypot(
        (side.reach * next.nz - next.reach * side.nz) / cross,
        (next.reach * side.nx - side.reach * next.nx) / cross
      )
    );
  }, 0);
}

function translated(shaft: Omit<Shaft, 'radius'>, plan: number): Shaft {
  const shift = shaft.segments.reduce(
    (most, { shiftX, shiftZ, inset }) => Math.max(most, Math.hypot(shiftX, shiftZ) - inset),
    0
  );
  return { ...shaft, radius: plan + shift + shaft.flare };
}

type ScreeForm = FormationConfig['layout']['scree'] & { readonly flat?: Range; readonly bevel?: number };

/** Turn formation controls into bodies and blocks, front towards positive z. */
class FormationPlanner {
  private readonly random: StoneRandom;
  private readonly bodies: FormationBody[] = [];
  private readonly groups: BlockGroup[] = [];
  private readonly prismShafts: Shaft[] = [];
  private readonly root = -FORMATION_CONFIG.mesh.root;
  private readonly wind: WindRelief | undefined;
  private holes: readonly WindHole[] = [];

  public constructor(
    private readonly controls: FormationControls,
    seed: number
  ) {
    this.random = StoneRandom.fromSeed(seed).fork('formation');
    this.wind = windRelief(controls, this.random.fork('wind'));
  }

  public fluted(): FormationPlan {
    const { controls } = this;
    const { backRow } = FORMATION_CONFIG.layout;
    const columns = Math.round(controls.columns);
    const behind = Math.floor(columns * backRow.share);
    const inFront = columns - behind;
    const step = controls.columnWidth * controls.spread;
    this.holes = this.openings(step);
    this.stackRow('front', inFront, step, 0, 1);
    this.stackRow('back', behind, step * 1.12, -controls.columnWidth * backRow.offset, backRow.height);

    const rowHalf = (Math.max(1, inFront) * step) / 2;
    const half = rowHalf + this.shoulders(rowHalf);
    const reach = this.terraces(half);
    const index = this.index();
    const front = controls.columnWidth * 0.42;
    const stand = this.standNear(index, half * 0.45, front + controls.ledgeDepth);
    const fan = controls.columnWidth * SCREE_FAN;
    this.rubble(index, stand, half + reach * SIDE_STEP + fan, front - controls.columnWidth, front + reach + fan);
    return this.plan(index, stand);
  }

  /** An authored desert scene: rounded masses carved by one stack of beds, with slabs fallen round them. */
  public weathered(spec: FormationSpec): FormationPlan {
    const { controls } = this;
    const { relief, slab, calm } = FORMATION_CONFIG.layout.wind;
    const random = this.random.fork('weathered');
    // Joints take the place of the rounded relief.
    const soft = 1 - controls.fracture;
    this.bodies.push(
      ...windBodies(
        spec,
        controls,
        {
          seed: random.integer(0, SEED_LIMIT),
          fluting: controls.fluting,
          fluteFrequency: controls.fluteFrequency,
          breaks: controls.erosion * relief.breaks * soft,
          blockWidth: relief.block[0],
          blockHeight: relief.block[1],
          crackDepth: controls.cracks > 0 ? relief.crack * soft : 0,
          crackShare: controls.cracks * 0.55,
          topRelief: relief.top * (1 - controls.walkability * 0.7),
          warp: relief.warp * (1 - controls.fracture * 0.75),
          swell: controls.erosion * relief.swell * soft + controls.calm * calm.swell,
          swellPeriod: controls.calm > 0 ? calm.swellPeriod : undefined,
          wind: this.wind,
          fracture: fractureRelief(controls, this.random.fork('fracture'))
        },
        random
      )
    );
    const index = this.index();
    const shafts = this.bodies.flatMap((body) => (body.distant ? [] : body.shafts));
    const reachOf = (axis: 'x' | 'z'): number => Math.max(...shafts.map((shaft) => Math.abs(shaft[axis]) + shaft.radius));
    const [halfX, halfZ] = [reachOf('x'), reachOf('z')];
    const stand = this.standNear(index, halfX * 0.3, halfZ);
    // Slabs gather round rock that stands on the sand, not below roofs.
    const grounded = this.index(({ foot }) => foot <= 0);
    this.rubble(grounded, stand, halfX + slab.fan, -halfZ, halfZ + slab.fan, { ...FORMATION_CONFIG.layout.scree, ...slab });
    return this.plan(index, stand);
  }

  /** Openings through a row of towers, each beside the middle of one. */
  private openings(step: number): WindHole[] {
    const { arches, height, columnWidth } = this.controls;
    return Array.from({ length: Math.round(arches) }, (_, index) => ({
      x: (index - (arches - 1) / 2) * step,
      y: height * 0.24,
      z: 0,
      alongX: 0,
      alongZ: 1,
      halfWidth: columnWidth * 0.2,
      halfHeight: height * 0.16
    }));
  }

  public prismatic(): FormationPlan {
    const { columns, columnWidth, spread, height, heightVariation } = this.controls;
    const { prism } = FORMATION_CONFIG.layout;
    const size = columnWidth * spread;
    const count = Math.round(columns) * prism.perColumn;
    const radius = Math.sqrt((count * size * size) / Math.PI);
    const cells = planCells(
      {
        minX: -radius * 1.35,
        maxX: radius * 1.35,
        minZ: -radius,
        maxZ: radius,
        sizeX: size,
        sizeZ: size * 0.87,
        jitter: prism.jitter,
        gap: prism.gap
      },
      this.random.fork('prisms')
    );
    const lean = this.random.fork('lean');
    const [leanX, leanZ] = [lean.signed(this.controls.lean), lean.signed(this.controls.lean)];
    // Clusters break off at their own level, which leaves sheer drops between them.
    const plateaus = Array.from({ length: prism.plateaus }, (_, index) => {
      const stream = this.random.fork(`plateau:${index}`);
      const angle = index * 2.4 + stream.signed(0.5);
      const reach = Math.sqrt(index / prism.plateaus) * radius * 1.05;
      const level = Math.max(0.05, 1 - prism.fall * raise(index / (prism.plateaus - 1), 0.8) + stream.signed(0.1));
      return {
        x: Math.cos(angle) * reach * 1.2,
        z: Math.sin(angle) * reach - radius * 0.35,
        top: height * level,
        slopeX: stream.signed(prism.slope),
        slopeZ: stream.signed(prism.slope)
      };
    });
    const blocks: RockBlock[] = [];
    for (const cell of cells) {
      const { random } = cell;
      if (Math.hypot(cell.x / 1.25, cell.z) / radius > 1 + random.signed(0.1)) {
        continue;
      }
      const cluster = plateaus.reduce((best, candidate) =>
        Math.hypot(cell.x - candidate.x, cell.z - candidate.z) < Math.hypot(cell.x - best.x, cell.z - best.z)
          ? candidate
          : best
      );
      const snapped = random.chance(heightVariation * 0.45) ? random.range(0.45, 0.85) : 1;
      const run = (cell.x - cluster.x) * cluster.slopeX + (cell.z - cluster.z) * cluster.slopeZ;
      const stepped = Math.round((cluster.top * snapped + run) / prism.step) * prism.step;
      const top = Math.max(0.15, stepped + random.signed(heightVariation * 0.12));
      blocks.push(...this.column(cell, top, leanX, leanZ));
    }
    const index = this.index();
    this.groups.push({ part: 'prism', blocks });
    this.fallenPrisms(index, radius, size);
    const stand = this.standNear(index, radius * 0.4, radius * 0.6);
    this.rubble(index, stand, radius * 1.25, -radius, radius);
    return this.plan(index, stand);
  }

  /** One polygonal column, split into drums by its cross-joints. */
  private column(cell: PlanCell, top: number, leanX: number, leanZ: number): RockBlock[] {
    const { prism } = FORMATION_CONFIG.layout;
    const { random } = cell;
    this.prismShafts.push(
      this.bedShaft(cell, top, this.root, {
        tilt: 0,
        edgeRound: 0,
        crownRound: 0,
        seal: 0,
        gap: 0,
        segments: [],
        leanX,
        leanZ
      })
    );
    const axis = normalize([leanX, 1, leanZ]);
    const blocks: RockBlock[] = [];
    let high = top;
    let upper: Vector3 = normalize([random.signed(0.08), 1, random.signed(0.08)]);
    while (high > PRISM_FOOT) {
      const crown = high === top;
      // Joints come close together in places and stay away in others.
      const jointed = this.controls.cracks > 0 && this.controls.detail >= JOINTED_DETAIL;
      const length = jointed ? lerp(prism.drum, raise(random.next(), 1.8)) / (0.4 + this.controls.cracks) : FAR_BELOW;
      const low = Math.max(high - length, PRISM_FOOT);
      const lower: Vector3 = normalize([random.signed(prism.jointTilt), 1, random.signed(prism.jointTilt)]);
      const middle = (high + low) / 2;
      blocks.push({
        seed: random.integer(0, SEED_LIMIT),
        centre: [cell.x + leanX * (middle - this.root), middle, cell.z + leanZ * (middle - this.root)],
        sides: cell.sides.map((side) => ({ ...side, reach: side.reach - random.next() * prism.slip })),
        halfHeight: (high - low) / 2,
        axis,
        bevel: prism.round * random.range(0.5, 1.6),
        chips: crown ? random.integer(0, 2) : random.chance(0.3) ? 1 : 0,
        chipDepth: crown ? 0.3 : 0.16,
        joined: { top: crown ? undefined : upper, bottom: lower, width: prism.jointWidth },
        dome: crown ? random.signed(prism.dome) : 0
      });
      high = low;
      upper = lower;
    }
    return blocks;
  }

  /** Lengths of column that have toppled and lie at the foot. */
  private fallenPrisms(index: ShaftIndex, radius: number, size: number): void {
    const { rubble } = this.controls;
    const blocks = Array.from({ length: Math.round(16 * rubble) }, (_, item): RockBlock | undefined => {
      const random = this.random.fork(`fallen:${item}`);
      const angle = random.range(-0.5, Math.PI + 0.5);
      const reach = radius * random.range(0.95, 1.4);
      const x = Math.cos(angle) * reach * 1.2;
      const z = Math.sin(angle) * reach;
      if (index.topAt(x, z) > 0) {
        return undefined;
      }
      const yaw = random.range(0, TWO_PI);
      const width = size * random.range(0.42, 0.5);
      return {
        seed: random.integer(0, SEED_LIMIT),
        centre: [x, width * 0.75, z],
        sides: roughSides(random, 6, width, width),
        halfHeight: random.range(0.35, 1.1),
        axis: normalize([Math.cos(yaw), random.range(0, 0.3), Math.sin(yaw)]),
        bevel: FORMATION_CONFIG.layout.prism.round,
        chips: 3,
        chipDepth: 0.4
      };
    }).filter((block): block is RockBlock => block !== undefined);
    this.groups.push({ part: 'prism', blocks });
  }

  private index(keep: (shaft: Shaft) => boolean = () => true): ShaftIndex {
    const reach = Math.max(...FORMATION_CONFIG.surface.occlusion.map(([distance]) => distance));
    const packed = this.prismShafts.length > 0 ? [this.prismShafts] : [];
    return new ShaftIndex([...this.bodies.map(({ shafts }) => shafts.filter(keep)), ...packed], reach);
  }

  /** The nearest low, level place to a wanted spot. */
  private standNear(index: ShaftIndex, x: number, z: number): FormationStand {
    const highest = this.controls.height * 0.4;
    for (let step = 0; step < STAND_TRIES; step += 1) {
      const angle = step * 2.4;
      const reach = Math.sqrt(step) * 0.22;
      const spot = { x: x + Math.cos(angle) * reach, z: z + Math.sin(angle) * reach };
      const y = index.topAt(spot.x, spot.z);
      const level = [0, 1, 2, 3, 4, 5].every((turn) => {
        const around = (turn / 6) * TWO_PI;
        return (
          Math.abs(index.topAt(spot.x + Math.cos(around) * STAND_ROOM, spot.z + Math.sin(around) * STAND_ROOM) - y) <
          STAND_STEP
        );
      });
      if (y > 0 && y < highest && level) {
        return { ...spot, y };
      }
    }
    return { x, y: index.topAt(x, z), z };
  }

  private plan(index: ShaftIndex, stand: FormationStand): FormationPlan {
    return { bodies: this.bodies, groups: this.groups.filter(({ blocks }) => blocks.length > 0), index, stand };
  }

  private addBody(part: FormationPart, label: string, shafts: readonly Shaft[]): void {
    if (shafts.length === 0) {
      return;
    }
    const { cleft, fluting, fluteFrequency, erosion, cracks, walkability } = this.controls;
    const share = FORMATION_CONFIG.relief[part];
    const random = this.random.fork(`body:${label}`);
    this.bodies.push({
      part,
      shafts:
        part === 'stack'
          ? shafts.map((shaft) => ({ ...shaft, waist: windWaist(this.controls, shaft.top, shaft.radius, shaft.radius) }))
          : shafts,
      merge: part === 'stack' ? lerp(MERGE, cleft) : 0,
      holes: part === 'stack' ? this.holes : [],
      relief: {
        seed: random.integer(0, SEED_LIMIT),
        fluting: fluting * share.flute,
        fluteFrequency,
        breaks: erosion * share.breaks,
        blockWidth: share.block[0],
        blockHeight: share.block[1],
        crackDepth: cracks > 0 ? share.crack : 0,
        crackShare: cracks * 0.55,
        topRelief: share.top * (1 - walkability * 0.7),
        warp: share.warp,
        wind: this.wind
      }
    });
  }

  private stackRow(label: string, count: number, step: number, depth: number, scale: number): void {
    const { height, heightVariation, columnWidth, spread } = this.controls;
    const random = this.random.fork(`row:${label}`);
    const peak = random.range(0.5, 0.68);
    let previous: { x: number; z: number; height: number } | undefined;
    for (let index = 0; index < count; index += 1) {
      const stream = random.fork(`stack:${index}`);
      const share = count === 1 ? peak : index / (count - 1);
      const fall = Math.abs(share - peak) / Math.max(peak, 1 - peak);
      const level = 1 - heightVariation * (0.72 * raise(fall, 1.4) + 0.42 * stream.next());
      const width = columnWidth * (0.72 + 0.28 * level) * stream.range(0.84, 1.16);
      const tower = {
        x: (index - (count - 1) / 2) * step + stream.signed(step * 0.12),
        z: depth + stream.signed(columnWidth * 0.2) - fall * columnWidth * 0.25,
        height: Math.max(0.6, height * scale * level)
      };
      this.stack(`${label}:${index}`, stream, tower.x, tower.z, tower.height, width / 2);
      if (previous !== undefined && spread < CURTAIN_SPREAD) {
        this.curtain(
          `${label}:${index}:join`,
          stream.fork('join'),
          (previous.x + tower.x) / 2,
          (previous.z + tower.z) / 2 - columnWidth * 0.22,
          Math.min(previous.height, tower.height),
          step
        );
      }
      previous = tower;
    }
  }

  /**
   * A tower: a tapering body with buttresses that share its root, draw in with it
   * and break off at descending shoulders. Slimmer ribs split off the buttresses.
   */
  private stack(label: string, random: StoneRandom, x: number, z: number, height: number, radius: number): void {
    const { companions, rib } = FORMATION_CONFIG.layout;
    const { lean, taper } = this.controls;
    const leanX = random.signed(lean);
    const leanZ = random.signed(lean * 0.6);
    const count = random.integer(...companions.count);
    const base = this.rootLevel(height);
    const shafts = [this.towerShaft(random.fork('main'), x, z, height, height, radius * rib.body, leanX, leanZ)];
    const buttress = (stream: StoneRandom, angle: number, reach: number, size: number, top: number): void => {
      const [dx, dz] = [Math.cos(angle) * reach * radius, Math.sin(angle) * reach * radius];
      const inwards = (taper * rib.inwards) / height;
      shafts.push(
        this.towerShaft(stream, x + dx, z + dz, top, height, size * radius, leanX - dx * inwards, leanZ - dz * inwards, angle)
      );
    };
    const turn = random.range(0, TWO_PI);
    for (let index = 0; index < count; index += 1) {
      const stream = random.fork(`companion:${index}`);
      const angle = turn + ((index + stream.signed(0.22)) / count) * TWO_PI;
      const reach = pick(stream, companions.reach);
      const size = pick(stream, companions.radius);
      // Tall buttresses alternate with low ones, which leaves shoulders between them.
      const level = index % 2 === 0 ? stream.range(0.55, 1) : stream.range(0, 0.6);
      const top = base + (height - base) * lerp(companions.height, level);
      buttress(stream, angle, reach, size, top);
      if (stream.chance(rib.chance)) {
        const split = stream.fork('rib');
        const side = split.chance(0.5) ? 1 : -1;
        const low = base + (top - base) * pick(split, rib.height);
        buttress(split, angle + side * split.range(0.2, 0.42), reach + size * rib.offset, size * pick(split, rib.radius), low);
      }
    }
    this.addBody('stack', label, shafts);
  }

  /** Height at which towers rise out of the terraces. */
  private rootLevel(height: number): number {
    const { ledgeLevels, ledgeHeight } = this.controls;
    return Math.min(ledgeLevels * ledgeHeight, height * 0.5);
  }

  /** Lower rock that joins two neighbouring towers behind the cleft between them. */
  private curtain(label: string, random: StoneRandom, x: number, z: number, height: number, width: number): void {
    const base = this.rootLevel(height);
    const shafts = [-0.3, 0.32].map((side, index) => {
      const stream = random.fork(`curtain:${index}`);
      const top = base + (height - base) * stream.range(0.25, 0.55);
      return this.towerShaft(stream, x + side * width, z + stream.signed(0.15 * width), top, height, width * stream.range(0.4, 0.52), 0, 0);
    });
    this.addBody('stack', label, shafts);
  }

  private towerShaft(
    random: StoneRandom,
    x: number,
    z: number,
    top: number,
    towerHeight: number,
    size: number,
    leanX: number,
    leanZ: number,
    facing?: number
  ): Shaft {
    const { tower } = FORMATION_CONFIG.layout;
    const { crown, taper, walkability, erosion } = this.controls;
    const tilt = tower.tilt * (1 - walkability * 0.4) * (0.6 + taper);
    const sides = roughSides(random, random.integer(...tower.sides), size * random.range(0.9, 1.2), size * random.range(0.85, 1.1));

    // Cross-joints: each length above one is set back and shifted a little.
    const segments: Segment[] = [];
    let inset = 0;
    let from = pick(random, tower.segment) * random.range(0.4, 1);
    while (from < top - 0.5) {
      // Towers only draw in with height: outward steps would leave dark undercuts.
      inset += random.next() ** 2 * tower.setback * erosion * size;
      segments.push({
        from,
        inset,
        shiftX: random.signed(tower.shift * erosion * size),
        shiftZ: random.signed(tower.shift * erosion * size)
      });
      from += pick(random, tower.segment);
    }

    const cuts = this.crownCuts(random, size * (1 - taper * (top / towerHeight)), facing);
    return translated(
      {
        x,
        z,
        foot: this.root,
        top,
        sides,
        taper: Math.min(0.92, taper * random.range(0.55, 1.35)) * (0.25 + 0.75 * (top / towerHeight)),
        flare: tower.flare * taper * size,
        rootLevel: this.rootLevel(towerHeight),
        leanX,
        leanZ,
        tiltX: random.signed(tilt),
        tiltZ: random.signed(tilt),
        edgeRound: tower.round * random.range(0.25, 1) * size + crown * 0.25 * size,
        crownRound: tower.round * random.next() * size + crown * 0.6 * size,
        segments,
        cuts,
        seal: 0,
        gap: 0
      },
      cornerRadius(sides)
    );
  }

  /** Breaks that take corners off a crown of the given half width. */
  private crownCuts(random: StoneRandom, width: number, facing?: number): CrownCut[] {
    const { tower } = FORMATION_CONFIG.layout;
    return Array.from({ length: random.integer(...tower.cuts) }, (_, index) => {
      // The first break of a buttress slopes away from its tower, as a shoulder does.
      const angle = index === 0 && facing !== undefined ? facing + random.signed(0.6) : random.range(0, TWO_PI);
      const rise = random.range(0.35, 1.6);
      const length = Math.hypot(1, rise);
      return {
        nx: Math.cos(angle) / length,
        ny: rise / length,
        nz: Math.sin(angle) / length,
        reach: (width * random.range(0.1, 0.75)) / length
      };
    });
  }

  /** Broken blocks at both ends of the row. Returns the room they take. */
  private shoulders(rowHalf: number): number {
    const { shoulders, height, columnWidth } = this.controls;
    const { shoulder } = FORMATION_CONFIG.layout;
    const edge = [rowHalf, rowHalf];
    let reach = 0;
    for (let index = 0; index < Math.round(shoulders); index += 1) {
      const random = this.random.fork(`shoulder:${index}`);
      const side = index % 2;
      const scale = raise(shoulder.step, Math.floor(index / 2));
      const width = height * shoulder.width * scale * random.range(0.85, 1.1);
      const depth = height * shoulder.depth * scale * random.range(0.9, 1.1);
      const top = height * shoulder.height * scale * random.range(0.85, 1.05);
      const x = (side === 0 ? -1 : 1) * (edge[side] + width * 0.4);
      const z = -columnWidth * 0.3;
      const cells = jointPlan(
        {
          minX: x - width / 2,
          maxX: x + width / 2,
          minZ: z - depth / 2,
          maxZ: z + depth / 2,
          area: shoulder.area,
          gap: 0.02,
          strike: random.signed(0.3)
        },
        random.fork('cells')
      );
      const outer = x + ((side === 0 ? -1 : 1) * width) / 2;
      const shafts = cells.map((cell) => {
        // The wall breaks down towards its far end and to the front.
        const inwards = Math.min(1, Math.abs(cell.x - outer) / width);
        const level = 0.5 + 0.5 * raise(inwards, 0.7) + cell.random.signed(0.16);
        const shaft = this.bedShaft(cell, Math.max(0.4, top * level), this.root, {
          tilt: 0.2 * (1.3 - this.controls.walkability),
          edgeRound: shoulder.round * cell.random.range(0.4, 1),
          crownRound: shoulder.round * cell.random.range(0.5, 1.2),
          seal: 0.6,
          gap: 0.02,
          segments: this.bedding(cell.random, 0, top, 1.1, 0.22),
          leanX: 0,
          leanZ: 0
        });
        return cell.random.chance(0.6) ? { ...shaft, cuts: this.crownCuts(cell.random, cell.radius) } : shaft;
      });
      this.addBody('block', `shoulder:${index}`, shafts);
      edge[side] += width * 0.9;
      reach = Math.max(reach, edge[side] - rowHalf);
    }
    return reach;
  }

  /** Beds of unequal strength: some stand proud, others are eaten back. */
  private bedding(random: StoneRandom, from: number, top: number, thickness: number, depth: number): Segment[] {
    const segments: Segment[] = [];
    let level = from + thickness * random.range(0.35, 1);
    while (level < top - thickness * 0.3) {
      segments.push({
        from: level,
        inset: random.range(-0.25, 1) * depth * this.controls.erosion,
        shiftX: 0,
        shiftZ: 0
      });
      level += thickness * random.range(0.5, 1.4);
    }
    return segments;
  }

  private bedShaft(
    cell: PlanCell,
    top: number,
    foot: number,
    form: Pick<Shaft, 'edgeRound' | 'crownRound' | 'seal' | 'gap' | 'segments' | 'leanX' | 'leanZ'> & { readonly tilt: number }
  ): Shaft {
    const { random } = cell;
    const { tilt, ...shape } = form;
    return translated(
      {
        ...shape,
        x: cell.x,
        z: cell.z,
        foot,
        top,
        sides: cell.sides,
        taper: 0,
        flare: 0,
        rootLevel: 0,
        tiltX: random.signed(tilt),
        tiltZ: random.signed(tilt),
        cuts: []
      },
      cell.radius
    );
  }

  /** Beds of rock stacked up towards the columns. Returns how far they reach to the front. */
  private terraces(half: number): number {
    const { columnWidth, ledgeLevels, ledgeHeight, ledgeDepth, walkability, paving } = this.controls;
    const { ledge, paving: slab } = FORMATION_CONFIG.layout;
    const levels = Math.round(ledgeLevels);
    const front = columnWidth * 0.42;
    const back = -columnWidth;
    const uneven = 1.2 - walkability * 0.7;
    const random = this.random.fork('beds');
    const strike = random.signed(0.35);

    const bed = (
      part: 'ledge' | 'paving',
      label: string,
      inner: number,
      reach: number,
      foot: number,
      top: number,
      kept: number,
      form: typeof ledge | typeof slab
    ): void => {
      const stream = random.fork(label);
      const side = half + reach * SIDE_STEP;
      const behind = reach < ledgeDepth * 1.5 ? back : front + inner - ledgeDepth * BED_OVERLAP;
      const cells = jointPlan(
        { minX: -side, maxX: side, minZ: behind, maxZ: front + reach, area: form.area, gap: form.gap, strike },
        stream
      );
      const phase = stream.range(0, TWO_PI);
      const shafts = cells.flatMap((cell) => {
        // The broken front of a bed runs in and out from slab to slab.
        const wave = Math.sin(cell.x * 0.55 + phase) * 0.5 + cell.random.signed(0.5);
        const depth = (front + reach - cell.z) / Math.max(ledgeDepth, 0.1);
        const flank = (side - Math.abs(cell.x)) / Math.max(ledgeDepth * SIDE_STEP, 0.1);
        if (Math.min(depth, flank) < 0.45 + wave * form.ragged || !cell.random.chance(kept)) {
          return [];
        }
        const thickness = top - foot;
        const height = top + cell.random.signed(form.heightJitter * thickness * uneven);
        return [
          this.bedShaft(cell, height, part === 'ledge' ? this.root : foot - BED_SINK, {
            tilt: form.tilt * uneven,
            edgeRound: form.round * cell.random.range(0.4, 3.5),
            crownRound: form.round * cell.random.range(0.4, 3),
            seal: form.seal,
            gap: form.gap,
            segments: this.bedding(cell.random, foot, height, form.bed, form.setback),
            leanX: 0,
            leanZ: 0
          })
        ];
      });
      this.addBody(part, label, shafts);
    };

    for (let level = levels; level >= 1; level -= 1) {
      bed('ledge', `ledge:${level}`, (levels - level) * ledgeDepth, (levels - level + 1) * ledgeDepth, ledgeHeight * (level - 1), ledgeHeight * level, 1, ledge);
    }
    const edge = levels * ledgeDepth;
    if (paving > 0) {
      slab.beds.forEach(([foot, top, share, kept], layer) => {
        bed('paving', `paving:${layer}`, edge, edge + paving * share, foot, top, kept, slab);
      });
    }
    return edge + paving;
  }

  /** Broken rock: chips in the joints, blocks at the foot of every drop. */
  private rubble(index: ShaftIndex, stand: FormationStand, halfX: number, back: number, front: number, scree: ScreeForm = FORMATION_CONFIG.layout.scree): void {
    const { rubble } = this.controls;
    const { flat = LOOSE_FLAT, bevel = LOOSE_BEVEL } = scree;
    const random = this.random.fork('rubble');
    const wanted = Math.round(scree.count * rubble);
    // Loose rock settles on terraces, never on the towers.
    const resting = this.controls.ledgeLevels * this.controls.ledgeHeight * 1.3 + 0.6;
    const blocks: RockBlock[] = [];
    for (let attempt = 0; attempt < wanted * 14 && blocks.length < wanted; attempt += 1) {
      const x = random.range(-halfX, halfX);
      const z = random.range(back, front);
      if (Math.hypot(x - stand.x, z - stand.z) < STAND_CLEARANCE) {
        continue;
      }
      const ground = index.topAt(x, z);
      if (ground > resting) {
        continue;
      }
      const highest = [0, 1, 2, 3].reduce((most, turn) => {
        const angle = (turn / 4) * TWO_PI + 0.4;
        return Math.max(most, index.topAt(x + Math.cos(angle) * scree.probe, z + Math.sin(angle) * scree.probe));
      }, 0);
      const drop = highest - ground;
      // Rock falls from drops, so it gathers beneath the tall ones.
      if (drop < scree.minimumDrop || random.next() > 0.12 + drop / scree.fullDrop) {
        continue;
      }
      const size = lerp(scree.size, raise(random.next(), scree.bias)) * Math.min(1, 0.45 + drop * 0.25);
      // A block sunk into a wall would show only its edges.
      if (index.distance(x, ground + size * 0.5, z) < Math.min(size * 0.45, 0.4)) {
        continue;
      }
      blocks.push(this.looseBlock(random.fork(`block:${attempt}`), [x, ground + size * scree.rise, z], size, flat, bevel));
    }
    this.groups.push({ part: 'rubble', blocks });
  }

  private looseBlock(random: StoneRandom, centre: Vector3, size: number, flat: Range, bevel: number): RockBlock {
    return {
      seed: random.integer(0, SEED_LIMIT),
      centre,
      sides: roughSides(random, random.integer(4, 6), size * random.range(0.8, 1.35), size * random.range(0.6, 1)),
      halfHeight: size * pick(random, flat),
      axis: normalize([random.signed(0.45), 1, random.signed(0.45)]),
      bevel: size * bevel,
      chips: random.integer(1, 4),
      chipDepth: 0.55
    };
  }
}

/** Compose the bodies of a formation from its controls. */
export function planFormation(
  id: FormationId,
  seed: number,
  controls: FormationControls = FORMATION_CONFIG.kinds[id].defaults
): FormationPlan {
  const planner = new FormationPlanner(controls, seed);
  const spec = FORMATION_CONFIG.kinds[id];
  switch (spec.columnStyle) {
    case 'prismatic':
      return planner.prismatic();
    case 'weathered':
      return planner.weathered(spec);
    default:
      return planner.fluted();
  }
}
