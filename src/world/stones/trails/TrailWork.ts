import { MANTLE_MARK } from '../StoneMantle';
import { SETTLEMENT_CONFIG } from '../../../config/settlementConfig';
import type { PathPlan } from '../../../settlement/PathSettings';
import { meshHome } from '../../../settlement/homes';
import { SHELTERED_MARK, TRODDEN_MARK } from '../StoneMantle';
import { StoneRandom } from '../StoneRandom';
import { meshBlocks, type RockBlock } from '../formation/BlockNet';
import { splitCreases } from '../formation/CreaseNormals';
import { meshField, type SolidField } from '../formation/DualContour';
import type { BlockGroup } from '../formation/FormationLayout';
import { dress, withoutHidden, type CoreBody, type FormationPiece, type NearbyRock, type Surroundings } from '../formation/FormationMesh';
import type { PlanSide } from '../formation/PlanCells';
import { normalize } from '../faceted/ConvexCut';
import { BankField, carved, meshBed, paintBed, TrailBed } from './TrailBed';
import { planTrails, type TrailPlan, type TrailPoint } from './TrailPlan';
import type { TrailRock } from './TrailTerrain';
import { raise } from '../../raise';

/** One body of a formation; no trail climbs far scenery. */
export type TrailBody = Pick<CoreBody, 'distant' | 'bounds' | 'distance'>;

const FAR = 1e3;
/** Edges of the bed sharper than this, as a cosine, stay hard. */
const SMOOTH = Math.cos((52 * Math.PI) / 180);
const MOST_VERTICES = 65535;
const ROOM_FOR_VERTICES = 1.08;
/** Loose blocks that come this near to open space are taken away. */
const BLOCK_CLEARANCE = 0.05;
const LEAST_DRUM = 0.12;
const LEAST_DETAIL = 0.06;
const HOME_DETAIL = 0.6;
const BANK_FLOOR = -0.3;
/** Depth inside the rock at which built-up rock cannot show. */
const HIDDEN = 0.12;
const SEED_LIMIT = 0x7fffffff;

/** Trails of a formation, and everything they do to its rock. */
export class TrailWork {
  /** Rock built up under the trails. */
  public readonly bank: BankField;
  private readonly stones: readonly RockBlock[];

  public constructor(
    public readonly plan: TrailPlan,
    public readonly bed: TrailBed,
    private readonly rock: TrailRock,
    private readonly seed: number,
    private readonly wish: PathPlan
  ) {
    this.bank = new BankField(bed, seed);
    this.stones = this.edgeStones();
  }

  /** A body with the trails taken out of it. */
  public cut<Part>(field: SolidField<Part>): SolidField<Part> {
    return carved(field, this.bed);
  }

  /** Nearby rock as the trails leave it, with what is built up under them. */
  public around(rock: NearbyRock): NearbyRock {
    return {
      distance: (x, y, z, except) =>
        Math.min(Math.max(rock.distance(x, y, z, except), -this.bed.open(x, y, z)), this.bank.surface(x, y, z))
    };
  }

  /** Space that anything else keeps clear of: signed distance, negative inside. */
  public readonly reserved = (x: number, y: number, z: number): number => this.bed.open(x, y, z);

  /** Take blocks off the trails: columns end below the bed, loose ones go. */
  public clear(groups: readonly BlockGroup[]): BlockGroup[] {
    return groups.map((group) => ({
      ...group,
      blocks: group.blocks.flatMap((block) => (block.joined === undefined ? (this.isClear(block) ? [block] : []) : this.shortened(block)))
    }));
  }

  private isClear({ centre: [x, y, z], sides, halfHeight }: RockBlock): boolean {
    const size = Math.max(halfHeight, ...sides.map(({ reach }) => reach));
    return this.bed.open(x, y, z) > size * 0.8 + BLOCK_CLEARANCE;
  }

  private shortened(block: RockBlock): RockBlock[] {
    const { centre: [x, y, z], halfHeight, sides } = block;
    const { edge, height } = this.bed.at(x, z);
    const reach = Math.min(...sides.map((side) => side.reach));
    const { room } = SETTLEMENT_CONFIG.trail.verge;
    if (edge > room + reach) {
      return [block];
    }
    const top = Math.min(y + halfHeight, height - LEAST_DRUM);
    const low = y - halfHeight;
    return top >= y + halfHeight ? [block] : top - low < LEAST_DRUM ? [] : [{ ...block, centre: [x, (top + low) / 2, z], halfHeight: (top - low) / 2 }];
  }

  /** The built-up rock where it shows outside the formation. */
  public bankPieces(around: Surroundings, detail: number): FormationPiece[] {
    const { bed, bank } = this;
    const rock: NearbyRock = { distance: (x, y, z) => Math.max(this.rock.distance(x, y, z), -bed.open(x, y, z)) };
    let cell = SETTLEMENT_CONFIG.trail.mesh.bank / Math.max(LEAST_DETAIL, detail);
    for (;;) {
      const mesh = splitCreases(withoutHidden(meshField(bank, cell, BANK_FLOOR), 0, rock, HIDDEN));
      if (mesh.positions.length / 3 <= MOST_VERTICES) {
        return mesh.indices.length > 0 ? [{ part: 'ledge', mesh: dress(mesh, 'ledge', around) }] : [];
      }
      cell *= ROOM_FOR_VERTICES;
    }
  }

