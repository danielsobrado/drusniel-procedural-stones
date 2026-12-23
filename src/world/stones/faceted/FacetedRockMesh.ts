import {
  FACETED_ROCK_CONFIG,
  type FacetedRockId
} from '../../../config/facetedRockConfig';
import { measureBody } from '../MeshSignals';
import { fingerprintMesh, type StoneMeshData } from '../StoneGeometry';
import {
  clamp01,
  resolveCornerBounce,
  resolveCornerMineral,
  resolveCornerTone,
  resolveCornerWeathering
} from '../StoneVertexShading';
import {
  add,
  bodyDistance,
  cutBody,
  mix,
  normalize,
  pointKey,
  scale,
  type CutPlane,
  type Vector3
} from './ConvexCut';
import {
  composeMasses,
  NEUTRAL_FACETED_ROCK_CONTROLS,
  type FacetedRockControls,
  type Mass
} from './FacetedRockShape';

const MAXIMUM_EMBED = 0.6;
const FACE_TINT = 0.09;
const EDGE_ON_FACE = 0.26;
const EDGE_LIGHT = [0.4, 1] as const;
const GROUND_BAND = 0.02;
const MOSS_CLIMB = 0.45;

interface Corner {
  readonly point: Vector3;
  readonly normal: Vector3;
  readonly edge: number;
  readonly crease: number;
  readonly tint: number;
}

/** A steady pseudo-random share per face, so facets differ slightly in tone. */
function faceTint([x, y, z]: Vector3): number {
  const value = Math.sin(x * 91.7 + y * 47.3 + z * 73.1) * 43758.5453;
  return ((value - Math.floor(value)) * 2 - 1) * FACE_TINT;
}

/** Worn edges catch more light in some places than in others. */
function edgeLight([x, y, z]: Vector3): number {
  const wave = 0.5 + 0.5 * Math.sin(x * 5.1 + z * 3.7) * Math.cos(y * 4.3 - x * 1.9);
  const upward = 0.7 + 0.3 * clamp01(y);
  return (EDGE_LIGHT[0] + (EDGE_LIGHT[1] - EDGE_LIGHT[0]) * wave) * upward;
}

function creaseAt(point: Vector3, others: readonly Mass[]): number {
  const { creaseReach } = FACETED_ROCK_CONFIG.mesh;
  return others.reduce((crease, { planes }) => {
    const distance = bodyDistance(planes, point);
    return Math.max(crease, clamp01(1 - Math.abs(distance) / creaseReach));
  }, 0);
}

/** Bevel corners borrow the face they touch, which turns the bevel into a soft edge. */
function blendNormals(planes: readonly CutPlane[], points: ReadonlyMap<string, number[]>) {
  return (key: string, own: Vector3): Vector3 => {
    const touching = points.get(key) ?? [];
    const faces = touching.filter((plane) => !planes[plane].bevel);
    const source = faces.length > 0 ? faces : touching;
    const sum = source.reduce<Vector3>((total, plane) => add(total, planes[plane].normal), [0, 0, 0]);
    return source.length === 0 ? own : normalize(sum);
  };
}

function emitMass(mass: Mass, others: readonly Mass[], triangles: Corner[]): void {
  const { planes } = mass;
  const { glowWidth } = FACETED_ROCK_CONFIG.mesh;
  const faces = cutBody(planes);
  const byPoint = new Map<string, number[]>();
  for (const { plane, points } of faces) {
    for (const point of points) {
      const key = pointKey(point);
      byPoint.set(key, [...(byPoint.get(key) ?? []), plane]);
    }
  }
  const normalAt = blendNormals(planes, byPoint);
  const corner = (point: Vector3, normal: Vector3, edge: number, tint: number): Corner => ({
    point,
    normal,
    edge: edge * edgeLight(point),
    tint,
    crease: creaseAt(point, others)
  });
  const push = (a: Corner, b: Corner, c: Corner): void => {
    const hidden = others.some(({ planes: other }) =>
      [a, b, c].every(({ point }) => bodyDistance(other, point) < -GROUND_BAND)
    );
    if (!hidden) {
      triangles.push(a, b, c);
    }
  };

  for (const { plane, points } of faces) {
    const { normal, bevel } = planes[plane];
    const tint = bevel ? 0 : faceTint(normal);
    if (bevel) {
      const rim = points.map((point) => corner(point, normalAt(pointKey(point), normal), 1, tint));
      for (let index = 1; index < rim.length - 1; index += 1) {
        push(rim[0], rim[index], rim[index + 1]);
      }
      continue;
    }
    const centre = scale(
      points.reduce<Vector3>((sum, point) => add(sum, point), [0, 0, 0]),
      1 / points.length
    );
    const outer = points.map((point) => corner(point, normal, EDGE_ON_FACE, tint));
    const inner = points.map((point) => {
      const reach = Math.hypot(point[0] - centre[0], point[1] - centre[1], point[2] - centre[2]);
      return corner(mix(point, centre, Math.min(0.55, glowWidth / Math.max(reach, 1e-4))), normal, 0, tint);
    });
    const middle = corner(centre, normal, 0, tint);
    outer.forEach((from, index) => {
      const next = (index + 1) % outer.length;
      push(from, outer[next], inner[next]);
      push(from, inner[next], inner[index]);
      push(inner[index], inner[next], middle);
    });
  }
}

