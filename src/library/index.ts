export {
  DEFAULT_ROCK_LEVELS,
  generateRockLevels,
  generateRockScene,
  partOre,
  settleRockScene,
  type GroundHeight,
  type PartMaterial,
  type RockPart,
  type RockScene,
  type RockSceneOptions
} from './rockScene';
export {
  normalizeRockRecipe,
  ROCK_RECIPE_FORMAT,
  ROCK_RECIPE_VERSION,
  serializeRockRecipe,
  UnsupportedRockRecipeError,
  type RockCluster,
  type RockGroundSettings,
  type RockLayout,
  type RockRecipe,
  type RockSculpt
} from './RockRecipe';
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
  createRockRecipe,
  createStoneRecipeFromPreset,
  getStonePreset,
  listStonePresets,
  type RockRecipeOverrides,
  type StoneAssetRecipeOverrides,
  type StonePreset,
  type StonePresetStageOverride
} from './presets';
export { normalizeMaterial, type MaterialSettings } from '../mining/MaterialSettings';
export { oreVolume, veinDepth, veinShape, veinShare, type VeinShape } from '../mining/VeinField';
export {
  MATERIAL_CONFIG,
  registerMaterial,
  type MaterialPattern,
  type OwnMaterial,
  type PartTextures,
  type RockMaterial,
  type TextureMap,
  type TexturedPart
} from '../config/materialConfig';
export { checkMaterial, defineMaterial, imagesOf, materialFromJson, materialToJson, type MaterialOverrides } from '../mining/OwnMaterials';
export type { LevelSpec } from '../stones/DetailLevels';
export type { SceneSettings } from '../stones/SceneSize';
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
/** Changes when the code or the configuration that generates rocks does, and not with every release. For the keys of a cache. */
export { GENERATOR_VERSION } from './generatorVersion';
export { decodePiece, type PieceGeometry, type PieceSet } from '../world/stones/pieces/PieceGeometry';
export type { PathSettings } from '../settlement/PathSettings';
export type { HomeLight, HomePlan } from '../settlement/homes';
export type { HomeSite, Trail, TrailPlan, TrailPoint } from '../world/stones/trails/TrailPlan';
export { piecesNeeded, type RockSource } from '../stones/RockSource';
export type { StoneMeshData, StoneMeshMetrics } from '../world/stones/StoneGeometry';
export type { StonePaletteKey } from '../world/stones/StonePalette';
export type { StoneStage, StoneStageKind } from '../stones/StoneStages';
export type { StoneSurfaceData } from '../stones/StoneSurface';
export { STONE_STYLES, type StoneStyle } from '../world/stones/StoneStyle';
export type { CaveScene } from '../world/cave/CaveFormation';
export {
  CRYSTAL_SPECIES_IDS,
  crystalParts,
  crystalSpecies,
  growCluster,
  SurfaceProbe,
  type ClusterOptions,
  type ClusterSite,
  type Crystal,
  type CrystalForm,
  type CrystalPart,
  type CrystalSpecies
} from './crystals';
