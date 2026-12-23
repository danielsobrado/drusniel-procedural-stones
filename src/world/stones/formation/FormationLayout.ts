import {
  FORMATION_CONFIG,
  type FormationControls,
  type FormationId,
  type FormationPart
} from '../../../config/formationConfig';
import { StoneRandom } from '../StoneRandom';
import type { FormationBody, Joint, Relief, Shaft } from './FormationField';
import { planCells, type PlanCell, type PlanSide } from './PlanCells';

const TWO_PI = Math.PI * 2;
const RELIEF_SEED_LIMIT = 0x7fffffff;
const MERGE = [0.6, 0.04] as const;
const EROSION_DEPTH = 0.42;
/** Terraces step down faster at the ends than in front. */
const SIDE_STEP = 0.6;
/** How far paving runs in under the lowest terrace, in metres. */
const PAVING_OVERLAP = 2.6;
const PRISM_SECTORS = 4;

type Range = readonly [number, number];

/** A place a person can stand, for scale. */
export interface FormationStand {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface FormationPlan {
  readonly bodies: readonly FormationBody[];
  readonly stand: FormationStand;
}

function pick(random: StoneRandom, [from, to]: Range): number {
  return random.range(from, to);
}

function lerp([from, to]: Range, amount: number): number {
  return from + (to - from) * amount;
}

type CellJoint = Pick<Shaft, 'seal' | 'gap' | 'edgeRound' | 'crownRound'>;

/** Outward sides of an irregular polygon around the origin. */
function roughSides(random: StoneRandom, count: number, radiusX: number, radiusZ: number): PlanSide[] {
  const turn = random.range(0, TWO_PI);
  return Array.from({ length: count }, (_, index) => {
    const angle = turn + ((index + random.signed(0.26)) / count) * TWO_PI;
    const nx = Math.cos(angle);
    const nz = Math.sin(angle);
    return { nx, nz, reach: Math.hypot(nx * radiusX, nz * radiusZ) * random.range(0.78, 0.96) };
  });
}

/** Turn formation controls into bodies, front towards positive z. */
class FormationPlanner {
  private readonly random: StoneRandom;
  private readonly bodies: FormationBody[] = [];
  private readonly root = -FORMATION_CONFIG.mesh.root;

  public constructor(
    private readonly controls: FormationControls,
    seed: number
  ) {
    this.random = StoneRandom.fromSeed(seed).fork('formation');
  }

  public fluted(): FormationPlan {
    const { controls } = this;
    const { backRow } = FORMATION_CONFIG.layout;
    const columns = Math.round(controls.columns);
    const behind = Math.floor(columns * backRow.share);
    const inFront = columns - behind;
    const step = controls.columnWidth * controls.spread;
    this.stackRow('front', inFront, step, 0, 1);
    this.stackRow('back', behind, step * 1.12, -controls.columnWidth * backRow.offset, backRow.height);

    const rowHalf = (Math.max(1, inFront) * step) / 2;
    const half = rowHalf + this.shoulders(rowHalf);
    const stand = this.terraces(half);
    return { bodies: this.bodies, stand };
  }

  public prismatic(): FormationPlan {
    const { columns, columnWidth, spread, height, heightVariation, walkability, crown } = this.controls;
    const { prism } = FORMATION_CONFIG.layout;
    const size = columnWidth * spread;
    const radius = Math.sqrt((Math.round(columns) * prism.perColumn * size * size) / Math.PI);
    const cells = planCells(
      {
        minX: -radius * 1.25,
        maxX: radius * 1.25,
        minZ: -radius,
        maxZ: radius,
        sizeX: size,
        sizeZ: size * 0.87,
        jitter: prism.jitter,
        gap: prism.gap
      },
      this.random.fork('prisms')
    );
    const sectors: Shaft[][] = Array.from({ length: PRISM_SECTORS }, () => []);
    let stand: FormationStand = { x: 0, y: 0, z: radius + 1 };
    for (const cell of cells) {
      const { random } = cell;
      const away = Math.hypot(cell.x / 1.2, cell.z + radius * 0.25) / radius;
      if (away > 1 + random.signed(0.12)) {
        continue;
      }
      const hill = height * (1 - prism.fall * Math.min(1, away) ** 1.4);
      const stepped = Math.round(hill / prism.step) * prism.step;
      const top = Math.max(0.12, stepped + random.signed(heightVariation * 0.9));
      const tilt = (1 - walkability) * 0.3 + 0.03;
      const sector = Math.floor(((Math.atan2(cell.z, cell.x) + Math.PI) / TWO_PI) * PRISM_SECTORS);
      sectors[Math.min(PRISM_SECTORS - 1, sector)].push(
        this.cellShaft(cell, top, tilt, { ...prism, edgeRound: prism.round, crownRound: prism.round + crown * 0.2 })
      );
      if (cell.z > stand.z * 0.2 && Math.abs(cell.x - radius * 0.3) < size * 0.6 && top < 1.6) {
        stand = { x: cell.x, y: top, z: cell.z };
      }
    }
    sectors.forEach((shafts, index) => {
      if (shafts.length > 0) {
        this.addBody('prism', `prism:${index}`, shafts, 0);
      }
    });
    return { bodies: this.bodies, stand };
  }

