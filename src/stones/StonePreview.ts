import * as THREE from 'three';
import type { ClusterSettings, ProjectState } from '../app/ProjectState';
import { createLabWorldConfig, type WorldConfig } from '../world/WorldConfig';
import {
  resolveStoneFormationGap,
  resolveStoneFormationOffset,
  resolveStoneFragmentRecipe,
  stoneFormationSplits,
  type StoneFragmentId
} from '../world/stones/StoneFormation';
import { StoneClusterComposition } from '../world/stones/StoneClusterComposition';
import type { StoneClusterDescriptor } from '../world/stones/StoneClusterField';
import { clusterLocalToWorld } from '../world/stones/StoneClusterTuning';
import { hashStoneCell } from '../world/stones/StoneRandom';
import { FRACTURED_ROCK_CONFIG, isFracturedRockId, type FracturedRockId } from '../config/fracturedRockConfig';
import { isFacetedRockId, type FacetedRockId } from '../config/facetedRockConfig';
import { FORMATION_CONFIG, isFormationId, type FormationView } from '../config/formationConfig';
import { formationFor, type FormationRequest } from './FormationLoader';
import type { FormationStand } from '../world/stones/formation/FormationLayout';
import { composeCollection, tierDetail } from './CollectionComposition';
import { composeTor } from './TorComposition';
import {
  buildStone,
  buildStoneGeometry,
  generateLabStoneMesh,
  findStage,
  generateStoneFormMesh,
  isClippedStone,
  resolveLabRecipe,
  type ClippedStoneSettings,
  type StoneBuildSettings
} from './StonePipeline';
import { floorRelief } from '../floor/GroundField';
import { decodeSculpt } from '../sculpt/SculptCodec';
import { applySculptOffsets, prepareSculptMesh, sculptKey } from '../sculpt/SculptMesh';
import type { StoneMeshData } from '../world/stones/StoneGeometry';
import { buildModelMesh } from './ImportedModels';
import { stoneShaderConfig } from './StoneMaterial';
import { stageParam } from './StoneStages';

/** Stones from this size step down are too small for cracks and pits. */
const PLAIN_TIER = 2;

export function settingsFromProject(state: ProjectState): StoneBuildSettings {
  return {
    archetype: state.archetype,
    seed: state.seed,
    quality: state.quality,
    stages: state.stages,
    paletteKey: state.paletteKey,
    valueScale: state.valueScale,
    formation: state.formation
  };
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
}

function sinkY(height: number, embed: number, scale: number): number {
  return -embed * height * scale * 0.5;
}

function placeMesh(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  x: number,
  z: number,
  yaw: number,
  scale: number,
  height: number,
  embed: number,
  floorHeight = 0
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.scale.setScalar(scale);
  mesh.rotation.y = yaw;
  mesh.position.set(x, floorHeight + sinkY(height, embed, scale), z);
  return mesh;
}

function formationMeshes(
  settings: StoneBuildSettings,
  parentRecipe: ReturnType<typeof resolveLabRecipe>,
  material: THREE.Material,
  originX: number,
  originZ: number,
  yaw: number,
  scale: number,
  gapRoll: number,
  config: WorldConfig
): { meshes: THREE.Mesh[]; height: number; radius: number } {
  const fragments: readonly StoneFragmentId[] = ['a', 'b'];
  const bodies = fragments.map((fragment) =>
    generateLabStoneMesh(resolveStoneFragmentRecipe(parentRecipe, fragment), settings)
  );
  const major = bodies[0];
  const minor = bodies[1];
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
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const meshes = bodies.map((meshData, piece) => {
    const offsetX = piece === 1 && parted !== undefined ? parted.x : 0;
    const offsetZ = piece === 1 && parted !== undefined ? parted.z : 0;
    return placeMesh(
      buildStoneGeometry(meshData, settings),
      material,
      originX + offsetX * cos + offsetZ * sin,
      originZ - offsetX * sin + offsetZ * cos,
      yaw,
      scale,
      meshData.metrics.height,
      meshData.metrics.embed
    );
  });
  const height = Math.max(...bodies.map((body) => body.metrics.height)) * scale;
  const radius =
    Math.max(...bodies.map((body) => body.metrics.footprintRadius)) * scale +
    (parted !== undefined ? Math.hypot(parted.x, parted.z) : 0);
  return { meshes, height, radius };
}

function singleMesh(state: ProjectState, settings: StoneBuildSettings): StoneMeshData {
  if (state.modelKey === null) {
    return generateStoneFormMesh(settings);
  }
  const shape = findStage(state.stages, 'shape');
  return buildModelMesh(state.modelKey, {
    heightScale: stageParam(shape, 'heightScale', 'shape'),
    depthScale: stageParam(shape, 'depthScale', 'shape')
  });
}