  /** The homes, in colours of their own. */
  private homePieces(around: Surroundings, detail: number): FormationPiece[] {
    return this.plan.homes.map((plan, home) => {
      const mesh = meshHome(plan, Math.min(1, detail * HOME_DETAIL));
      const dressed = dress(mesh, 'block', { ...around, wind: undefined, moss: 0 });
      return {
        part: 'block',
        home,
        mesh: {
          ...dressed,
          // Deep snow on a roof is snow all through; a dusting is left to the surface.
          mosses: plan.snowed > 0 ? mesh.snowy.map((share) => (share > 0 ? share * MANTLE_MARK.snow : plan.thaw > 0 ? SHELTERED_MARK : 0)) : new Float32Array(dressed.mosses.length),
          scanGains: new Float32Array(mesh.colours.length).fill(1),
          scanColors: mesh.colours,
          scanShare: 1,
          home: true
        }
      };
    });
  }

  /** The bed with its stones and homes, coloured by how much it is walked on. */
  public pieces(around: Surroundings, detail: number): FormationPiece[] {
    const { wish, seed, bed } = this;
    let share = detail;
    for (;;) {
      const net = meshBed(bed, wish.wear, seed, share);
      const mesh = splitCreases(net, SMOOTH);
      const vertices = mesh.positions.length / 3;
      if (vertices > MOST_VERTICES) {
        share /= (vertices / MOST_VERTICES) * ROOM_FOR_VERTICES;
        continue;
      }
      const { colours, shares } = paintBed(mesh.positions, mesh.normals, bed, wish.surface, wish.wear, seed);
      const dressed = dress(mesh, 'paving', around);
      const ground: FormationPiece = {
        part: 'paving',
        worn: true,
        mesh: {
          ...dressed,
          mosses: new Float32Array(shares.length).fill(TRODDEN_MARK),
          scanGains: new Float32Array(colours.length).fill(1),
          scanColors: colours,
          scanShares: shares
        }
      };
      const loose = this.stones.slice(0, Math.ceil(this.stones.length * Math.min(1, detail * 1.4)));
      return [
        ...(net.indices.length > 0 ? [ground] : []),
        ...this.homePieces(around, detail),
        ...(loose.length > 0 ? [{ part: 'rubble' as const, mesh: dress(meshBlocks(loose, () => false), 'rubble', { ...around, wind: undefined }) }] : [])
      ];
    }
  }

  /** Stones that feet have pushed aside, along both edges. */
  private edgeStones(): RockBlock[] {
    const { stones: { perMetre, size }, sample } = SETTLEMENT_CONFIG.trail;
    const random = StoneRandom.fromSeed(this.seed).fork('trail stones');
    const blocks: RockBlock[] = [];
    this.plan.trails.forEach(({ points }, trail) => {
      points.forEach((point, at) => {
        const stream = random.fork(`${trail}:${at}`);
        const next: TrailPoint = points[Math.min(points.length - 1, at + 1)];
        const before: TrailPoint = points[Math.max(0, at - 1)];
        const along = Math.atan2(next.x - before.x, next.z - before.z);
        for (const side of [1, -1]) {
          if (!stream.chance(perMetre * sample * 0.5)) {
            continue;
          }
          const reach = size[0] + (size[1] - size[0]) * raise(stream.next(), 2.4);
          const away = point.half + stream.range(-0.15, 0.12) + reach * 0.4;
          const [x, z] = [point.x + Math.sin(along + (side * Math.PI) / 2) * away, point.z + Math.cos(along + (side * Math.PI) / 2) * away];
          const { edge, height } = this.bed.at(x, z);
          if (edge < -0.2 || height < point.y - 0.3 || this.rock.distance(x, height + reach, z) < reach * 0.4) {
            continue;
          }
          const turn = stream.range(0, Math.PI * 2);
          const count = stream.integer(5, 7);
          const sides = Array.from({ length: count }, (_, index): PlanSide => {
            const angle = turn + ((index + stream.signed(0.3)) / count) * Math.PI * 2;
            return { nx: Math.cos(angle), nz: Math.sin(angle), reach: reach * stream.range(0.7, 1) };
          });
          const halfHeight = reach * stream.range(0.4, 0.75);
          blocks.push({
            seed: stream.integer(0, SEED_LIMIT),
            centre: [x, height + halfHeight * 0.35 - 0.05, z],
            sides,
            halfHeight,
            axis: normalize([stream.signed(0.25), 1, stream.signed(0.25)]),
            bevel: reach * 0.12,
            chips: 3,
            chipDepth: 0.35
          });
        }
      });
    });
    return blocks;
  }
}

/** Plan trails over the bodies of a formation, or nothing where none fits. */
export function layTrails(bodies: readonly TrailBody[], seed: number, wish: PathPlan): TrailWork | undefined {
  const near = bodies.filter(({ distant }) => !distant);
  if (near.length === 0) {
    return undefined;
  }
  const edge = (side: 'min' | 'max', axis: 0 | 1 | 2): number =>
    Math[side](...near.map(({ bounds }) => bounds[side][axis]));
  const rock: TrailRock = {
    bounds: { min: [edge('min', 0), edge('min', 1), edge('min', 2)], max: [edge('max', 0), edge('max', 1), edge('max', 2)] },
    distance: (x, y, z) => {
      let nearest = FAR;
      for (const { bounds: { min, max }, distance } of bodies) {
        const apart = Math.hypot(Math.max(0, min[0] - x, x - max[0]), Math.max(0, min[1] - y, y - max[1]), Math.max(0, min[2] - z, z - max[2]));
        if (apart < nearest) {
          nearest = Math.min(nearest, apart > 1 ? apart : distance(x, y, z));
        }
      }
      return nearest;
    }
  };
  const { plan, coverAt } = planTrails(rock, seed, wish);
  return plan.trails.length === 0 ? undefined : new TrailWork(plan, new TrailBed(plan, coverAt, seed), rock, seed, wish);
}