  private relief(random: StoneRandom, share: { flute: number; erosion: number; top: number }): Relief {
    const { fluting, fluteFrequency, erosion, walkability } = this.controls;
    return {
      seed: random.integer(0, RELIEF_SEED_LIMIT),
      fluting: fluting * share.flute,
      fluteFrequency,
      erosion: erosion * EROSION_DEPTH * share.erosion,
      topRelief: share.top * (1 - walkability * 0.7)
    };
  }

  private addBody(part: FormationPart, label: string, shafts: readonly Shaft[], jointCount: number): void {
    const random = this.random.fork(`body:${label}`);
    const share = {
      stack: { flute: 1, erosion: 0.6, top: 0.25 },
      block: { flute: 1, erosion: 1, top: 0.2 },
      ledge: { flute: 1, erosion: 0.7, top: 0.1 },
      paving: { flute: 0.3, erosion: 0.4, top: 0.05 },
      prism: { flute: 1, erosion: 0.3, top: 0.04 }
    }[part];
    this.bodies.push({
      part,
      shafts,
      merge: part === 'stack' || part === 'block' ? lerp(MERGE, this.controls.cleft) : 0,
      relief: this.relief(random, share),
      joints: this.joints(random, shafts, jointCount)
    });
  }

  private joints(random: StoneRandom, shafts: readonly Shaft[], count: number): Joint[] {
    const { cracks } = this.controls;
    if (cracks <= 0) {
      return [];
    }
    return Array.from({ length: Math.round(count * cracks) }, () => {
      const shaft = shafts[random.integer(0, shafts.length - 1)];
      const pitch = random.chance(0.7) ? random.range(1.15, 1.5) : random.range(0.2, 0.8);
      const azimuth = random.range(0, TWO_PI);
      const nx = Math.cos(azimuth) * Math.cos(pitch);
      const nz = Math.sin(azimuth) * Math.cos(pitch);
      const ny = Math.sin(pitch);
      const y = random.range(0.12, 0.9) * shaft.top;
      return {
        nx,
        ny,
        nz,
        x: shaft.x,
        y,
        z: shaft.z,
        reach: shaft.radius * random.range(0.9, 1.6),
        width: random.range(0.09, 0.15),
        depth: random.range(0.05, 0.13)
      };
    });
  }

  private stackRow(label: string, count: number, step: number, depth: number, scale: number): void {
    const { height, heightVariation, columnWidth } = this.controls;
    const random = this.random.fork(`row:${label}`);
    const peak = random.range(0.5, 0.68);
    for (let index = 0; index < count; index += 1) {
      const stream = random.fork(`stack:${index}`);
      const share = count === 1 ? peak : index / (count - 1);
      const fall = Math.abs(share - peak) / Math.max(peak, 1 - peak);
      const level = 1 - heightVariation * (0.72 * fall ** 1.4 + 0.42 * stream.next());
      const width = columnWidth * (0.72 + 0.28 * level) * stream.range(0.86, 1.14);
      this.stack(
        `${label}:${index}`,
        stream,
        (index - (count - 1) / 2) * step + stream.signed(step * 0.12),
        depth + stream.signed(columnWidth * 0.2) - fall * columnWidth * 0.25,
        Math.max(0.6, height * scale * level),
        width / 2
      );
    }
  }

