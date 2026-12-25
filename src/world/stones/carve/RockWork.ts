import type { FormationControls } from '../../../config/formationConfig';
import type { PathPlan } from '../../../settlement/PathSettings';
import type { RockBlock } from '../formation/BlockNet';
import type { SolidField } from '../formation/DualContour';
import type { BlockGroup } from '../formation/FormationLayout';
import type { FormationPiece, NearbyRock, Surroundings } from '../formation/FormationMesh';
import type { BankField } from '../trails/TrailBed';
import type { TrailPlan } from '../trails/TrailPlan';
import { layTrails, type TrailBody, type TrailWork } from '../trails/TrailWork';
import { CarveField } from './CarveField';

/** Everything that is done to the rock of a formation by hand: what is carved out of it, and the trails laid over the rest. */
export class RockWork {
  public constructor(private readonly hollows: CarveField | undefined, public readonly trails: TrailWork | undefined) {}

  public get plan(): TrailPlan | undefined {
    return this.trails?.plan;
  }

  /** Rock built up under the trails. */
  public get bank(): BankField | undefined {
    return this.trails?.bank;
  }

  /** A body as it is left. */
  public cut<Part>(field: SolidField<Part>): SolidField<Part> {
    return this.cutLayer(this.hollows?.cut(field) ?? field);
  }

  /** A layer of moss or snow on what is left; it may lie on carved ground, but not on trails. */
  public cutLayer<Part>(field: SolidField<Part>): SolidField<Part> {
    return this.trails?.cut(field) ?? field;
  }

  public around(rock: NearbyRock): NearbyRock {
    const { hollows, trails } = this;
    const left: NearbyRock = hollows === undefined
      ? rock
      : { distance: (x, y, z, except) => Math.max(rock.distance(x, y, z, except), -hollows.open(x, y, z)) };
    return trails?.around(left) ?? left;
  }

  /** Space that anything else keeps clear of: signed distance, negative inside. */
  public readonly reserved = (x: number, y: number, z: number): number =>
    Math.min(this.hollows?.open(x, y, z) ?? Infinity, this.trails?.reserved(x, y, z) ?? Infinity);

  public clear(groups: readonly BlockGroup[]): readonly BlockGroup[] {
    const { hollows, trails } = this;
    const left = hollows === undefined
      ? groups
      : groups.map((group) => ({ ...group, blocks: group.blocks.flatMap((block) => shortened(block, hollows)) }));
    return trails?.clear(left) ?? left;
  }

  public bankPieces(around: Surroundings, detail: number): FormationPiece[] {
    return this.trails?.bankPieces(around, detail) ?? [];
  }

  public pieces(around: Surroundings, detail: number): FormationPiece[] {
    return this.trails?.pieces(around, detail) ?? [];
  }
}

const STEP = 0.25;
const LEAST_DRUM = 0.12;

/** What is left of a block: loose ones go when their middle does, columns break off below the hollow. */
function shortened(block: RockBlock, hollows: CarveField): RockBlock[] {
  const { centre: [x, y, z], halfHeight, joined } = block;
  if (joined === undefined) {
    return hollows.open(x, y, z) < 0 ? [] : [block];
  }
  const low = y - halfHeight;
  for (let at = low; at < y + halfHeight; at += STEP) {
    if (hollows.open(x, at, z) < 0) {
      return at - low < LEAST_DRUM ? [] : [{ ...block, centre: [x, (at + low) / 2, z], halfHeight: (at - low) / 2 }];
    }
  }
  return [block];
}

/** Plan what is done to the bodies of a formation, or nothing where they stay as they grew. */
export function shapeRock(bodies: readonly TrailBody[], seed: number, { carves }: FormationControls, paths?: PathPlan): RockWork | undefined {
  const hollows = carves === undefined || carves.length === 0 ? undefined : new CarveField(carves);
  const left = hollows === undefined
    ? bodies
    : bodies.map((body) => ({ ...body, distance: (x: number, y: number, z: number) => Math.max(body.distance(x, y, z), -hollows.open(x, y, z)) }));
  const trails = paths && layTrails(left, seed, paths);
  return hollows === undefined && trails === undefined ? undefined : new RockWork(hollows, trails);
}
