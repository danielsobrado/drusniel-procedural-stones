import { isFacetedRockId, type FacetedRockId } from '../config/facetedRockConfig';
import {
  FORMATION_CONFIG,
  isFormationId,
  type FormationId,
  type FormationPart,
  type FormationView
} from '../config/formationConfig';
import { FRACTURED_ROCK_CONFIG, isFracturedRockId, type FracturedRockId } from '../config/fracturedRockConfig';
import { LIBRARY_CONFIG } from '../config/libraryConfig';
import type { RockRecipe } from '../library/RockRecipe';
import { decodeSculpt } from '../sculpt/SculptCodec';
import { applySculptOffsets, prepareSculptMesh, sculptKey } from '../sculpt/SculptMesh';
import type { FormationStand } from '../world/stones/formation/FormationLayout';
import { generateFormation, type Formation } from '../world/stones/formation/FormationMesh';
import type { IndexedPositions } from '../world/stones/MeshSignals';
import { StoneClusterComposition } from '../world/stones/StoneClusterComposition';
import type { StoneClusterDescriptor } from '../world/stones/StoneClusterField';
import { clusterLocalToWorld } from '../world/stones/StoneClusterTuning';
import {
  resolveStoneFormationGap,
  resolveStoneFormationOffset,
  resolveStoneFragmentRecipe,
  stoneFormationSplits,
  type StoneFragmentId
} from '../world/stones/StoneFormation';
import type { StoneMeshData } from '../world/stones/StoneGeometry';
import { hashStoneCell } from '../world/stones/StoneRandom';
import type { StoneRecipe } from '../world/stones/StoneRecipe';
import { createLabWorldConfig, type WorldConfig } from '../world/WorldConfig';
import { composeCollection, tierDetail } from './CollectionComposition';
import { meshFromModel } from './ModelMesh';
import {
  findStage,
  generateLabStoneMesh,
  generateStoneFormMesh,
  isClippedStone,
  resolveLabRecipe,
  type ClippedStoneSettings,
  type StoneBuildSettings
} from './StoneGeneration';
import { recipeAtSize, viewAtSize } from './SceneSize';
import { stageParam } from './StoneStages';
import { composeTor } from './TorComposition';

/** Stones from this size step down are too small for cracks and pits. */
const PLAIN_TIER = 2;
const FRAGMENTS: readonly StoneFragmentId[] = ['a', 'b'];
const SINGLE_GAP_ROLL = 0.35;
const CLUSTER_GAP_ROLL = 0.4;
const SINGLE_LEAST_RADIUS = 0.6;
const PAIR_LEAST_RADIUS = 0.8;

export type GroundHeight = (x: number, z: number) => number;

export interface CompositionOptions {
  /** Mesh density relative to the authored one. */
  readonly detail?: number;
  /** Ground the rocks stand on, around the scene's origin; level when absent. */
  readonly groundAt?: GroundHeight;
  /** Geometry of the outside mesh a recipe names. */
  readonly model?: IndexedPositions;
  /** The recipe's formation, when it is already built. */
  readonly formation?: Formation;
}

/** A rock with its place in the scene. */
export interface PlacedRock {
  readonly settings: StoneBuildSettings;
  readonly mesh: StoneMeshData;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly scale: number;
  /** Height of the ground it was placed on. */
  readonly ground: number;
  readonly part?: FormationPart;
}

/** A rock that can be meshed again at another density without moving. */
interface RemeshableRock extends PlacedRock {
  readonly remesh: (detail: number) => StoneMeshData;
}

interface PlacedGroup {
  readonly rocks: readonly RemeshableRock[];
  readonly radius: number;
  readonly height: number;
}

/** Mesh that hand edits start from, and the key that ties them to it. */
export interface SculptBase {
  readonly mesh: StoneMeshData;
  readonly key: string;
}

export interface Composition {
  readonly rocks: readonly PlacedRock[];
  readonly radius: number;
  readonly height: number;
  /** Where a person can stand on a formation. */
  readonly stand?: FormationStand;
  /** Camera placement that suits a formation. */
  readonly view?: FormationView;
  readonly sculpt?: SculptBase;
  /** The same rocks in the same places at another mesh density. */
  readonly remeshed: (detail: number) => readonly PlacedRock[];
}

function compositionOf(
  group: PlacedGroup,
  extra: Pick<Composition, 'sculpt'> = {}
): Composition {
  return {
    ...group,
    ...extra,
    remeshed: (detail) => group.rocks.map((rock) => ({ ...rock, mesh: rock.remesh(detail) }))
  };
}