  /** One tall shaft with shorter ones leaning on it. */
  private stack(label: string, random: StoneRandom, x: number, z: number, height: number, radius: number): void {
    const { companions, stackSides } = FORMATION_CONFIG.layout;
    const { crown, taper, lean, walkability } = this.controls;
    const leanX = random.signed(lean);
    const leanZ = random.signed(lean * 0.6);
    const shaft = (stream: StoneRandom, px: number, pz: number, top: number, size: number): Shaft => ({
      x: px,
      z: pz,
      foot: this.root,
      top,
      sides: roughSides(
        stream,
        stream.integer(...stackSides),
        size * stream.range(0.9, 1.15),
        size * stream.range(0.85, 1.1)
      ),
      radius: size * 1.5,
      taper: taper * stream.range(0.8, 1.15) * (0.45 + 0.55 * (top / height)),
      leanX,
      leanZ,
      tiltX: stream.signed(0.7 * (1 - walkability * 0.4)),
      tiltZ: stream.signed(0.55 * (1 - walkability * 0.4)),
      seal: 0,
      gap: 0,
      edgeRound: size * 0.24,
      crownRound: size * (0.12 + crown * 1.3)
    });

    const base = Math.min(this.controls.ledgeLevels * this.controls.ledgeHeight, height * 0.5);
    const count = random.integer(...companions.count);
    const shafts = [shaft(random.fork('main'), x, z, height, radius)];
    const turn = random.range(0, TWO_PI);
    for (let index = 0; index < count; index += 1) {
      const stream = random.fork(`companion:${index}`);
      const angle = turn + ((index + stream.signed(0.3)) / count) * TWO_PI;
      const reach = pick(stream, companions.reach) * radius;
      const size = pick(stream, companions.radius) * radius;
      const top = base + (height - base) * lerp(companions.height, stream.next() ** 0.65);
      shafts.push(shaft(stream, x + Math.cos(angle) * reach, z + Math.sin(angle) * reach, top, size));
    }
    this.addBody('stack', label, shafts, 9);
  }

  /** Broad flat-topped blocks at both ends of the row. Returns the room they take. */
  private shoulders(rowHalf: number): number {
    const { shoulders, height, columnWidth } = this.controls;
    const { shoulder } = FORMATION_CONFIG.layout;
    const count = Math.round(shoulders);
    let reach = 0;
    const edge = [rowHalf, rowHalf];
    for (let index = 0; index < count; index += 1) {
      const random = this.random.fork(`shoulder:${index}`);
      const side = index % 2;
      const sign = side === 0 ? -1 : 1;
      const scale = shoulder.step ** Math.floor(index / 2);
      const width = height * shoulder.width * scale * random.range(0.85, 1.1);
      const depth = height * shoulder.depth * scale * random.range(0.9, 1.1);
      const top = height * shoulder.height * scale * random.range(0.85, 1.05);
      const x = sign * (edge[side] + width * 0.42);
      this.block(`shoulder:${index}`, random, x, -columnWidth * 0.35, width, depth, top);
      edge[side] += width * 0.92;
      reach = Math.max(reach, edge[side] - rowHalf);
    }
    return reach;
  }

  private block(
    label: string,
    random: StoneRandom,
    x: number,
    z: number,
    width: number,
    depth: number,
    top: number
  ): void {
    const cells = planCells(
      {
        minX: x - width / 2,
        maxX: x + width / 2,
        minZ: z - depth / 2,
        maxZ: z + depth / 2,
        sizeX: width / 1.6,
        sizeZ: depth / 1.4,
        jitter: 0.6,
        gap: 0.01
      },
      random.fork('cells')
    );
    const tilt = 0.12 * (1 - this.controls.walkability * 0.7);
    const shafts = cells.map((cell) =>
      this.cellShaft(
        this.trimmed(cell, x, z, width / 2, depth / 2),
        top * (cell.random.chance(0.3) ? cell.random.range(0.55, 0.8) : cell.random.range(0.92, 1.03)),
        tilt,
        { seal: 0, gap: 0, edgeRound: 0.16, crownRound: 0.1 + this.controls.crown * 0.3 }
      )
    );
    this.addBody('block', label, shafts, 6);
  }

  /** Keep a border cell from running far past the plan it belongs to. */
  private trimmed(cell: PlanCell, x: number, z: number, halfX: number, halfZ: number): PlanCell {
    const { random } = cell;
    const border = (nx: number, nz: number, room: number): PlanSide => {
      const turn = random.signed(0.35);
      return {
        nx: nx * Math.cos(turn) - nz * Math.sin(turn),
        nz: nx * Math.sin(turn) + nz * Math.cos(turn),
        reach: room * random.range(0.86, 1.08)
      };
    };
    const sides = [
      ...cell.sides,
      border(1, 0, x + halfX - cell.x),
      border(-1, 0, cell.x - x + halfX),
      border(0, 1, z + halfZ - cell.z),
      border(0, -1, cell.z - z + halfZ)
    ];
    return { ...cell, sides, radius: Math.min(cell.radius, Math.hypot(halfX, halfZ) * 1.1) };
  }

  private cellShaft(cell: PlanCell, top: number, tilt: number, joint: CellJoint): Shaft {
    const { random } = cell;
    return {
      x: cell.x,
      z: cell.z,
      foot: this.root,
      top,
      sides: cell.sides,
      radius: cell.radius,
      taper: 0.03,
      leanX: 0,
      leanZ: 0,
      tiltX: random.signed(tilt),
      tiltZ: random.signed(tilt),
      seal: joint.seal,
      gap: joint.gap,
      edgeRound: joint.edgeRound,
      crownRound: joint.crownRound
    };
  }

