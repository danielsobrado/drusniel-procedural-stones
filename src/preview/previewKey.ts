import { massifControls } from '../library/massifPart';
import { stageSize, type ProjectState } from '../app/ProjectState';
import { isFacetedRockId } from '../config/facetedRockConfig';
import { isFormationId } from '../config/formationConfig';
import type { StoneStageKind } from '../stones/StoneStages';

/** Stages that only change the shader. Any other stage is taken to change the mesh. */
const SHADER_STAGES: ReadonlySet<StoneStageKind> = new Set([
  'texture',
  'patina',
  'minerals',
  'ice',
  'dust',
  'snow',
  'paint',
  'grain'
]);

function isShaped({ archetype, modelKey }: ProjectState, kind: StoneStageKind): boolean {
  return kind === 'fissures'
    ? modelKey === null && isFacetedRockId(archetype)
    : !SHADER_STAGES.has(kind);
}

/** What shapes the pieces of ore on the rock; the look of a material is the shader's alone. */
function shapedMaterial(material: ProjectState['material']): unknown {
  if (material?.own === undefined) {
    return material;
  }
  const { look, label, textures, ...shape } = material.own;
  return { ...material, own: shape };
}

/** Identity of the meshes a project asks for, whatever their material. */
export function geometryKey(state: ProjectState, detail: number): string {
  const { mode, archetype, seed, quality, scale, paletteKey, valueScale, modelKey } = state;
  const sculpted = state.sculpt.active || state.sculptLayer !== null;
  return JSON.stringify([
    [mode, archetype, seed, quality, scale, paletteKey, valueScale, modelKey],
    state.stages.filter(({ kind, enabled }) => enabled && isShaped(state, kind)),
    mode === 'single'
      ? [state.formationPair, sculpted && [state.brush.resolution, state.sculptLayer]]
      : [state.cluster, state.floor.relief],
    isFormationId(archetype) && state.formation,
    isFormationId(archetype) && state.paths.count > 0 && [{ ...state.paths, lights: 0, villagers: 0 }, state.floor.key],
    detail,
    ...(state.mined === null || mode === 'single' ? [] : [state.mined.damage]),
    state.source.kind === 'pieces' && state.source,
    shapedMaterial(state.material),
    [stageSize(state), state.levels[0].detail],
    ...(mode !== 'single' && state.floor.massif > 0 ? [massifControls(state.floor)] : []),
    mode === 'walk' && [state.walk, state.arena]
  ]);
}

/** Identity of the ground's shape around those meshes. */
export function groundKey({ floor }: ProjectState): string {
  const drift = floor.drift > 0 && [floor.drift, floor.driftReach, floor.windBearing];
  const scoop = floor.scoop > 0 && [floor.scoop, floor.scoopWidth];
  const shore = floor.water > 0 && [floor.water, floor.waterBearing, floor.waterStart];
  return JSON.stringify([floor.relief, floor.berm, floor.bermWidth, floor.apronWidth, drift, scoop, shore]);
}

/**
 * Whether two states show the same scene, however its controls stand. A build of the same
 * scene is worth showing while a newer one is on its way; one of another scene is not.
 */
export function isSameScene(one: ProjectState, other: ProjectState): boolean {
  return one.mode === other.mode && one.archetype === other.archetype && one.presetId === other.presetId
    && one.modelKey === other.modelKey && (one.mode !== 'walk' || one.arena.place === other.arena.place);
}

/**
 * Identity of an exported model. The whole project counts, so that nothing a model
 * shows can be left out: every level, its look, pictures by their content, and the ground.
 */
export function modelKeyOf(state: ProjectState, choice: unknown): string {
  return JSON.stringify([state, choice]);
}
