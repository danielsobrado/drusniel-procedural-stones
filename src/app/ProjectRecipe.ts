import { normalizeRockRecipe, type RockRecipe } from '../library/RockRecipe';
import type { ProjectState } from './ProjectState';

/**
 * The rock of a project without its stage: light, sky, camera and the walking
 * course stay behind. A stone field is exported as the rock it is made of.
 */
export function recipeFromProject(state: ProjectState): RockRecipe {
  const { mode, arena, surface, floor, sculptLayer, brush, modelKey } = state;
  const cluster = mode === 'cluster' || (mode === 'walk' && arena.place === 'scene');
  return normalizeRockRecipe({
    layout: cluster ? 'cluster' : 'single',
    archetype: state.archetype,
    seed: state.seed,
    quality: state.quality,
    scale: state.scale,
    look: surface.style,
    paletteKey: state.paletteKey,
    valueScale: state.valueScale,
    textureKey: state.textureKey,
    formationPair: state.formationPair,
    stages: state.stages,
    cluster: state.cluster,
    formation: state.formation,
    paths: state.paths,
    ground: floor,
    sculpt: sculptLayer && !cluster ? { ...sculptLayer, resolution: brush.resolution } : null,
    model: cluster ? null : modelKey,
    source: state.source,
    material: state.material,
    mined: cluster ? state.mined?.damage ?? null : null,
    scene: state.scene,
    levels: state.levels
  });
}
