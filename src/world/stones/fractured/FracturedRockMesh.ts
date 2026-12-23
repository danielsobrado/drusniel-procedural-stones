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
  smoothstep
} from '../StoneVertexShading';
import { STONE_MOSS_CLIMB, STONE_MOSS_SHELTER_REACH } from '../StoneGeometryTuning';
import {
  computeCurvature,
  computeSmoothNormals,
  creaseSignal,
  measureBody,
  ridgeSignal,
  type IndexedPositions
} from '../MeshSignals';
import { buildFracturedRockGeometry } from './FracturedRockGeometry';
import {
  applyFracturedRockControls,
  NEUTRAL_FRACTURED_ROCK_CONTROLS,
  varyFracturedRock,
  type FracturedRockControls
} from './FracturedRockShape';
import { valueNoise3 } from './RidgedNoise';

const TWO_PI = Math.PI * 2;
const MAXIMUM_EMBED = 0.6;
const MOSS_PATCH = [0.35, 0.65] as const;

export interface FracturedRockOptions {
  /** Edge subdivisions of the source sphere; defaults to the near level of detail. */
  readonly detail?: number;
  readonly controls?: FracturedRockControls;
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

function resolveDetail(detail: number | undefined, authored: number | undefined): number {
  const { nearDetail, maxDetail } = FRACTURED_ROCK_CONFIG.mesh;
  const finer = (authored ?? nearDetail) / nearDetail;
  const asked = detail === undefined || !Number.isFinite(detail) ? nearDetail : detail;
  return Math.min(maxDetail, Math.max(0, Math.trunc(asked * finer + 1e-6)));
}

/** How a body's surface streams are resolved from its shape alone. */
export interface BodySurface {
  readonly seed: number;
  readonly edgeWear: number;
  readonly embed: number;
  readonly beddingSeam: number;
  readonly strataBanding: number;
  readonly fractureAzimuth: number;
  /** Bedding phase in turns at a body-space point. */
  readonly bedPhase: (x: number, y: number, z: number) => number;
}

/** Build every vertex stream of a welded body standing on y = 0. */
export function buildBodyMesh(geometry: IndexedPositions, body: BodySurface): StoneMeshData {
  const { surface } = FRACTURED_ROCK_CONFIG;
  const { positions, indices } = geometry;
  const normals = computeSmoothNormals(geometry);
  const curvature = computeCurvature(geometry, normals);
  const extent = { ...measureBody(positions), seed: body.seed };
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
    const crease = creaseSignal(curvature[vertex], surface);

    tones[vertex] = resolveCornerTone(0, normalY, y, height, crease);
    wears[vertex] = clamp01(ridgeSignal(curvature[vertex], surface) * body.edgeWear);
    bounces[vertex] = resolveCornerBounce(y, height, normalY, crease);
    weatherings[vertex] = resolveCornerWeathering(x, y, z, normalY, height, extent);
    cavities[vertex] = resolveCornerCavity(crease, normalY);

    const band = 0.5 + 0.5 * Math.sin(body.bedPhase(x, y, z) * TWO_PI);
    const patch = resolveCornerMineral(x, y, z, extent);
    minerals[vertex] = patch + (band - patch) * body.strataBanding;

    const climb = Math.max(
      1 - smoothstep(y, 0, height * STONE_MOSS_CLIMB),
      crease * STONE_MOSS_SHELTER_REACH
    );
    const mossNoise = valueNoise3(
      x / surface.mossPatchSize,
      y / surface.mossPatchSize,
      z / surface.mossPatchSize,
      body.seed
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
      embed: body.embed,
      bedding: body.beddingSeam,
      silhouetteVariant: 'weathered',
      fractureAzimuth: body.fractureAzimuth,
      contactOffsetX: 0,
      contactOffsetZ: 0,
      fingerprint: fingerprintMesh(positions, tones)
    }
  };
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
  const { surface, mesh } = FRACTURED_ROCK_CONFIG;
  const detail = resolveDetail(options.detail ?? controls.detail, spec.detail);
  return buildBodyMesh(buildFracturedRockGeometry(spec, detail, controls), {
    seed: spec.seed,
    edgeWear: surface.edgeWear * controls.edgeWearScale,
    embed: Math.min(MAXIMUM_EMBED, mesh.embed * controls.embedScale),
    beddingSeam: family.beddingSeam,
    strataBanding: family.strataBanding,
    fractureAzimuth: dominantAzimuth(spec),
    bedPhase: (x, y, z) =>
      (y / (spec.size[1] * spec.scale) + x * spec.strataTilt[0] + z * spec.strataTilt[1]) *
      spec.strataFreq *
      0.5
  });
}