export function buildSettings(recipe: RockRecipe): StoneBuildSettings {
  const { archetype, seed, quality, stages, paletteKey, valueScale, formation } = recipe;
  return { archetype, seed, quality, stages, paletteKey, valueScale, formation };
}

/** Mesh a rock at a share of its authored density. `base` is the kernel's own detail for its role. */
function meshAt(settings: StoneBuildSettings, detail: number, base?: number): StoneMeshData {
  const { archetype, stages } = settings;
  if (isFacetedRockId(archetype)) {
    return generateStoneFormMesh(settings, (base ?? 1) * detail);
  }
  if (isFracturedRockId(archetype)) {
    if (detail === 1) {
      return generateStoneFormMesh(settings, base);
    }
    const authored = base ?? stageParam(findStage(stages, 'strata'), 'detail', 'strata');
    return generateStoneFormMesh(
      settings,
      Math.max(LIBRARY_CONFIG.leastSubdivision, Math.round(authored * detail))
    );
  }
  if (isFormationId(archetype)) {
    const controls = settings.formation ?? FORMATION_CONFIG.kinds[archetype].defaults;
    return generateStoneFormMesh({
      ...settings,
      formation: { ...controls, detail: controls.detail * detail }
    });
  }
  return generateStoneFormMesh(clippedAt(settings, detail));
}

/** Clipped stones are already sparse; from afar they only lose their chips. */
function clippedAt<T extends StoneBuildSettings>(settings: T, detail: number): T {
  return detail >= LIBRARY_CONFIG.chipDetail
    ? settings
    : {
        ...settings,
        stages: settings.stages.map((stage) =>
          stage.kind === 'chips' ? { ...stage, enabled: false } : stage
        )
      };
}

interface Spot {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly scale: number;
  readonly ground: number;
}

function placeRock(
  settings: StoneBuildSettings,
  mesh: StoneMeshData,
  { x, z, yaw, scale, ground }: Spot,
  remesh: RemeshableRock['remesh']
): RemeshableRock {
  const { metrics } = mesh;
  const sunk = -metrics.embed * metrics.height * scale * 0.5;
  return { settings, mesh, x, y: ground + sunk, z, yaw, scale, ground, remesh };
}

/** Both halves of a split stone, parted along their break. */
function placePair(
  settings: StoneBuildSettings,
  parent: StoneRecipe,
  spot: Spot,
  gapRoll: number,
  config: WorldConfig
): PlacedGroup {
  const { x, z, yaw, scale } = spot;
  const recipes = FRAGMENTS.map((fragment) => resolveStoneFragmentRecipe(parent, fragment));
  const [major, minor] = recipes.map((recipe) => generateLabStoneMesh(recipe, settings));
  const gap = resolveStoneFormationGap(
    major.metrics,
    minor.metrics,
    scale,
    gapRoll,
    config.stoneFormationGapRatioMin,
    config.stoneFormationGapRatioMax,
    config.stoneFormationGapMax
  );
  const parted = resolveStoneFormationOffset(major.metrics, minor.metrics, scale, gap);
  const [offsetX, offsetZ] = [parted?.x ?? 0, parted?.z ?? 0];
  const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)];
  const remesh = (piece: number) => (detail: number): StoneMeshData =>
    generateLabStoneMesh(recipes[piece], clippedAt(settings, detail));
  return {
    rocks: [
      placeRock(settings, major, spot, remesh(0)),
      placeRock(
        settings,
        minor,
        { ...spot, x: x + offsetX * cos + offsetZ * sin, z: z - offsetX * sin + offsetZ * cos },
        remesh(1)
      )
    ],
    height: Math.max(major.metrics.height, minor.metrics.height) * scale,
    radius:
      Math.max(major.metrics.footprintRadius, minor.metrics.footprintRadius) * scale +
      Math.hypot(offsetX, offsetZ)
  };
}

