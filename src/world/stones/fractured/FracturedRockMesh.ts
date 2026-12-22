import {
  FRACTURED_ROCK_CONFIG,
  fracturedRockFamily,
  type FracturedRockId,
  type FracturedRockSpec
} from '../../../config/fracturedRockConfig';
import { fingerprintMesh, type StoneMeshData } from '../StoneGeometry';
import {
  clamp01,
  resolveCornerBounce,
  resolveCornerCavity,
  resolveCornerMineral,
  resolveCornerTone,
  resolveCornerWeathering,
  smoothstep,
  type StoneBodyExtent
} from '../StoneVertexShading';
import { STONE_MOSS_CLIMB, STONE_MOSS_SHELTER_REACH } from '../StoneGeometryTuning';
import { buildFracturedRockGeometry, computeSmoothNormals } from './FracturedRockGeometry';
import {
  applyFracturedRockControls,
  NEUTRAL_FRACTURED_ROCK_CONTROLS,
  varyFracturedRock,
  type FracturedRockControls
} from './FracturedRockShape';
import type { IndexedMesh } from './Icosphere';
import { valueNoise3 } from './RidgedNoise';

const TWO_PI = Math.PI * 2;
const MAXIMUM_EMBED = 0.6;
const MOSS_PATCH = [0.35, 0.65] as const;

export interface FracturedRockOptions {
  /** Edge subdivisions of the source sphere; defaults to the near level of detail. */
  readonly detail?: number;
  readonly controls?: FracturedRockControls;
}

/** Signed curvature per vertex: positive in creases, negative on ridges. */
function computeCurvature({ positions, indices }: IndexedMesh, normals: Float32Array): Float32Array {
  const count = positions.length / 3;
  const sums = new Float32Array(positions.length);
  const lengths = new Float32Array(count);
  const degrees = new Uint16Array(count);
  for (let index = 0; index < indices.length; index += 1) {
    const from = indices[index];
    const to = indices[index % 3 === 2 ? index - 2 : index + 1];
    let squared = 0;
    for (let axis = 0; axis < 3; axis += 1) {
      const delta = positions[to * 3 + axis] - positions[from * 3 + axis];
      sums[from * 3 + axis] += delta;
      squared += delta * delta;
    }
    lengths[from] += Math.sqrt(squared);
    degrees[from] += 1;
  }
  return Float32Array.from({ length: count }, (_, vertex) => {
    const offset = vertex * 3;
    const projected =
      sums[offset] * normals[offset] +
      sums[offset + 1] * normals[offset + 1] +
      sums[offset + 2] * normals[offset + 2];
    return degrees[vertex] === 0 ? 0 : projected / Math.max(lengths[vertex], 1e-6);
  });
}

function measure(
  positions: Float32Array
): Omit<StoneBodyExtent, 'seed'> & { footprintRadius: number } {
  let width = 0;
  let height = 0;
  let depth = 0;
  let footprintRadius = 0;
  for (let offset = 0; offset < positions.length; offset += 3) {
    const x = positions[offset];
    const z = positions[offset + 2];
    width = Math.max(width, Math.abs(x) * 2);
    height = Math.max(height, positions[offset + 1]);
    depth = Math.max(depth, Math.abs(z) * 2);
    footprintRadius = Math.max(footprintRadius, Math.hypot(x, z));
  }
  return { width, height, depth, footprintRadius };
}

function contactRadius(positions: Float32Array, height: number): number {
  const contactHeight = height * FRACTURED_ROCK_CONFIG.mesh.embed;
  let radius = 0;
  for (let offset = 0; offset < positions.length; offset += 3) {
    if (positions[offset + 1] <= contactHeight) {
      radius = Math.max(radius, Math.hypot(positions[offset], positions[offset + 2]));
    }
  }
  return radius;
}

function dominantAzimuth(spec: FracturedRockSpec): number {
  const [x, , z] = spec.cracks[0] ?? spec.planes[0] ?? [1, 0, 0];
  return Math.atan2(z, x);
}

