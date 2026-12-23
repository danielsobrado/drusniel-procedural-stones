import * as THREE from 'three';
import { recipeFromProject } from '../app/ProjectRecipe';
import type { ProjectState } from '../app/ProjectState';
import { FORMATION_CONFIG, isFormationId, type FormationView } from '../config/formationConfig';
import { floorRelief } from '../floor/GroundField';
import type { RockRecipe } from '../library/RockRecipe';
import { sceneFromComposition } from '../library/rockScene';
import { createRockMeshes } from '../library/three/rockObject';
import type { FormationStand } from '../world/stones/formation/FormationLayout';
import { generateFormation, type Formation } from '../world/stones/formation/FormationMesh';
import type { StoneMeshData } from '../world/stones/StoneGeometry';
import { createLabWorldConfig, type WorldConfig } from '../world/WorldConfig';
import { readyModel } from './ImportedModels';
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
  readonly base: StoneMeshData;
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
}

function preview(
  recipe: RockRecipe,
  composition: Composition,
  material: THREE.Material
): StonePreviewResult {
  const { radius, height, stand, view, sculpt } = composition;
  const meshes = createRockMeshes(sceneFromComposition(recipe, composition), material);
  return {
    meshes,
    bounds: { radius, height },
    sculpt: sculpt && { mesh: meshes[0], base: sculpt.mesh, key: sculpt.key },
    stand,
    view
  };
}

/** One stone, optionally shown as its mated formation pair. */
export function buildSinglePreview(
  state: ProjectState,
  material: THREE.Material
): StonePreviewResult {
  const recipe = recipeFromProject({ ...state, mode: 'single' });
  const model = state.modelKey === null ? undefined : readyModel(state.modelKey);
  // Brushes need their fine mesh before the first stroke.
  const { resolution } = state.brush;
  const sculpt = recipe.sculpt ?? (state.sculpt.active ? { key: '', offsets: '', resolution } : null);
  return preview(recipe, composeRocks({ ...recipe, sculpt }, { model }), material);
}

let latestFormation: { readonly key: string; readonly formation: Formation } | undefined;

/** Surface edits rebuild the preview, so the last shape is kept. */
function formationOf({ archetype, seed, formation }: RockRecipe, detail: number): Formation | undefined {
  if (!isFormationId(archetype)) {
    return undefined;
  }
  const controls = { ...formation, detail: formation.detail * detail };
  const key = JSON.stringify([archetype, seed, controls]);
  if (latestFormation?.key !== key) {
    latestFormation = { key, formation: generateFormation(archetype, seed, controls) };
  }
  return latestFormation.formation;
}

export function buildClusterPreview(
  state: ProjectState,
  material: THREE.Material,
  draft = false
): StonePreviewResult {
  const recipe = recipeFromProject({ ...state, mode: 'cluster', modelKey: null });
  const { relief } = state.floor;
  const composition = composeRocks(recipe, {
    groundAt: isFormationId(recipe.archetype) ? undefined : (x, z) => floorRelief(x, z, relief),
    formation: formationOf(recipe, draft ? FORMATION_CONFIG.mesh.farDetail : 1)
  });
  return preview(recipe, composition, material);
}