function composeSingle(recipe: RockRecipe, detail: number, options: CompositionOptions): Composition {
  const settings = buildSettings(recipe);
  const { scale, model, sculpt } = recipe;
  const spot: Spot = { x: 0, z: 0, yaw: 0, scale, ground: options.groundAt?.(0, 0) ?? 0 };
  if (recipe.formationPair && model === null && isClippedStone(settings)) {
    const parent = resolveLabRecipe(settings);
    if (stoneFormationSplits(parent)) {
      const pair = placePair(settings, parent, spot, SINGLE_GAP_ROLL, createLabWorldConfig());
      return compositionOf({ ...pair, radius: Math.max(pair.radius, PAIR_LEAST_RADIUS) });
    }
  }

  let mesh: StoneMeshData;
  if (model === null) {
    mesh = meshAt(settings, sculpt === null ? detail : 1);
  } else if (options.model === undefined) {
    throw new Error(`The recipe is made from the outside model "${model}"; supply its geometry.`);
  } else {
    const shape = findStage(recipe.stages, 'shape');
    mesh = meshFromModel(options.model, {
      heightScale: stageParam(shape, 'heightScale', 'shape'),
      depthScale: stageParam(shape, 'depthScale', 'shape')
    });
  }
  let base: SculptBase | undefined;
  if (sculpt !== null) {
    const prepared = prepareSculptMesh(mesh, sculpt.resolution);
    base = { mesh: prepared, key: sculptKey(prepared) };
    const offsets = decodeSculpt(sculpt, base.key, prepared.metrics.vertexCount);
    mesh = offsets === undefined ? prepared : applySculptOffsets(prepared, offsets);
  }
  const { metrics } = mesh;
  // Edits and outside meshes exist at one density only.
  const fixed = sculpt !== null || model !== null;
  return compositionOf(
    {
      rocks: [placeRock(settings, mesh, spot, (at) => (fixed ? mesh : meshAt(settings, at)))],
      radius: Math.max(metrics.footprintRadius * scale, SINGLE_LEAST_RADIUS),
      height: metrics.height * scale
    },
    { sculpt: base }
  );
}

/** Footprint and top of rocks placed around the origin. */
function extentOf(rocks: readonly PlacedRock[], leastRadius: number): { radius: number; height: number } {
  return rocks.reduce(
    ({ radius, height }, { x, z, scale, mesh: { metrics } }) => ({
      radius: Math.max(radius, Math.hypot(x, z) + metrics.footprintRadius * scale),
      height: Math.max(height, metrics.height * scale)
    }),
    { radius: leastRadius, height: 1 }
  );
}

function composeTorScene(
  recipe: RockRecipe,
  rock: FracturedRockId,
  detail: number,
  groundAt: GroundHeight
): Composition {
  const { nearDetail, debrisDetail } = FRACTURED_ROCK_CONFIG.mesh;
  const rocks = composeTor(rock, recipe.cluster).map((stone) => {
    const settings = { ...buildSettings(recipe), archetype: stone.rock, seed: stone.seed };
    const base = stone.debris ? debrisDetail : nearDetail;
    return placeRock(
      settings,
      meshAt(settings, detail, base),
      { ...stone, ground: groundAt(stone.x, stone.z) },
      (at) => meshAt(settings, at, base)
    );
  });
  return compositionOf({ rocks, ...extentOf(rocks, recipe.cluster.radius) });
}

function composeCollectionScene(
  recipe: RockRecipe,
  hero: FacetedRockId,
  detail: number,
  groundAt: GroundHeight
): Composition {
  const authored = buildSettings(recipe);
  const plainStages = authored.stages.filter(({ kind }) => kind !== 'fissures');
  const settingsOf = (archetype: FacetedRockId, seed: number, tier: number): StoneBuildSettings => ({
    ...authored,
    stages: tier < PLAIN_TIER ? authored.stages : plainStages,
    archetype,
    seed
  });
  const built = new Map<string, StoneMeshData>();
  const meshOf = (rock: FacetedRockId, seed: number, tier: number): StoneMeshData => {
    const key = `${rock}:${seed}:${tier}`;
    const mesh = built.get(key) ?? meshAt(settingsOf(rock, seed, tier), detail, tierDetail(tier));
    built.set(key, mesh);
    return mesh;
  };
  const stones = composeCollection(
    hero,
    recipe.cluster,
    (rock, seed, tier) => meshOf(rock, seed, tier).metrics.footprintRadius
  );
  const rocks = stones.map((stone) => {
    const { rock, seed, tier, x, z } = stone;
    const settings = settingsOf(rock, seed, tier);
    return placeRock(settings, meshOf(rock, seed, tier), { ...stone, ground: groundAt(x, z) }, (at) =>
      meshAt(settings, at, tierDetail(tier))
    );
  });
  return compositionOf({ rocks, ...extentOf(rocks, 1) });
}

function composeFormationScene(
  recipe: RockRecipe,
  id: FormationId,
  detail: number,
  options: CompositionOptions
): Composition {
  const settings = buildSettings(recipe);
  const { pieces, stand, radius, height } =
    options.formation ??
    generateFormation(id, recipe.seed, { ...recipe.formation, detail: recipe.formation.detail * detail });
  const ground = options.groundAt?.(0, 0) ?? 0;
  return {
    rocks: pieces.map(({ mesh, part }) => ({
      settings,
      mesh,
      part,
      x: 0,
      y: ground,
      z: 0,
      yaw: 0,
      scale: 1,
      ground
    })),
    radius,
    height,
    stand: { ...stand, y: stand.y + ground },
    view: FORMATION_CONFIG.kinds[id].view,
    // Coarse bodies may vanish into their neighbours, so the whole is built again.
    remeshed: (at) =>
      composeFormationScene(recipe, id, at, { groundAt: options.groundAt }).rocks
  };
}

