import type { FormationPart, FormationView } from '../config/formationConfig';
import { LIBRARY_CONFIG } from '../config/libraryConfig';
import {
  composeRocks,
  type Composition,
  type CompositionOptions,
  type GroundHeight,
  type PlacedRock
} from '../stones/RockComposition';
import type { StoneFormId } from '../stones/StoneForm';
import { buildStoneSurfaceData, type StoneSurfaceData } from '../stones/StoneSurface';
import type { StoneMeshData } from '../world/stones/StoneGeometry';
import type { TrailPlan } from '../world/stones/trails/TrailPlan';
import { normalizeRockRecipe, type RockRecipe } from './RockRecipe';

export type { CompositionOptions as RockSceneOptions, GroundHeight };

/** One body of a scene: typed arrays and where they go. */
export interface RockPart {
  /** Index of the rock in its scene, by which `source.rocks` names its kit; loose rock may have none. */
  readonly place?: number;
  readonly archetype: StoneFormId;
  readonly mesh: StoneMeshData;
  readonly surface: StoneSurfaceData;
  readonly position: readonly [number, number, number];
  /** Turn around the vertical axis, in radians. */
  readonly yaw: number;
  readonly scale: number;
  /** Height of the ground the part was placed on. */
  readonly ground: number;
  /** What the part is within a formation. */
  readonly role?: FormationPart;
  /** Trodden ground of a trail. */
  readonly worn?: boolean;
  /** Index in `trails.homes` of the home the part is. */
  readonly home?: number;
}

/** A recipe turned into geometry around the origin, with y up and lengths in metres. */
export interface RockScene {
  readonly recipe: RockRecipe;
  /** Mesh density relative to the recipe's own. */
  readonly detail: number;
  readonly parts: readonly RockPart[];
  readonly radius: number;
  readonly height: number;
  /** A spot on a formation where a person can stand. */
  readonly stand?: { readonly x: number; readonly y: number; readonly z: number };
  /** Trails of a formation and the sites beside them, in the scene's own space. */
  readonly trails?: TrailPlan;
  /** Camera placement that shows a formation well; angles in degrees. */
  readonly view?: FormationView;
}

function toPart({ place, settings, mesh, x, y, z, yaw, scale, ground, part, worn, home }: PlacedRock): RockPart {
  return {
    place,
    archetype: settings.archetype,
    mesh,
    surface: buildStoneSurfaceData(mesh, settings),
    position: [x, y, z],
    yaw,
    scale,
    ground,
    role: part,
    worn,
    home
  };
}

/** Finish a composition with its surface attributes. */
export function sceneFromComposition(
  recipe: RockRecipe,
  { rocks, radius, height, stand, view, trails }: Omit<Composition, 'remeshed'>,
  detail = 1
): RockScene {
  return { recipe, detail, parts: rocks.map(toPart), radius, height, stand, view, trails };
}

/** Generate everything a recipe describes: a rock, collection, tor, cluster or formation. */
export function generateRockScene(recipe: unknown, options: CompositionOptions = {}): RockScene {
  const normal = normalizeRockRecipe(recipe);
  return sceneFromComposition(normal, composeRocks(normal, options), options.detail);
}

/** Mesh densities of the default levels, nearest first. */
export const DEFAULT_ROCK_LEVELS: readonly number[] = LIBRARY_CONFIG.levels.map(({ detail }) => detail);

/**
 * Generate a recipe at several mesh densities, nearest first; its own levels
 * unless others are given. Every level keeps
 * the places of the first, so switching between them moves nothing.
 */
export function generateRockLevels(
  recipe: unknown,
  details?: readonly number[],
  options: Omit<CompositionOptions, 'detail'> = {}
): RockScene[] {
  const normal = normalizeRockRecipe(recipe);
  const [nearest = 1, ...coarser] = details ?? normal.levels.map(({ detail }) => detail);
  const composition = composeRocks(normal, { ...options, detail: nearest });
  return [
    sceneFromComposition(normal, composition, nearest),
    ...coarser.map((detail) =>
      sceneFromComposition(normal, { ...composition, rocks: composition.remeshed(detail) }, detail)
    )
  ];
}

/** Move a scene's parts onto other ground, given around the scene's origin. */
export function settleRockScene(scene: RockScene, groundAt: GroundHeight): RockScene {
  const parts = scene.parts.map((part) => {
    const [x, y, z] = part.position;
    const ground = groundAt(x, z);
    return { ...part, ground, position: [x, y - part.ground + ground, z] as const };
  });
  const { stand } = scene;
  const lift = (scene.parts.length === 0 ? 0 : groundAt(0, 0)) - (scene.parts[0]?.ground ?? 0);
  return { ...scene, parts, stand: stand && { ...stand, y: stand.y + lift } };
}
