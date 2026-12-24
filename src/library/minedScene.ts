import { isFormationId } from '../config/formationConfig';
import { MATERIAL_CONFIG } from '../config/materialConfig';
import type { CliffSpec } from '../mining/cliffs/cliffJob';
import { MinedFormation, type CliffPiece, type FormationBiteResult, type FormationDamage, type FormationSource } from '../mining/cliffs/MinedFormation';
import type { Strike } from '../mining/MiningTypes';
import { buildShardSurface } from '../mining/shardSurface';
import { pathPlan } from '../settlement/PathSettings';
import { recipeAtSize } from '../stones/SceneSize';
import type { TrailPlan } from '../world/stones/trails/TrailPlan';
import type { RockRecipe } from './RockRecipe';
import type { RockPart, RockScene } from './rockScene';

/** What the formation of a recipe is planned from; undefined for other rocks, and for those laid from scanned pieces. */
export function formationSourceOf(recipe: RockRecipe): FormationSource | undefined {
  const { recipe: { archetype, seed, formation, layout, source } } = recipeAtSize(recipe);
  return isFormationId(archetype) && layout === 'cluster' && source.kind !== 'pieces'
    ? { id: archetype, seed, controls: formation, paths: pathPlan(recipe.paths, recipe.ground.key) }
    : undefined;
}

/** Material that a recipe's rock is mined as: the host of its ore, or what the caller takes plain rock for. */
export function minedMaterial({ material }: RockRecipe, plain = 'granite'): string {
  return material === null ? plain : MATERIAL_CONFIG.materials[material.key].host ?? material.key;
}

const pieceOf = ({ mesh, place, grid, worn, home, material }: RockPart): CliffPiece => ({ mesh, place, grid, worn, home, grown: material?.solid });

/** All that `RockBuilder.mine` needs to mine a scene in its worker. */
export function cliffSpec({ recipe, parts }: Pick<RockScene, 'recipe' | 'parts'>, { material }: Pick<BiteOptions, 'material'> = {}, damage?: FormationDamage): CliffSpec {
  const source = formationSourceOf(recipe);
  if (source === undefined) {
    throw new Error('Only generated formations can be mined.');
  }
  return { source, material: damage?.material ?? minedMaterial(recipe, material), pieces: parts.map(pieceOf), damage };
}

function open(recipe: RockRecipe, parts: readonly RockPart[], material: string): MinedFormation | undefined {
  const source = formationSourceOf(recipe);
  return source && new MinedFormation(source, material, parts.map(pieceOf));
}

/** Trails with those marked that mining has cut. */
function trailsOf(mined: MinedFormation, trails: TrailPlan | undefined): TrailPlan | undefined {
  const broken = trails === undefined ? [] : mined.brokenTrails();
  return trails && broken.length > 0 ? { ...trails, trails: trails.trails.map((trail, index) => (broken.includes(index) ? { ...trail, broken: true } : trail)) } : trails;
}

function partsOf(mined: MinedFormation, recipe: RockRecipe, parts: readonly RockPart[]): RockPart[] {
  return mined.pieces(parts).map((part): RockPart => {
    const { fresh, mesh } = part;
    return fresh === undefined ? part : { ...part, surface: buildShardSurface({ mesh, fresh, origin: [0, 0, 0] }, { ...recipe, archetype: part.archetype } as Parameters<typeof buildShardSurface>[1]) };
  });
}

/** Parts and trails of a formation with a damage carried out on them; every other rock stays as it is. */
export function minedParts(recipe: RockRecipe, parts: readonly RockPart[], damage: FormationDamage, trails?: TrailPlan): Pick<RockScene, 'parts' | 'trails'> {
  const mined = open(recipe, parts, damage.material);
  if (mined === undefined) {
    return { parts, trails };
  }
  mined.replay(damage);
  return { parts: partsOf(mined, recipe, parts), trails: trailsOf(mined, trails) };
}

export interface BiteOptions {
  /** What plain rock is made of; `granite` unless said. */
  readonly material?: string;
  /** Lets blows go through trails and homes, which are protected otherwise. */
  readonly free?: boolean;
}

/** A formation that is being mined on this thread. */
export class FormationMine {
  private readonly mined: MinedFormation;

  /** `scene` as `generateRockScene` gives it; damage in its recipe has been carried out already and goes on from there. */
  public constructor(private readonly scene: RockScene, { material }: BiteOptions = {}, damage: FormationDamage | null = null) {
    const { recipe, parts } = scene;
    if (recipe.mined !== null) {
      throw new Error('Start from the whole formation, and pass its damage along.');
    }
    const mined = open(recipe, parts, damage?.material ?? minedMaterial(recipe, material));
    if (mined?.canBeMined !== true) {
      throw new Error('Only generated formations can be mined, and no packed columns.');
    }
    this.mined = mined;
    if (damage !== null) {
      mined.replay(damage);
    }
    mined.prepare();
  }

  public get damage(): FormationDamage {
    return this.mined.damage;
  }

  /** Signed distance to the rock that is left. */
  public distance(x: number, y: number, z: number): number {
    return this.mined.distance(x, y, z);
  }

  public bite(strike: Strike, free = false): FormationBiteResult {
    return this.mined.bite(strike, free);
  }

  /** The scene as it is now, its damage in the recipe. */
  public toScene(): RockScene {
    const { scene, mined } = this;
    const { recipe, parts } = scene;
    return { ...scene, recipe: { ...recipe, mined: mined.damage }, parts: partsOf(mined, recipe, parts), trails: trailsOf(mined, scene.trails) };
  }
}

const recent = new WeakMap<RockScene, FormationMine>();

/**
 * Land a blow on a formation with the damage it has so far. The same scene, damage and blow
 * give the same chunk everywhere. Blow after blow on one scene is quick, as the last state is kept.
 */
export function biteFormation(scene: RockScene, damage: FormationDamage | null, strike: Strike, options: BiteOptions = {}): FormationBiteResult {
  let mine = recent.get(scene);
  if (mine === undefined || JSON.stringify(mine.damage.cuts) !== JSON.stringify(damage?.cuts ?? []) || JSON.stringify(mine.damage.strain) !== JSON.stringify(damage?.strain ?? [])) {
    mine = new FormationMine(scene, options, damage);
    recent.set(scene, mine);
  }
  return mine.bite(strike, options.free);
}
