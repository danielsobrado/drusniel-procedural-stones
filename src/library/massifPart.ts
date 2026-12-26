import { buildStoneSurfaceData } from '../stones/StoneSurface';
import { buildSettings } from '../stones/RockComposition';
import { floorAtSize } from '../stones/SceneSize';
import { generateMassif, MassifField, type MassifControls } from '../world/land/Massif';
import type { RockRecipe } from './RockRecipe';
import type { RockPart } from './rockScene';

/** Settings of the ground that shape a mountainside. */
export interface MassifSettings {
  readonly massif: number;
  readonly massifStart: number;
  readonly massifBearing: number;
  readonly massifArc: number;
  readonly massifCrags: number;
  readonly massifSnow: number;
}

export function massifControls(ground: MassifSettings): MassifControls {
  return {
    height: ground.massif, start: ground.massifStart, bearing: ground.massifBearing, arc: ground.massifArc,
    crags: ground.massifCrags, snow: ground.massifSnow
  };
}

/** Height of that mountainside over the ground of a scene; undefined where there is none. */
export function massifHeight(recipe: RockRecipe): ((x: number, z: number) => number) | undefined {
  if (recipe.ground.massif === 0 || recipe.layout === 'single') {
    return undefined;
  }
  const field = new MassifField(recipe.seed, massifControls(floorAtSize({ ...recipe.ground, waterStart: 0 }, recipe.scene.size)));
  return (x, z) => field.heightAt(x, z);
}

/** The mountainside behind the scene of a recipe, in the rock of the scene; undefined where there is none. */
export function massifPart(recipe: RockRecipe, detail: number): RockPart | undefined {
  if (recipe.ground.massif === 0 || recipe.layout === 'single') {
    return undefined;
  }
  const settings = buildSettings(recipe);
  const mesh = generateMassif(recipe.seed, massifControls(floorAtSize({ ...recipe.ground, waterStart: 0 }, recipe.scene.size)), detail);
  return {
    archetype: settings.archetype, mesh, surface: buildStoneSurfaceData(mesh, settings),
    position: [0, 0, 0], yaw: 0, scale: 1, ground: 0
  };
}
