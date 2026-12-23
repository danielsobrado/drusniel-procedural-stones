import {
  resolveStoneRecipe,
  type StoneArchetypeId,
  type StoneCut,
  type StoneRecipe
} from '../world/stones/StoneRecipe';
import { resolveQualityStoneRecipe } from '../world/stones/StoneShapeQuality';
import {
  generateStoneMesh,
  type StoneMeshData,
  type StoneMeshOptions
} from '../world/stones/StoneGeometry';
import { StoneRandom } from '../world/stones/StoneRandom';
import type { StoneProfileRing } from '../world/stones/StoneProfile';
import type { StonePaletteKey } from '../world/stones/StonePalette';
import { isFracturedRockId, type FracturedRockId } from '../config/fracturedRockConfig';
import { generateFracturedRockMesh } from '../world/stones/fractured/FracturedRockMesh';
import type { FracturedRockControls } from '../world/stones/fractured/FracturedRockShape';
import { isFacetedRockId } from '../config/facetedRockConfig';
import { generateFacetedRockMesh } from '../world/stones/faceted/FacetedRockMesh';
import type { FacetedRockControls } from '../world/stones/faceted/FacetedRockShape';
import { FORMATION_CONFIG, isFormationId, type FormationControls } from '../config/formationConfig';
import { generateFormationPiece } from '../world/stones/formation/FormationMesh';
import type { StoneFormId } from './StoneForm';
import {
  stageParam,
  type StoneStage,
  type StoneStageKind
} from './StoneStages';

const GOLDEN_ANGLE = 2.399963229728653;

export interface StoneBuildSettings {
  readonly archetype: StoneFormId;
  readonly seed: number;
  /** Pick the best silhouette among several candidate seeds. */
  readonly quality: boolean;
  readonly stages: readonly StoneStage[];
  readonly paletteKey: StonePaletteKey;
  readonly valueScale: number;
  /** Formations only; defaults to the kind's own values. */
  readonly formation?: FormationControls;
}

export type ClippedStoneSettings = StoneBuildSettings & { readonly archetype: StoneArchetypeId };

export function isClippedStone(settings: StoneBuildSettings): settings is ClippedStoneSettings {
  const { archetype } = settings;
  return !isFracturedRockId(archetype) && !isFacetedRockId(archetype) && !isFormationId(archetype);
}

export function findStage(
  stages: readonly StoneStage[],
  kind: StoneStageKind
): StoneStage | undefined {
  return stages.find((stage) => stage.kind === kind);
}