/** One stone, optionally shown as its mated formation pair. */
export function buildSinglePreview(
  state: ProjectState,
  material: THREE.Material
): StonePreviewResult {
  const settings = settingsFromProject(state);
  const { scale } = state;
  const parent =
    state.formationPair && state.modelKey === null && isClippedStone(settings)
      ? resolveLabRecipe(settings)
      : undefined;

  if (parent !== undefined && stoneFormationSplits(parent)) {
    const config = createLabWorldConfig();
    const formed = formationMeshes(settings, parent, material, 0, 0, 0, scale, 0.35, config);
    return {
      meshes: formed.meshes,
      bounds: { radius: Math.max(formed.radius, 0.8), height: formed.height }
    };
  }

  let meshData = singleMesh(state, settings);
  let sculptBase: { base: StoneMeshData; key: string } | undefined;
  if (state.sculpt.active || state.sculptLayer !== null) {
    const base = prepareSculptMesh(meshData, state.brush.resolution);
    const key = sculptKey(base);
    const offsets = decodeSculpt(state.sculptLayer, key, base.metrics.vertexCount);
    sculptBase = { base, key };
    // Brushes edit the shown positions, so they must not be the base's own.
    meshData =
      offsets === undefined
        ? { ...base, positions: base.positions.slice() }
        : applySculptOffsets(base, offsets);
  }
  const { metrics } = meshData;
  const mesh = placeMesh(
    buildStoneGeometry(meshData, settings),
    material,
    0,
    0,
    0,
    scale,
    metrics.height,
    metrics.embed
  );
  return {
    meshes: [mesh],
    bounds: {
      radius: Math.max(metrics.footprintRadius * scale, 0.6),
      height: metrics.height * scale
    },
    sculpt: sculptBase && { mesh, ...sculptBase }
  };
}

function labClusterDescriptor(
  cluster: ClusterSettings,
  paletteKey: ProjectState['paletteKey']
): StoneClusterDescriptor {
  const radius = cluster.radius;
  const minor = radius * cluster.aspect;
  return {
    gridX: 0,
    gridZ: 0,
    seed: Math.trunc(cluster.seed),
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
    minorRadius: minor,
    influenceRadius: radius * 1.12,
    budget: Math.round(cluster.budget),
    biomeIndex: 0,
    paletteKey,
    valueBase: 1,
    mossBase: 0.4,
    mossBias: 0,
    active: true
  };
}

function buildTorPreview(
  state: ProjectState,
  rock: FracturedRockId,
  material: THREE.Material
): StonePreviewResult {
  const { nearDetail, debrisDetail } = FRACTURED_ROCK_CONFIG.mesh;
  const settings = settingsFromProject(state);
  const meshes: THREE.Mesh[] = [];
  let radius = state.cluster.radius;
  let height = 1;
  for (const stone of composeTor(rock, state.cluster)) {
    const { geometry, meshData } = buildStone(
      { ...settings, archetype: stone.rock, seed: stone.seed },
      stone.debris ? debrisDetail : nearDetail
    );
    const { metrics } = meshData;
    meshes.push(
      placeMesh(
        geometry,
        material,
        stone.x,
        stone.z,
        stone.yaw,
        stone.scale,
        metrics.height,
        metrics.embed,
        floorRelief(stone.x, stone.z, state.floor.relief)
      )
    );
    radius = Math.max(
      radius,
      Math.hypot(stone.x, stone.z) + metrics.footprintRadius * stone.scale
    );
    height = Math.max(height, metrics.height * stone.scale);
  }
  return { meshes, bounds: { radius, height } };
}

