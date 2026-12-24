export { MATERIAL_CONFIG, isMaterialKey, isToolKey, registerMaterial, type BreakStyle, type MiningTool, type OwnMaterial, type RockMaterial } from '../config/materialConfig';
export { checkMaterial, defineMaterial, type MaterialOverrides } from './OwnMaterials';
export { previewBreak, type BreakPreview } from './breakJob';
export { breakSolid, type BreakOptions } from './breakSolid';
export { crackField, type CrackField } from './crackField';
export type { Point, RockDamage, RockShard, Solid, Strike, StrikeResult } from './MiningTypes';
export { meshInPlace } from './ShardMesh';
export { buildShardSurface } from './shardSurface';
export { crackStage, meshVolume, NO_DAMAGE, strikeRock, workToBreak, yieldOf } from './strikeRock';
