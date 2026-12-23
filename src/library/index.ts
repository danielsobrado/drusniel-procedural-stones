export {
  DEFAULT_STONE_QUALITY,
  generateStone,
  generateStoneFromAssetRecipe,
  type GeneratedStone,
  type GeneratedStoneAsset,
  type GenerateStoneOptions
} from './generateStone';
export {
  STONE_ASSET_RECIPE_VERSION,
  UnsupportedStoneAssetRecipeVersionError,
  createDefaultStoneAssetRecipe,
  normalizeStoneAssetRecipe,
  type StoneAssetRecipeV1
} from './StoneAssetRecipe';
export {
  createStoneRecipeFromPreset,
  getStonePreset,
  listStonePresets,
  type StoneAssetRecipeOverrides,
  type StonePreset,
  type StonePresetStageOverride
} from './presets';
export { STONE_ARCHETYPE_IDS, type StoneArchetypeId } from '../world/stones/StoneRecipe';
export { STONE_FORM_IDS, type StoneFormId } from '../stones/StoneForm';
export { FACETED_ROCK_IDS, type FacetedRockId } from '../config/facetedRockConfig';
export {
  FORMATION_IDS,
  type FormationControls,
  type FormationId,
  type FormationPart
} from '../config/formationConfig';
export {
  generateFormation,
  type Formation,
  type FormationPiece
} from '../world/stones/formation/FormationMesh';
export { FRACTURED_ROCK_IDS, type FracturedRockId } from '../config/fracturedRockConfig';
export type { RockTextureKey } from '../config/rockTextureConfig';
export type { StoneMeshData, StoneMeshMetrics } from '../world/stones/StoneGeometry';
export type { StonePaletteKey } from '../world/stones/StonePalette';
export type { StoneStage, StoneStageKind } from '../stones/StoneStages';
export type { StoneSurfaceData } from '../stones/StoneSurface';
