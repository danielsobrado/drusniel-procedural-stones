import { isFracturedRockId } from '../config/fracturedRockConfig';
import { isFacetedRockId } from '../config/facetedRockConfig';
import { generateFacetedRockMesh } from '../world/stones/faceted/FacetedRockMesh';
import { isFormationId } from '../config/formationConfig';
import { generateFormationPiece } from '../world/stones/formation/FormationMesh';
import { isStoneFormId, STONE_FORM_IDS, type StoneFormId } from '../stones/StoneForm';
import { generateStoneFormMesh } from '../stones/StoneGeneration';
import { generateFracturedRockMesh } from '../world/stones/fractured/FracturedRockMesh';
import { buildStoneSurfaceData, type StoneSurfaceData } from '../stones/StoneSurface';
import {
  generateStoneMesh,
  type StoneMeshData
} from '../world/stones/StoneGeometry';
import { resolveQualityStoneRecipe } from '../world/stones/StoneShapeQuality';
import { resolveStoneRecipe } from '../world/stones/StoneRecipe';
import {
  normalizeStoneAssetRecipe,
  type StoneAssetRecipeV1
} from './StoneAssetRecipe';

export const DEFAULT_STONE_QUALITY = true as const;

export interface GenerateStoneOptions {
  readonly archetype: StoneFormId;
  readonly seed: number;
  /** Clipped archetypes only. Pick the best silhouette among several deterministic candidate seeds. Defaults to true. */
  readonly quality?: boolean;
  /** Clipped archetypes only. */
  readonly includeChips?: boolean;
  /** Fractured rocks only: edge subdivisions of the source sphere, for levels of detail. */
  readonly detail?: number;
}

export interface GeneratedStone {
  readonly mesh: StoneMeshData;
}

export interface GeneratedStoneAsset extends GeneratedStone {
  readonly assetRecipe: StoneAssetRecipeV1;
  readonly surface: StoneSurfaceData;
}

/**
 * Reject an archetype this version does not know. JavaScript callers are not held to
 * `StoneFormId`, and an unknown id used to surface deep inside recipe resolution as
 * "Cannot read properties of undefined (reading 'heightRatio')".
 */
function assertKnownArchetype(archetype: unknown): asserts archetype is StoneFormId {
  if (!isStoneFormId(archetype)) {
    throw new RangeError(
      `Unknown stone archetype ${JSON.stringify(archetype)}. Expected one of: ${STONE_FORM_IDS.join(', ')}.`
    );
  }
}

/** Generate renderer-neutral geometry without Lab surface settings or browser globals. */
export function generateStone(options: GenerateStoneOptions): GeneratedStone {
  assertKnownArchetype(options.archetype);
  const seed = Number.isFinite(options.seed) ? Math.trunc(options.seed) : 0;
  if (isFracturedRockId(options.archetype)) {
    return {
      mesh: generateFracturedRockMesh(options.archetype, seed, { detail: options.detail })
    };
  }
  if (isFacetedRockId(options.archetype)) {
    return { mesh: generateFacetedRockMesh(options.archetype, seed) };
  }
  if (isFormationId(options.archetype)) {
    return { mesh: generateFormationPiece(options.archetype, seed) };
  }
  const quality = options.quality ?? DEFAULT_STONE_QUALITY;
  const recipe = quality
    ? resolveQualityStoneRecipe(options.archetype, seed)
    : resolveStoneRecipe(options.archetype, seed);
  return {
    mesh: generateStoneMesh(recipe, options.includeChips ?? true)
  };
}

/** Generate the geometry and renderer-neutral surface attributes described by a V1 asset recipe. */
export function generateStoneFromAssetRecipe(raw: unknown): GeneratedStoneAsset {
  const assetRecipe = normalizeStoneAssetRecipe(raw);
  const settings = {
    archetype: assetRecipe.archetype,
    seed: assetRecipe.seed,
    quality: assetRecipe.quality,
    stages: assetRecipe.stages,
    paletteKey: assetRecipe.paletteKey,
    valueScale: assetRecipe.valueScale
  };
  const mesh = generateStoneFormMesh(settings);
  return {
    assetRecipe,
    mesh,
    surface: buildStoneSurfaceData(mesh, settings)
  };
}