function stageOn(stages: readonly StoneStage[], kind: StoneStageKind): boolean {
  return findStage(stages, kind)?.enabled ?? false;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

/** Scale every profile ring's radii; extra taper narrows the body with height. */
function reshapeProfileRings(
  rings: readonly StoneProfileRing[],
  taperScale: number,
  topScale: number
): readonly StoneProfileRing[] {
  if (taperScale === 1 && topScale === 1) {
    return rings;
  }
  return rings.map((ring) => {
    const taperFactor = clamp(1 - (taperScale - 1) * 0.35 * ring.height, 0.15, 2.2);
    const crownBlend = clamp((ring.height - 0.55) / 0.45, 0, 1);
    const crownFactor = clamp(1 + (topScale - 1) * crownBlend, 0.15, 1.9);
    const factor = taperFactor * crownFactor;
    if (factor === 1) {
      return ring;
    }
    return {
      ...ring,
      centerX: ring.centerX * factor,
      centerZ: ring.centerZ * factor,
      radii: ring.radii.map((radius) => radius * factor)
    };
  });
}

function synthesizeCuts(
  recipe: StoneRecipe,
  count: number,
  depthScale: number
): StoneCut[] {
  const random = StoneRandom.fromSeed(recipe.seed).fork('lab-extra-cuts');
  const axis = random.range(0, Math.PI * 2);
  const cuts: StoneCut[] = [];
  for (let index = 0; index < count; index += 1) {
    const stream = random.fork(`cut:${index}`);
    const normalY = stream.range(0.1, 0.6);
    const azimuth = axis + index * GOLDEN_ANGLE + stream.signed(0.5);
    const horizontal = Math.sqrt(Math.max(0, 1 - normalY * normalY));
    cuts.push({
      normalX: Math.cos(azimuth) * horizontal,
      normalY,
      normalZ: Math.sin(azimuth) * horizontal,
      depthFraction: clamp(stream.range(0.08, 0.2) * depthScale, 0.02, 0.5)
    });
  }
  return cuts;
}

function adjustCutList(
  recipe: StoneRecipe,
  cuts: readonly StoneCut[],
  extra: number,
  depthScale: number
): readonly StoneCut[] {
  let result = cuts.map((cut) => ({
    ...cut,
    depthFraction: clamp(cut.depthFraction * depthScale, 0.005, 0.5)
  }));
  if (extra < 0) {
    result = result.slice(0, Math.max(0, result.length + extra));
  } else if (extra > 0) {
    result = [...result, ...synthesizeCuts(recipe, extra, depthScale)];
  }
  return result;
}

/** Apply the enabled Lab stages to an already resolved recipe. */
export function applyStagesToRecipe(
  recipe: StoneRecipe,
  stages: readonly StoneStage[]
): StoneRecipe {
  if (recipe.inheritedSurface) {
    return recipe;
  }
  let result: StoneRecipe = recipe;

  const shape = findStage(stages, 'shape');
  if (shape) {
    const heightScale = stageParam(shape, 'heightScale', 'shape');
    const depthScale = stageParam(shape, 'depthScale', 'shape');
    const taperScale = stageParam(shape, 'taperScale', 'shape');
    const topScale = stageParam(shape, 'topScale', 'shape');
    const topTiltScale = stageParam(shape, 'topTiltScale', 'shape');
    const leanScale = stageParam(shape, 'leanScale', 'shape');
    const embedScale = stageParam(shape, 'embedScale', 'shape');
    result = {
      ...result,
      height: result.height * heightScale,
      depth: result.depth * depthScale,
      topScale: clamp(result.topScale * topScale, 0.05, 0.99),
      topTiltX: result.topTiltX * topTiltScale,
      topTiltZ: result.topTiltZ * topTiltScale,
      leanX: result.leanX * leanScale,
      leanZ: result.leanZ * leanScale,
      embed: clamp(result.embed * embedScale, 0, 0.6),
      profileRings: reshapeProfileRings(result.profileRings, taperScale, topScale)
    };
  }

  const cutsStage = findStage(stages, 'cuts');
  if (cutsStage === undefined || !cutsStage.enabled) {
    result = { ...result, cuts: [] };
  } else {
    result = {
      ...result,
      cuts: adjustCutList(
        result,
        result.cuts,
        Math.round(stageParam(cutsStage, 'extraCuts', 'cuts')),
        stageParam(cutsStage, 'depthScale', 'cuts')
      )
    };
  }

  const chipsStage = findStage(stages, 'chips');
  if (chipsStage === undefined || !chipsStage.enabled) {
    result = { ...result, chips: [] };
  } else {
    result = {
      ...result,
      chips: adjustCutList(
        result,
        result.chips,
        Math.round(stageParam(chipsStage, 'extraChips', 'chips')),
        stageParam(chipsStage, 'depthScale', 'chips')
      )
    };
  }

  const weathering = findStage(stages, 'weathering');
  if (weathering?.enabled) {
    result = {
      ...result,
      edgeWear: clamp(
        result.edgeWear * stageParam(weathering, 'edgeWearScale', 'weathering'),
        0,
        1.2
      )
    };
  } else {
    result = { ...result, edgeWear: 0 };
  }

  return result;
}

export function resolveStageMeshOptions(
  stages: readonly StoneStage[]
): StoneMeshOptions {
  const indentation = findStage(stages, 'indentation');
  const relief = findStage(stages, 'fracture-relief');
  return {
    indentation: {
      enabled: indentation?.enabled ?? false,
      chance: stageParam(indentation, 'chance', 'indentation'),
      depthScale: stageParam(indentation, 'depthScale', 'indentation')
    },
    fractureRelief: {
      enabled: relief?.enabled ?? false,
      strengthScale: stageParam(relief, 'strength', 'fracture-relief')
    }
  };
}

export function resolveLabRecipe(settings: ClippedStoneSettings): StoneRecipe {
  const base = settings.quality
    ? resolveQualityStoneRecipe(settings.archetype, settings.seed)
    : resolveStoneRecipe(settings.archetype, settings.seed);
  return applyStagesToRecipe(base, settings.stages);
}

export function generateLabStoneMesh(
  recipe: StoneRecipe,
  settings: StoneBuildSettings
): StoneMeshData {
  const includeChips = stageOn(settings.stages, 'chips');
  return generateStoneMesh(recipe, includeChips, resolveStageMeshOptions(settings.stages));
}

type StageReader = (kind: StoneStageKind, key: string, disabled: number) => number;

/** Read a stage parameter, or the given value while its stage is off. */
function stageReader(stages: readonly StoneStage[]): StageReader {
  return (kind, key, disabled) =>
    stageOn(stages, kind) ? stageParam(findStage(stages, kind), key, kind) : disabled;
}

function shapeControls(stages: readonly StoneStage[]) {
  const shape = (key: string): number => stageParam(findStage(stages, 'shape'), key, 'shape');
  return {
    heightScale: shape('heightScale'),
    depthScale: shape('depthScale'),
    taperScale: shape('taperScale'),
    topScale: shape('topScale'),
    topTiltScale: shape('topTiltScale'),
    leanScale: shape('leanScale'),
    embedScale: shape('embedScale')
  };
}

/** Map the stages onto the faceted rock kernel's own terms. */
export function resolveFacetedRockControls(
  stages: readonly StoneStage[],
  detail = 1
): FacetedRockControls {
  const param = stageReader(stages);
  return {
    ...shapeControls(stages),
    edgeWearScale: param('weathering', 'edgeWearScale', 1) * param('paint', 'edges', 0.4),
    extraPlanes: Math.round(param('facets', 'planes', 0)),
    bevelScale: param('facets', 'bevel', 1),
    irregularity: param('facets', 'irregularity', 1),
    extraMasses: Math.round(param('facets', 'masses', 0)),
    extraLevels: Math.round(param('facets', 'levels', 0)),
    levelHeight: param('facets', 'levelHeight', 1),
    walkability: param('facets', 'walkability', 0),
    waistScale: param('facets', 'waist', 1),
    kinkScale: param('facets', 'kink', 1),
    curvatureScale: param('facets', 'curvature', 1),
    extraDamage: Math.round(param('facets', 'damage', 0)),
    extraSteps: Math.round(param('facets', 'steps', 0)),
    extraRubble: Math.round(param('facets', 'rubble', 0)),
    extraBlocks: Math.round(param('facets', 'blocks', 0)),
    blockGapScale: param('facets', 'blockGap', 1),
    blockOffsetScale: param('facets', 'blockOffset', 1),
    cracks: {
      count: Math.round(param('fissures', 'count', 0)),
      rings: param('fissures', 'rings', 0),
      // Coarse meshes belong to small stones, whose cracks must stay readable.
      width: param('fissures', 'width', 0) / detail,
      depth: param('fissures', 'depth', 0),
      length: param('fissures', 'length', 0),
      wander: param('fissures', 'wander', 0),
      branches: param('fissures', 'branches', 0),
      pits: param('fissures', 'pits', 0)
    },
    detail: detail * param('facets', 'detail', 1)
  };
}

/** Map the shape stages onto the fractured rock kernel's own terms. */
export function resolveFracturedRockControls(
  stages: readonly StoneStage[]
): FracturedRockControls {
  const param = stageReader(stages);
  return {
    ...shapeControls(stages),
    extraPlanes: Math.round(param('cuts', 'extraCuts', -Infinity)),
    planeDepthScale: param('cuts', 'depthScale', 1),
    extraChips: Math.round(param('chips', 'extraChips', 0)),
    chipDepthScale: param('chips', 'depthScale', 0),
    crackChance: param('indentation', 'chance', 0),
    crackDepthScale: param('indentation', 'depthScale', 0),
    reliefScale: param('fracture-relief', 'strength', 0),
    edgeWearScale: param('weathering', 'edgeWearScale', 0),
    strataFrequencyScale: param('strata', 'frequency', 1),
    strataDepthScale: param('strata', 'depth', 0),
    softnessScale: param('strata', 'softness', 1),
    footScale: param('strata', 'foot', 0),
    detail: Math.round(stageParam(findStage(stages, 'strata'), 'detail', 'strata'))
  };
}

/** Generate the mesh of any stone form with the enabled stages applied. */
export function generateStoneFormMesh(settings: StoneBuildSettings, detail?: number): StoneMeshData {
  if (isClippedStone(settings)) {
    return generateLabStoneMesh(resolveLabRecipe(settings), settings);
  }
  if (isFacetedRockId(settings.archetype)) {
    return generateFacetedRockMesh(
      settings.archetype,
      settings.seed,
      resolveFacetedRockControls(settings.stages, detail)
    );
  }
  if (isFormationId(settings.archetype)) {
    return generateFormationPiece(
      settings.archetype,
      settings.seed,
      settings.formation ?? FORMATION_CONFIG.kinds[settings.archetype].defaults
    );
  }
  return generateFracturedRockMesh(settings.archetype as FracturedRockId, settings.seed, {
    detail,
    controls: resolveFracturedRockControls(settings.stages)
  });
}