function resolveDetail(detail: number | undefined): number {
  const { nearDetail, maxDetail } = FRACTURED_ROCK_CONFIG.mesh;
  if (detail === undefined || !Number.isFinite(detail)) {
    return nearDetail;
  }
  return Math.min(maxDetail, Math.max(0, Math.trunc(detail)));
}

/** Generate a fractured rock with the same vertex streams as a clipped stone. */
export function generateFracturedRockMesh(
  id: FracturedRockId,
  seed: number,
  options: FracturedRockOptions = {}
): StoneMeshData {
  const controls = options.controls ?? NEUTRAL_FRACTURED_ROCK_CONTROLS;
  const spec = applyFracturedRockControls(varyFracturedRock(id, seed), controls, seed);
  const family = fracturedRockFamily(id);
  const { surface, mesh: meshConfig } = FRACTURED_ROCK_CONFIG;

  const geometry = buildFracturedRockGeometry(spec, resolveDetail(options.detail), controls);
  const { positions, indices } = geometry;
  const normals = computeSmoothNormals(geometry);
  const curvature = computeCurvature(geometry, normals);
  const extent = { ...measure(positions), seed: spec.seed };
  const { height, footprintRadius } = extent;

  const vertexCount = positions.length / 3;
  const tones = new Float32Array(vertexCount);
  const wears = new Float32Array(vertexCount);
  const bounces = new Float32Array(vertexCount);
  const mosses = new Float32Array(vertexCount);
  const minerals = new Float32Array(vertexCount);
  const weatherings = new Float32Array(vertexCount);
  const cavities = new Float32Array(vertexCount);

  for (let vertex = 0; vertex < vertexCount; vertex += 1) {
    const x = positions[vertex * 3];
    const y = positions[vertex * 3 + 1];
    const z = positions[vertex * 3 + 2];
    const normalY = normals[vertex * 3 + 1];
    const crease = smoothstep(curvature[vertex], surface.creaseStart, surface.creaseEnd);
    const ridge = smoothstep(-curvature[vertex], surface.ridgeStart, surface.ridgeEnd);

    tones[vertex] = resolveCornerTone(0, normalY, y, height, crease);
    wears[vertex] = clamp01(ridge * surface.edgeWear * controls.edgeWearScale);
    bounces[vertex] = resolveCornerBounce(y, height, normalY, crease);
    weatherings[vertex] = resolveCornerWeathering(x, y, z, normalY, height, extent);
    cavities[vertex] = resolveCornerCavity(crease, normalY);

    const bed = y / (spec.size[1] * spec.scale) + x * spec.strataTilt[0] + z * spec.strataTilt[1];
    const band = 0.5 + 0.5 * Math.sin(bed * spec.strataFreq * TWO_PI * 0.5);
    const patch = resolveCornerMineral(x, y, z, extent);
    minerals[vertex] = patch + (band - patch) * family.strataBanding;

    const climb = Math.max(
      1 - smoothstep(y, 0, height * STONE_MOSS_CLIMB),
      crease * STONE_MOSS_SHELTER_REACH
    );
    const mossNoise = valueNoise3(
      x / surface.mossPatchSize,
      y / surface.mossPatchSize,
      z / surface.mossPatchSize,
      spec.seed
    );
    mosses[vertex] = clamp01(
      climb *
        (0.45 + 0.55 * Math.abs(normalY)) *
        smoothstep(mossNoise, MOSS_PATCH[0], MOSS_PATCH[1])
    );
  }

  return {
    positions,
    normals,
    tones,
    wears,
    bounces,
    mosses,
    minerals,
    weatherings,
    cavities,
    indices,
    metrics: {
      vertexCount,
      triangleCount: indices.length / 3,
      height,
      contactRadius: contactRadius(positions, height),
      footprintRadius,
      materialHeight: height,
      materialFootprintRadius: footprintRadius,
      embed: Math.min(MAXIMUM_EMBED, meshConfig.embed * controls.embedScale),
      bedding: family.beddingSeam,
      silhouetteVariant: 'weathered',
      fractureAzimuth: dominantAzimuth(spec),
      contactOffsetX: 0,
      contactOffsetZ: 0,
      fingerprint: fingerprintMesh(positions, tones)
    }
  };
}
