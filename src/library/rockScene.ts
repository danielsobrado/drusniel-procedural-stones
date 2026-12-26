import type { FormationPart, FormationView } from '../config/formationConfig';
import { LIBRARY_CONFIG } from '../config/libraryConfig';
import {
  composeRocks,
  type Composition,
  type CompositionOptions,
  type GroundHeight,
  type PlacedRock
} from '../stones/RockComposition';
import { growOutcrops } from '../mining/Outcrops';
import { meshVolume, oreVolume, veinOrigin } from '../mining/VeinField';
import type { Point } from '../mining/MiningTypes';
import type { StoneFormId } from '../stones/StoneForm';
import { buildStoneSurfaceData, type StoneSurfaceData } from '../stones/StoneSurface';
import type { StoneMeshData } from '../world/stones/StoneGeometry';
import type { MeshGrid } from '../world/stones/formation/FormationMesh';
import type { CaveScene } from '../world/cave/CaveFormation';
import type { TrailPlan } from '../world/stones/trails/TrailPlan';
import { massifPart } from './massifPart';
import { minedParts } from './minedScene';
import { normalizeRockRecipe, type RockRecipe } from './RockRecipe';

export type { CompositionOptions as RockSceneOptions, GroundHeight };

/** The material of one body, and where the body lies in its vein field. */
export interface PartMaterial {
  /** Key in config/materials.yaml. */
  readonly key: string;
  /** Added to a point of the body, in metres, before the field is read. */
  readonly origin: Point;
  /** Ore through and through, such as a crystal that stands on the rock. */
  readonly solid: boolean;
}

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
  /** Lattice of a formation's body, by which chunks can be taken out of it. */
  readonly grid?: MeshGrid;
  /** By vertex: 1 on broken faces; only on parts that mining has made. */
  readonly fresh?: Float32Array;
  /** The same: how closed in broken faces are. */
  readonly occlusion?: Float32Array;
  /** Absent for plain rock and for homes. */
  readonly material?: PartMaterial;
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
  /** Light and furniture of a cave, which is seen from within. */
  readonly cave?: CaveScene;
  /** Camera placement that shows a formation well; angles in degrees. */
  readonly view?: FormationView;
  /** Whether rules found that view for this very scene, seed and all. */
  readonly composed?: boolean;
  /** Mountainside behind the scene, which is neither mined nor counted in its size. */
  readonly massif?: RockPart;
}

function toPart({ place, settings, mesh, x, y, z, yaw, scale, ground, part, worn, home, grid }: PlacedRock): RockPart {
  return {
    place,
    grid,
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

/** Give every body its place in the vein field, and grow ore on the skin where veins come out. */
function withMaterial(parts: readonly RockPart[], { material, seed }: RockRecipe, rocks: readonly PlacedRock[]): readonly RockPart[] {
  if (material === null) {
    return parts;
  }
  const bears = (part: RockPart): boolean => part.home === undefined && part.worn !== true;
  // A formation is one rock in many bodies, so its veins run on from body to body.
  const whole = parts.some(({ role }) => role !== undefined)
    ? veinOrigin(material, seed, parts.filter(bears).map(({ mesh: { positions }, scale }) => ({ positions, scale })))
    : undefined;
  const outcrops: RockPart[] = [];
  const bodies = parts.map((part, index): RockPart => {
    if (!bears(part)) {
      return part;
    }
    const { mesh, scale } = part;
    const { settings } = rocks[index];
    const origin = whole ?? veinOrigin(material, settings.seed, [{ positions: mesh.positions, scale }]);
    const grown = growOutcrops(mesh, scale, material, origin);
    if (grown !== undefined) {
      const surface = buildStoneSurfaceData(grown, settings);
      outcrops.push({ ...part, mesh: grown, surface, material: { key: material.key, origin, solid: true } });
    }
    return { ...part, material: { key: material.key, origin, solid: false } };
  });
  return [...bodies, ...outcrops];
}

/** Volume of a closed part in the scene, and of the ore in it, in cubic metres. */
export function partOre({ mesh, scale, material }: RockPart, recipe: RockRecipe): { readonly volume: number; readonly ore: number } {
  const positions = mesh.positions.map((value) => value * scale);
  const settings = recipe.material;
  if (material === undefined || settings === null) {
    return { volume: meshVolume({ positions, indices: mesh.indices }), ore: 0 };
  }
  const { volume, ore } = oreVolume({ positions, indices: mesh.indices }, settings, material.origin);
  return { volume, ore: material.solid ? volume : ore };
}

/** Finish a composition with its surface attributes. */
export function sceneFromComposition(
  recipe: RockRecipe,
  { rocks, radius, height, stand, view, composed, trails, cave }: Omit<Composition, 'remeshed'>,
  detail = 1
): RockScene {
  const parts = withMaterial(rocks.map(toPart), recipe, rocks);
  return { recipe, detail, radius, height, stand, view, composed, cave, massif: cave === undefined ? massifPart(recipe, detail) : undefined, ...(recipe.mined === null ? { parts, trails } : minedParts(recipe, parts, recipe.mined, trails)) };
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
