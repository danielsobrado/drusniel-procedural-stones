import * as THREE from 'three';
import { recipeFromProject } from '../app/ProjectRecipe';
import type { ProjectState } from '../app/ProjectState';
import { isFacetedRockId } from '../config/facetedRockConfig';
import { isFormationId, type FormationView } from '../config/formationConfig';
import { floorRelief } from '../floor/GroundField';
import type { RockRecipe } from '../library/RockRecipe';
import { sceneFromComposition } from '../library/rockScene';
import { createRockMeshes, MASSIF_NAME } from '../library/three/rockObject';
import { pathPlan } from '../settlement/PathSettings';
import type { CaveScene } from '../world/cave/CaveFormation';
import type { TrailPlan } from '../world/stones/trails/TrailPlan';
import type { FormationStand } from '../world/stones/formation/FormationLayout';
import type { StoneMeshData } from '../world/stones/StoneGeometry';
import type { PieceSet } from '../world/stones/pieces/PieceGeometry';
import { createLabWorldConfig, type WorldConfig } from '../world/WorldConfig';
import { formationFor, preparedFor, type FormationRequest } from './FormationLoader';
import { readyModel } from './ImportedModels';
import { recipeAtSize } from './SceneSize';
import { buildSettings, composeRocks, type Composition } from './RockComposition';
import { stoneShaderConfig } from './StoneMaterial';
import type { StoneBuildSettings } from './StonePipeline';

export function settingsFromProject(state: ProjectState): StoneBuildSettings {
  return buildSettings(recipeFromProject(state));
}

export function fieldWorldConfig(state: ProjectState): WorldConfig {
  const grain = stoneShaderConfig(state.stages);
  return createLabWorldConfig({
    seed: Math.trunc(state.field.seed),
    stoneDensity: state.field.density,
    stoneClusterChance: state.field.clusterChance,
    stoneClusterSpacing: state.field.clusterSpacing,
    stoneSingletonChance: state.field.singletonChance,
    stoneFormationChance: state.field.formationChance,
    stoneRadiusDesktop: Math.round(state.field.radiusChunks),
    stoneRadiusCompact: Math.max(2, Math.round(state.field.radiusChunks) - 1),
    stoneDetailRadius: Math.round(state.field.detailRadiusChunks),
    stoneDetailRadiusCompact: Math.max(1, Math.round(state.field.detailRadiusChunks) - 1),
    stoneChunksPerFrame: 2,
    stoneGrainStrength: grain.stoneGrainStrength,
    stoneGrainNormalStrength: grain.stoneGrainNormalStrength,
    stoneGrainSize: grain.stoneGrainSize,
    stoneGrowthDetailStrength: grain.stoneGrowthDetailStrength,
    stoneGrainFadeDistance: 48,
    stoneGrowthDetailFadeDistance: 64
  });
}

export interface PreviewBounds {
  radius: number;
  height: number;
}

/** What brushes need to edit the previewed stone. */
export interface SculptTarget {
  readonly mesh: THREE.Mesh;
  readonly base: Pick<StoneMeshData, 'positions' | 'indices'>;
  readonly key: string;
}

export interface StonePreviewResult {
  meshes: THREE.Mesh[];
  bounds: PreviewBounds;
  sculpt?: SculptTarget;
  /** Where a person can stand for scale. */
  stand?: FormationStand;
  /** Camera placement that shows the whole scene. */
  view?: FormationView;
  /** Whether rules found that placement for this very scene. */
  composed?: boolean;
  /** Mountainside behind the scene. */
  massif?: THREE.Mesh;
  /** Trails and places for homes. */
  trails?: TrailPlan;
  /** Light and furniture of a cave. */
  cave?: CaveScene;
}

function preview(
  recipe: RockRecipe,
  composition: Composition,
  material: THREE.Material,
  detail = 1
): StonePreviewResult {
  const { radius, height, stand, view, composed, sculpt, trails, cave } = composition;
  const all = createRockMeshes(sceneFromComposition(recipe, composition, detail), material);
  const meshes = all.filter(({ name }) => name !== MASSIF_NAME);
  return {
    meshes,
    bounds: { radius, height },
    // Brushes edit the shown positions, so the base keeps its own.
    sculpt: sculpt && {
      mesh: meshes[0],
      base: { positions: sculpt.mesh.positions.slice(), indices: sculpt.mesh.indices },
      key: sculpt.key
    },
    stand,
    view,
    composed,
    massif: all.find(({ name }) => name === MASSIF_NAME),
    trails,
    cave
  };
}

/** One stone, optionally as its mated formation pair. */
function composeStone(state: ProjectState, rockDetail: number, pieces?: PieceSet): readonly [RockRecipe, Composition] {
  const recipe = recipeFromProject({ ...state, mode: 'single' });
  const model = state.modelKey === null ? undefined : readyModel(state.modelKey);
  // Brushes need their fine mesh before the first stroke.
  const { resolution } = state.brush;
  const sculpt = recipe.sculpt ?? (state.sculpt.active ? { key: '', offsets: '', resolution } : null);
  // Generated single stones always show at the full density of their level.
  const detail = state.levels[0].detail * (recipe.source.kind === 'pieces' ? rockDetail : 1);
  return [recipe, composeRocks({ ...recipe, sculpt }, { model, pieces, detail })];
}

export function buildSinglePreview(
  state: ProjectState,
  material: THREE.Material,
  rockDetail = 1,
  pieces?: PieceSet
): StonePreviewResult {
  return preview(...composeStone(state, rockDetail, pieces), material);
}

/** What to build for a recipe; `detail` scales the mesh density for the device or a draft. */
function formationRequest(recipe: RockRecipe, detail: number): FormationRequest | undefined {
  const { recipe: { archetype, seed, formation }, density } = recipeAtSize(recipe);
  return isFormationId(archetype)
    ? { id: archetype, seed, controls: { ...formation, detail: formation.detail * detail * density }, paths: pathPlan(recipe.paths, recipe.ground.key) }
    : undefined;
}

function composeCluster(state: ProjectState, rockDetail: number, pieces?: PieceSet): readonly [RockRecipe, Composition] {
  const recipe = recipeFromProject({ ...state, mode: 'cluster', modelKey: null });
  const nearest = state.levels[0].detail;
  const request = formationRequest(recipe, nearest * rockDetail);
  const fromPieces = recipe.source.kind === 'pieces';
  const { relief } = state.floor;
  const composition = composeRocks(recipe, {
    detail: nearest * (fromPieces || isFacetedRockId(recipe.archetype) ? rockDetail : 1),
    groundAt: request ? undefined : (x, z) => floorRelief(x, z, relief),
    pieces,
    ...(request && (fromPieces ? { prepared: preparedFor(request, recipe.source.loose, recipe.source.bridge) } : { formation: formationFor(request) }))
  });
  return [recipe, composition];
}

export function buildClusterPreview(
  state: ProjectState,
  material: THREE.Material,
  rockDetail = 1,
  pieces?: PieceSet
): StonePreviewResult {
  return preview(...composeCluster(state, rockDetail, pieces), material);
}

/** The scene on stage at every level of detail, nearest first, at full quality. */
export function buildLevelPreviews(state: ProjectState, material: THREE.Material, pieces?: PieceSet): StonePreviewResult[] {
  const [recipe, composition] = state.mode === 'single' ? composeStone(state, 1, pieces) : composeCluster(state, 1, pieces);
  const { remeshed } = composition;
  return state.levels.map(({ detail }, index) =>
    preview(recipe, index === 0 ? composition : { ...composition, rocks: remeshed(detail) }, material, detail)
  );
}