function clusterDescriptor({ cluster, paletteKey }: RockRecipe): StoneClusterDescriptor {
  const { radius, aspect, budget, seed } = cluster;
  return {
    gridX: 0,
    gridZ: 0,
    seed: Math.trunc(seed),
    centerX: 0,
    centerZ: 0,
    height: 0,
    geologyPotential: 0.72,
    moisture: 0.42,
    fertility: 0.4,
    exposure: 0.52,
    disturbance: 0,
    surfaceRockiness: 0.58,
    landformSlope: 0.1,
    landformConvexity: 0.08,
    landformGradientX: 0,
    landformGradientZ: 0.04,
    suitability: 0.46,
    rawActive: true,
    priority: 1,
    process: 'compact',
    strike: 0.35,
    direction: 0.55,
    majorRadius: radius,
    minorRadius: radius * aspect,
    influenceRadius: radius * 1.12,
    budget: Math.round(budget),
    biomeIndex: 0,
    paletteKey,
    valueBase: 1,
    mossBase: 0.4,
    mossBias: 0,
    active: true
  };
}

/** An anchor, its companions and debris, as the world scatters them. */
function composeClippedCluster(recipe: RockRecipe, detail: number, groundAt: GroundHeight): Composition {
  const descriptor = clusterDescriptor(recipe);
  const { majorRadius, minorRadius, direction, budget } = descriptor;
  const config = createLabWorldConfig({
    stoneFormationChance: recipe.cluster.formationChance,
    stoneClusterBudgetMin: budget,
    stoneClusterBudgetMax: budget
  });
  const rocks: RemeshableRock[] = [];
  let radius = majorRadius;
  let height = 1;
  for (const spec of new StoneClusterComposition(config).compose(descriptor)) {
    const settings: ClippedStoneSettings = {
      archetype: spec.archetype,
      seed: hashStoneCell(descriptor.seed, spec.index, spec.variantIndex) >>> 0,
      quality: recipe.quality,
      stages: recipe.stages,
      paletteKey: recipe.paletteKey,
      valueScale: recipe.valueScale * spec.valueScale
    };
    const { x, z } = clusterLocalToWorld(
      0,
      0,
      direction,
      majorRadius,
      minorRadius,
      spec.localU,
      spec.localV
    );
    const spot: Spot = { x, z, yaw: spec.rotationY, scale: spec.scale, ground: groundAt(x, z) };
    const parent = resolveLabRecipe(settings);
    let placed: PlacedGroup;
    if (spec.splitEligible && stoneFormationSplits(parent)) {
      placed = placePair(settings, parent, spot, CLUSTER_GAP_ROLL, config);
    } else {
      const mesh = meshAt(settings, detail);
      placed = {
        rocks: [placeRock(settings, mesh, spot, (at) => meshAt(settings, at))],
        radius: mesh.metrics.footprintRadius * spec.scale,
        height: mesh.metrics.height * spec.scale
      };
    }
    rocks.push(...placed.rocks);
    radius = Math.max(radius, Math.hypot(x, z) + placed.radius);
    height = Math.max(height, placed.height);
  }
  return compositionOf({ rocks, radius, height });
}

/** Place every rock a recipe describes around the origin, at the size of its scene. */
export function composeRocks(recipe: RockRecipe, options: CompositionOptions = {}): Composition {
  const { recipe: sized, density } = recipeAtSize(recipe);
  if (sized === recipe) {
    return composeAuthored(recipe, options);
  }
  const composition = composeAuthored(sized, { ...options, detail: (options.detail ?? 1) * density });
  const { view, remeshed } = composition;
  return {
    ...composition,
    view: view && viewAtSize(view, recipe.scene.size),
    remeshed: (detail) => remeshed(detail * density)
  };
}

function composeAuthored(recipe: RockRecipe, options: CompositionOptions): Composition {
  const { archetype, layout } = recipe;
  const detail = options.detail ?? 1;
  const groundAt = options.groundAt ?? (() => 0);
  if (layout === 'single') {
    return composeSingle(recipe, detail, options);
  }
  if (isFormationId(archetype)) {
    return composeFormationScene(recipe, archetype, detail, options);
  }
  if (isFacetedRockId(archetype)) {
    return composeCollectionScene(recipe, archetype, detail, groundAt);
  }
  return isFracturedRockId(archetype)
    ? composeTorScene(recipe, archetype, detail, groundAt)
    : composeClippedCluster(recipe, detail, groundAt);
}