/** Generate a faceted rock with the same vertex streams as every other stone. */
export function generateFacetedRockMesh(
  id: FacetedRockId,
  seed: number,
  controls: FacetedRockControls = NEUTRAL_FACETED_ROCK_CONTROLS
): StoneMeshData {
  const masses = composeMasses(id, seed, controls);
  const triangles: Corner[] = [];
  masses.forEach((mass, index) => {
    emitMass(mass, masses.filter((_, other) => other !== index), triangles);
  });

  const lowest = triangles.reduce((least, { point }) => Math.min(least, point[1]), Infinity);
  const corners: Corner[] = [];
  const known = new Map<string, number>();
  const indices = Uint16Array.from(triangles, (entry) => {
    const key = `${pointKey(entry.point)}|${pointKey(entry.normal)}|${entry.edge}|${entry.tint}`;
    let index = known.get(key);
    if (index === undefined) {
      index = corners.length;
      known.set(key, index);
      corners.push(entry);
    }
    return index;
  });
  const positions = Float32Array.from(
    corners.flatMap(({ point }) => [point[0], point[1] - lowest, point[2]])
  );
  const normals = Float32Array.from(corners.flatMap(({ normal }) => normal));
  const extent = { ...measureBody(positions), seed: seed + 1 };
  const { height, footprintRadius } = extent;
  const stream = (resolve: (corner: Corner, x: number, y: number, z: number) => number) =>
    Float32Array.from(corners, (corner, index) =>
      resolve(corner, positions[index * 3], positions[index * 3 + 1], positions[index * 3 + 2])
    );

  const tones = stream(({ normal, crease, tint }, _x, y) =>
    resolveCornerTone(tint, normal[1], y, height, crease)
  );
  const contactRadius = corners.reduce((radius, _, index) => {
    const isLow = positions[index * 3 + 1] <= height * FACETED_ROCK_CONFIG.mesh.embed + GROUND_BAND;
    return isLow
      ? Math.max(radius, Math.hypot(positions[index * 3], positions[index * 3 + 2]))
      : radius;
  }, 0);

  return {
    positions,
    normals,
    indices,
    tones,
    wears: stream(({ edge, crease }) => clamp01(edge * controls.edgeWearScale * (1 - crease))),
    bounces: stream(({ normal, crease }, _x, y) => resolveCornerBounce(y, height, normal[1], crease)),
    mosses: stream(({ normal, crease }, _x, y) =>
      clamp01(Math.max(crease * 0.8, (1 - y / (height * MOSS_CLIMB)) * 0.6) * (0.5 + 0.5 * Math.abs(normal[1])))
    ),
    minerals: stream((_corner, x, y, z) => resolveCornerMineral(x, y, z, extent)),
    weatherings: stream(({ normal }, x, y, z) =>
      resolveCornerWeathering(x, y, z, normal[1], height, extent)
    ),
    cavities: stream(({ crease }) => crease * 0.75),
    metrics: {
      vertexCount: corners.length,
      triangleCount: indices.length / 3,
      height,
      contactRadius,
      footprintRadius,
      materialHeight: height,
      materialFootprintRadius: footprintRadius,
      embed: Math.min(MAXIMUM_EMBED, FACETED_ROCK_CONFIG.mesh.embed * controls.embedScale),
      bedding: 0,
      silhouetteVariant: 'weathered',
      fractureAzimuth: 0,
      contactOffsetX: 0,
      contactOffsetZ: 0,
      fingerprint: fingerprintMesh(positions, tones)
    }
  };
}