  /** Terraces stepping down to the front, then loose slabs on the floor. */
  private terraces(half: number): FormationStand {
    const { columnWidth, ledgeLevels, ledgeHeight, ledgeDepth, walkability, paving } = this.controls;
    const { ledge, paving: slab } = FORMATION_CONFIG.layout;
    const levels = Math.round(ledgeLevels);
    const front = columnWidth * 0.42;
    const back = -columnWidth;
    const stepsAway = (x: number, z: number): number =>
      Math.max((z - front) / ledgeDepth, (Math.abs(x) - half) / (ledgeDepth * SIDE_STEP));
    let stand: FormationStand = { x: half * 0.35, y: 0, z: front + levels * ledgeDepth + paving + 0.6 };

    if (levels > 0) {
      const reach = half + levels * ledgeDepth * SIDE_STEP;
      const cells = planCells(
        {
          minX: -reach,
          maxX: reach,
          minZ: back,
          maxZ: front + levels * ledgeDepth,
          sizeX: ledge.width,
          sizeZ: ledgeDepth,
          jitter: ledge.jitter,
          gap: ledge.gap
        },
        this.random.fork('ledges')
      );
      const byLevel = new Map<number, Shaft[]>();
      let nearest = Infinity;
      for (const cell of cells) {
        const { random } = cell;
        const away = stepsAway(cell.x, cell.z) + random.signed(0.42);
        const level = Math.min(levels, levels - Math.floor(away) - (away >= 0 ? 1 : 0));
        if (level < 1) {
          continue;
        }
        const uneven = ledge.heightJitter * (1.15 - walkability * 0.55);
        const top = ledgeHeight * (level + random.signed(uneven));
        const tilt = ledge.tilt * (1.2 - walkability * 0.8);
        const shafts = byLevel.get(level) ?? [];
        shafts.push(this.cellShaft(cell, top, tilt, { ...ledge, edgeRound: ledge.round * 2.2, crownRound: ledge.round }));
        byLevel.set(level, shafts);
        const distance = Math.hypot(cell.x - half * 0.42, cell.z - front - ledgeDepth);
        if (level < levels && distance < nearest) {
          nearest = distance;
          stand = { x: cell.x, y: top, z: cell.z };
        }
      }
      for (const [level, shafts] of byLevel) {
        this.addBody('ledge', `ledge:${level}`, shafts, shafts.length * 0.7);
      }
    }

    if (paving > 0) {
      const edge = levels * ledgeDepth;
      const reachX = half + edge * SIDE_STEP + paving;
      const cells = planCells(
        {
          minX: -reachX,
          maxX: reachX,
          minZ: back,
          maxZ: front + edge + paving,
          sizeX: slab.size * 1.25,
          sizeZ: slab.size * 0.85,
          jitter: slab.jitter,
          gap: slab.gap
        },
        this.random.fork('paving')
      );
      const shafts = cells.flatMap((cell) => {
        const { random } = cell;
        const away = stepsAway(cell.x, cell.z) - levels;
        const share = (away * ledgeDepth) / paving;
        if (away * ledgeDepth < -PAVING_OVERLAP || share > 1.02 || random.chance(Math.max(0, share - 0.7))) {
          return [];
        }
        const top = lerp(slab.height, random.next() * (1 - Math.max(0, share) * 0.6));
        const tilt = slab.tilt * (1.2 - walkability * 0.7);
        const base = this.cellShaft(cell, top, tilt, { ...slab, edgeRound: slab.round * 3, crownRound: slab.round });
        if (!random.chance(slab.layer)) {
          return [base];
        }
        // A thinner bed left on part of the slab.
        const turn = random.range(0, TWO_PI);
        const bed: Shaft = {
          ...base,
          top: top + random.range(0.08, 0.16),
          sides: [
            ...base.sides.map((side) => ({ ...side, reach: side.reach - 0.1 })),
            { nx: Math.cos(turn), nz: Math.sin(turn), reach: random.range(0.05, 0.35) }
          ]
        };
        return [base, bed];
      });
      if (shafts.length > 0) {
        this.addBody('paving', 'paving', shafts, shafts.length * 0.4);
      }
    }
    return stand;
  }
}

/** Compose the bodies of a formation from its controls. */
export function planFormation(
  id: FormationId,
  seed: number,
  controls: FormationControls = FORMATION_CONFIG.kinds[id].defaults
): FormationPlan {
  const planner = new FormationPlanner(controls, seed);
  return FORMATION_CONFIG.kinds[id].columnStyle === 'prismatic' ? planner.prismatic() : planner.fluted();
}
