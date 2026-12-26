import { FORMATION_CONFIG, isFormationId, type FormationControls, type FormationView } from '../config/formationConfig';
import { LAB_CONFIG } from '../config/labConfig';
import { LIBRARY_CONFIG } from '../config/libraryConfig';
import { isFacetedRockId } from '../config/facetedRockConfig';
import { isFracturedRockId } from '../config/fracturedRockConfig';
import { carvesAtSize } from '../world/stones/carve/Carve';
import type { RockRecipe } from '../library/RockRecipe';

/** How large a scene is, as a multiple of the authored one. */
export interface SceneSettings {
  readonly size: number;
}

export function normalizeScene(raw: unknown): SceneSettings {
  const { min, max, default: usual } = LAB_CONFIG.scene.size;
  const size = (raw as Partial<SceneSettings> | null | undefined)?.size;
  return { size: Math.min(max, Math.max(min, typeof size === 'number' && Number.isFinite(size) ? size : usual)) };
}

/** Grow the masses of a formation; beds, joints, the height of ledges and loose rock keep their size and grow in number. */
function formationAtSize(recipe: RockRecipe, size: number): FormationControls {
  const { formation, archetype } = recipe;
  if (!isFormationId(archetype)) {
    return formation;
  }
  const { columnStyle } = FORMATION_CONFIG.kinds[archetype];
  const grown = {
    ...formation, height: formation.height * size, rubble: formation.rubble * size,
    ...(formation.carves && { carves: carvesAtSize(formation.carves, size) })
  };
  if (columnStyle === 'cave') {
    const { caveLength, caveWidth, caveBend, caveMouth, caveSkylight, caveRoof } = formation;
    return {
      ...formation, height: formation.height * size, caveLength: caveLength * size, caveWidth: caveWidth * size, caveBend: caveBend * size,
      caveMouth: caveMouth * size, caveSkylight: caveSkylight * size, caveRoof: caveRoof * size
    };
  }
  if (columnStyle === 'prismatic') {
    const { columnGrowth } = LIBRARY_CONFIG.sceneSize;
    return {
      ...grown,
      columnWidth: formation.columnWidth * size ** columnGrowth,
      columns: formation.columns * size ** (2 * (1 - columnGrowth))
    };
  }
  return {
    ...grown,
    columnWidth: formation.columnWidth * size,
    // Terraces reach as far as the masses need, in broader steps rather than a long stair.
    ledgeLevels: Math.round(formation.ledgeLevels * Math.sqrt(size)),
    ledgeDepth: formation.ledgeDepth * Math.sqrt(size),
    paving: formation.paving * size
  };
}

/** Mesh density of a scene of this size, relative to the authored one. */
function densityAtSize({ archetype }: RockRecipe, size: number): number {
  // Clipped stones are sparse already.
  const meshed = isFormationId(archetype) || isFacetedRockId(archetype) || isFracturedRockId(archetype);
  return size <= 1 || !meshed ? 1 : size ** -LIBRARY_CONFIG.sceneSize.thrift;
}

export interface SizedRecipe {
  readonly recipe: RockRecipe;
  readonly density: number;
}

/** The recipe that lays a scene out at its size, for one that is laid out as authored. */
export function recipeAtSize(recipe: RockRecipe): SizedRecipe {
  const { size } = recipe.scene;
  if (size === 1 || recipe.layout === 'single') {
    return { recipe, density: 1 };
  }
  const { cluster } = recipe;
  const most = Math.max(cluster.budget, LIBRARY_CONFIG.sceneSize.mostRocks);
  return {
    recipe: {
      ...recipe,
      formation: formationAtSize(recipe, size),
      cluster: {
        ...cluster,
        radius: cluster.radius * size,
        budget: Math.max(1, Math.min(most, Math.round(cluster.budget * size * size)))
      }
    },
    density: densityAtSize(recipe, size)
  };
}

export function viewAtSize(view: FormationView, size: number): FormationView {
  const [x, y, z] = view.target;
  return size === 1
    ? view
    : { ...view, distance: view.distance * size, target: [x * size, y * size, z * size] };
}

/** Ground whose features keep their place beside a scene of another size. */
export function floorAtSize<T extends { readonly waterStart: number; readonly massif: number; readonly massifStart: number }>(floor: T, size: number): T {
  return size === 1
    ? floor
    : { ...floor, waterStart: floor.waterStart * size, massif: floor.massif * size, massifStart: floor.massifStart * size };
}