function buildCollectionPreview(
  state: ProjectState,
  hero: FacetedRockId,
  material: THREE.Material,
  meshDetail: number
): StonePreviewResult {
  const settings = settingsFromProject(state);
  const built = new Map<string, StoneMeshData>();
  const meshOf = (rock: FacetedRockId, seed: number, tier: number): StoneMeshData => {
    const key = `${rock}:${seed}:${tier}`;
    let mesh = built.get(key);
    if (mesh === undefined) {
      const stages =
        tier < PLAIN_TIER ? settings.stages : settings.stages.filter(({ kind }) => kind !== 'fissures');
      mesh = generateStoneFormMesh({ ...settings, stages, archetype: rock, seed }, tierDetail(tier) * meshDetail);
      built.set(key, mesh);
    }
    return mesh;
  };
  const stones = composeCollection(
    hero,
    state.cluster,
    (rock, seed, tier) => meshOf(rock, seed, tier).metrics.footprintRadius
  );
  let radius = 1;
  let height = 1;
  const meshes = stones.map(({ rock, seed, tier, x, z, yaw, scale }) => {
    const mesh = meshOf(rock, seed, tier);
    const { metrics } = mesh;
    radius = Math.max(radius, Math.hypot(x, z) + metrics.footprintRadius * scale);
    height = Math.max(height, metrics.height * scale);
    return placeMesh(
      buildStoneGeometry(mesh, { ...settings, archetype: rock, seed }),
      material,
      x,
      z,
      yaw,
      scale,
      metrics.height,
      metrics.embed,
      floorRelief(x, z, state.floor.relief)
    );
  });
  return { meshes, bounds: { radius, height } };
}

/** What to build for a project; `detail` scales the mesh density for the device or a draft. */
export function formationRequest(state: ProjectState, detail = 1): FormationRequest | undefined {
  return isFormationId(state.archetype)
    ? {
        id: state.archetype,
        seed: state.seed,
        controls: { ...state.formation, detail: state.formation.detail * detail }
      }
    : undefined;
}

function buildFormationPreview(
  state: ProjectState,
  request: FormationRequest,
  material: THREE.Material
): StonePreviewResult {
  const settings = settingsFromProject(state);
  const { pieces, stand, radius, height } = formationFor(request);
  return {
    meshes: pieces.map(({ mesh }) => new THREE.Mesh(buildStoneGeometry(mesh, settings), material)),
    bounds: { radius, height },
    stand,
    view: FORMATION_CONFIG.kinds[request.id].view
  };
}

export function buildClusterPreview(
  state: ProjectState,
  material: THREE.Material,
  rockDetail = 1
): StonePreviewResult {
  const request = formationRequest(state, rockDetail);
  if (request !== undefined) {
    return buildFormationPreview(state, request, material);
  }
  if (isFacetedRockId(state.archetype)) {
    return buildCollectionPreview(state, state.archetype, material, rockDetail);
  }
  if (isFracturedRockId(state.archetype)) {
    return buildTorPreview(state, state.archetype, material);
  }
  const descriptor = labClusterDescriptor(state.cluster, state.paletteKey);
  const config = createLabWorldConfig({
    stoneFormationChance: state.cluster.formationChance,
    stoneClusterBudgetMin: descriptor.budget,
    stoneClusterBudgetMax: descriptor.budget
  });
  const members = new StoneClusterComposition(config).compose(descriptor);
  const meshes: THREE.Mesh[] = [];
  let maxRadius = descriptor.majorRadius;
  let maxHeight = 1;

  for (const spec of members) {
    const seed = hashStoneCell(descriptor.seed, spec.index, spec.variantIndex) >>> 0;
    const settings: ClippedStoneSettings = {
      archetype: spec.archetype,
      seed,
      quality: state.quality,
      stages: state.stages,
      paletteKey: descriptor.paletteKey,
      valueScale: state.valueScale * spec.valueScale
    };
    const parent = resolveLabRecipe(settings);
    const world = clusterLocalToWorld(
      0,
      0,
      descriptor.direction,
      descriptor.majorRadius,
      descriptor.minorRadius,
      spec.localU,
      spec.localV
    );
    const scale = spec.scale;

    if (spec.splitEligible && stoneFormationSplits(parent)) {
      const formed = formationMeshes(
        settings,
        parent,
        material,
        world.x,
        world.z,
        spec.rotationY,
        scale,
        0.4,
        config
      );
      for (const mesh of formed.meshes) {
        mesh.position.y += floorRelief(world.x, world.z, state.floor.relief);
        meshes.push(mesh);
      }
      maxHeight = Math.max(maxHeight, formed.height);
      maxRadius = Math.max(maxRadius, Math.hypot(world.x, world.z) + formed.radius);
    } else {
      const built = buildStone(settings);
      meshes.push(
        placeMesh(
          built.geometry,
          material,
          world.x,
          world.z,
          spec.rotationY,
          scale,
          built.meshData.metrics.height,
          built.meshData.metrics.embed,
          floorRelief(world.x, world.z, state.floor.relief)
        )
      );
      maxHeight = Math.max(maxHeight, built.meshData.metrics.height * scale);
      maxRadius = Math.max(
        maxRadius,
        Math.hypot(world.x, world.z) + built.meshData.metrics.footprintRadius * scale
      );
    }
  }

  return { meshes, bounds: { radius: maxRadius, height: maxHeight } };
}
