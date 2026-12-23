import { FACETED_ROCK_CONFIG, type FacetedRockId } from '../../../config/facetedRockConfig';
import { measureBody } from '../MeshSignals';
import { fingerprintMesh, type StoneMeshData } from '../StoneGeometry';
import { StoneRandom } from '../StoneRandom';
import {
  clamp01,
  resolveCornerBounce,
  resolveCornerMineral,
  resolveCornerTone,
  resolveCornerWeathering,
  smoothstep
} from '../StoneVertexShading';
import { AdaptiveSurface } from './AdaptiveSurface';
import { add, bodyDistance, dot, normalize, scale, subtract, type Vector3 } from './ConvexCut';
import { carveMass, type Carving, type Groove } from './CrackField';
import {
  composeRock,
  NEUTRAL_FACETED_ROCK_CONTROLS,
  type FacetedRockControls,
  type RockShape
} from './FacetedRockShape';
import { createRockBody, type Mass, type RockBody, type SurfaceSample } from './RockBody';

const MAXIMUM_EMBED = 0.6;
const FACE_TINT = 0.055;
const EDGE_LIGHT = [0.45, 1] as const;
const GROUND_BAND = 0.02;
const MOSS_CLIMB = 0.45;
const REFINE_PASSES = 9;
/** Groove outline in half widths: floor, wall top and the end of the worn lip. */
const GROOVE_FLOOR = 0.5;
const GROOVE_WALL = 1;
const GROOVE_LIP = 2.3;
const LIP_DEPTH = 0.12;
const LIP_TILT = 0.75;
const LIP_WEAR = 0.55;
const PIT_CAVITY = 0.5;
/** Lines cut into each bevel, in bevel radii from its rim. */
const BEVEL_OUTLINES = [0, 0.55] as const;
const SHALLOWEST_CROSSING = 0.25;
const BURIED_JOINTS = 4;

interface Vertex {
  readonly point: Vector3;
  readonly normal: Vector3;
  readonly edge: number;
  readonly tint: number;
  readonly crease: number;
  readonly cavity: number;
}

/** Worn edges catch more light in some places than in others. */
function edgeLight([x, y, z]: Vector3, up: number): number {
  const wave = 0.5 + 0.5 * Math.sin(x * 5.1 + z * 3.7) * Math.cos(y * 4.3 - x * 1.9);
  return (EDGE_LIGHT[0] + (EDGE_LIGHT[1] - EDGE_LIGHT[0]) * wave) * (0.55 + 0.45 * clamp01(up + 0.4));
}

function creaseAt(point: Vector3, mass: Mass, others: readonly RockBody[]): number {
  return others.reduce((crease, body) => {
    const distance = body.distance(point);
    return Math.max(crease, clamp01(1 - Math.abs(distance) / mass.creaseReach));
  }, 0);
}

/** Walls deep between two blocks are never seen. */
function isInsideJoint(point: Vector3, { shell, creaseReach }: Mass, others: readonly RockBody[]): boolean {
  return (
    shell !== undefined &&
    bodyDistance(shell, point) < -BURIED_JOINTS * creaseReach &&
    others.some((other) => other.distance(point) < creaseReach)
  );
}

/** Half width of a groove measured along the surface. */
function reachOnSurface(groove: Groove, { point, normal }: SurfaceSample): number {
  const reach = groove.reach(point);
  const facing = dot(normal, groove.across);
  return reach * Math.max(SHALLOWEST_CROSSING, Math.sqrt(Math.max(0, 1 - facing * facing)));
}

/** Push a surface sample into the cracks and pits that cross it. */
function carve(sample: SurfaceSample, { grooves, pits }: Carving) {
  const { point, normal } = sample;
  let depth = 0;
  let cavity = 0;
  let lip = 0;
  let tilt: Vector3 = [0, 0, 0];
  for (const groove of grooves) {
    const reach = reachOnSurface(groove, sample);
    if (reach <= 0) {
      continue;
    }
    const line = groove.line(point);
    const across = Math.abs(line) / reach;
    if (across >= GROOVE_LIP) {
      continue;
    }
    const strength = clamp01(reach / Math.max(groove.reach(point), 1e-6));
    const full = reach * groove.depth;
    const wall = clamp01((across - GROOVE_FLOOR) / (GROOVE_WALL - GROOVE_FLOOR));
    const worn = clamp01((across - GROOVE_WALL) / (GROOVE_LIP - GROOVE_WALL));
    depth = Math.max(depth, full * (1 - wall * (1 - LIP_DEPTH)) * (1 - worn));
    cavity = Math.max(cavity, 1 - wall);
    const rim = wall * (1 - worn) * strength;
    lip = Math.max(lip, rim);
    tilt = add(tilt, scale(groove.across, -Math.sign(line) * rim * LIP_TILT));
  }
  for (const pit of pits) {
    const offset = subtract(point, pit.centre);
    const distance = Math.hypot(...offset) / pit.radius;
    if (distance >= 1.5) {
      continue;
    }
    const wall = clamp01((distance - 0.5) / 0.5);
    const rim = wall * clamp01((1.5 - distance) / 0.5);
    depth = Math.max(depth, pit.depth * (1 - wall));
    cavity = Math.max(cavity, (1 - wall) * PIT_CAVITY);
    tilt = add(tilt, scale(normalize(offset), -rim * LIP_TILT * 0.7));
  }
  const flat = subtract(tilt, scale(normal, dot(tilt, normal)));
  return {
    point: add(point, scale(normal, -depth)),
    normal: normalize(add(normal, flat)),
    cavity,
    lip
  };
}

function carvedSurface(
  mass: Mass,
  body: RockBody,
  others: readonly RockBody[],
  carving: Carving,
  detail: number
): AdaptiveSurface {
  const { mesh } = FACETED_ROCK_CONFIG;
  const surface = new AdaptiveSurface(body, mass.centre, mass.size);
  const extent = Math.cbrt(mass.size[0] * mass.size[1] * mass.size[2]);
  const { grooves, pits } = carving;
  const longest = (extent * mesh.faceLength) / detail;
  const bend = Math.max(mass.bevel * mesh.bevelLength, extent * mesh.shortestLength) / detail;
  const turnLimit = Math.cos((mesh.bendAngle * Math.PI) / 180);
  const isBuried = ({ point }: SurfaceSample): boolean =>
    others.some((other) => other.distance(point) < -mass.creaseReach) || isInsideJoint(point, mass, others);

  surface.refine((from, to) => {
    if (isBuried(from) && isBuried(to)) {
      return extent;
    }
    let wanted = longest;
    const turn = dot(from.normal, to.normal);
    if (turn < turnLimit) {
      wanted = bend;
    }
    for (const groove of grooves) {
      const [a, b] = [groove.line(from.point), groove.line(to.point)];
      const reach = Math.max(groove.reach(from.point), groove.reach(to.point));
      if (reach > 0 && (a * b <= 0 || Math.min(Math.abs(a), Math.abs(b)) < reach * GROOVE_LIP)) {
        wanted = Math.min(wanted, (reach * mesh.crackLength) / detail);
      }
    }
    for (const pit of pits) {
      const near = Math.min(
        Math.hypot(...subtract(from.point, pit.centre)),
        Math.hypot(...subtract(to.point, pit.centre))
      );
      wanted = Math.min(wanted, Math.max(pit.radius, near * 0.9) / Math.min(1, detail));
    }
    return wanted;
  }, REFINE_PASSES);

  // Outline the bevels, so planes stay clean right up to them.
  for (const inset of BEVEL_OUTLINES) {
    surface.cut(({ clearance }) => clearance + inset, () => true);
  }
  for (const groove of grooves) {
    for (const width of [GROOVE_FLOOR, GROOVE_WALL, GROOVE_LIP]) {
      for (const side of [-1, 1]) {
        surface.cut(
          (sample) => groove.line(sample.point) - side * width * reachOnSurface(groove, sample),
          (sample) => groove.reach(sample.point) > 0
        );
      }
    }
  }
  for (const pit of pits) {
    for (const width of [0.5, 1, 1.5]) {
      surface.cut(
        ({ point }) => Math.hypot(...subtract(point, pit.centre)) - width * pit.radius,
        () => true
      );
    }
  }
  // Blocks of one body keep apart; other parts overlap and need a clean seam.
  for (const other of mass.shell === undefined ? others : []) {
    surface.cut(
      ({ point }) => other.distance(point) + GROUND_BAND,
      () => true
    );
  }
  return surface;
}

function emitMass(
  shape: RockShape,
  bodies: readonly RockBody[],
  index: number,
  carving: Carving,
  detail: number,
  vertices: Vertex[],
  indices: number[]
): void {
  const mass = shape.masses[index];
  const others = bodies.filter((_, other) => other !== index);
  const surface = carvedSurface(mass, bodies[index], others, carving, detail);
  const known = new Map<number, number>();
  const vertexOf = (sampleIndex: number): number => {
    let target = known.get(sampleIndex);
    if (target === undefined) {
      const sample = surface.samples[sampleIndex];
      const carved = carve(sample, carving);
      const crease = creaseAt(sample.point, mass, others);
      const placed = shape.bend(carved.point, carved.normal);
      target = vertices.length;
      known.set(sampleIndex, target);
      vertices.push({
        ...placed,
        edge: Math.max(sample.edge, carved.lip * LIP_WEAR) * edgeLight(sample.point, placed.normal[1]) * (1 - carved.cavity),
        tint: sample.tint * FACE_TINT,
        crease,
        cavity: carved.cavity
      });
    }
    return target;
  };
  for (const [a, b, c] of surface.triangles) {
    const middle = scale(
      add(add(surface.samples[a].point, surface.samples[b].point), surface.samples[c].point),
      1 / 3
    );
    const isHidden =
      others.some((other) => other.distance(middle) < -GROUND_BAND) ||
      isInsideJoint(middle, mass, others);
    if (!isHidden) {
      indices.push(vertexOf(a), vertexOf(b), vertexOf(c));
    }
  }
}

/** Generate a carved rock with the same vertex streams as every other stone. */
export function generateFacetedRockMesh(
  id: FacetedRockId,
  seed: number,
  controls: FacetedRockControls = NEUTRAL_FACETED_ROCK_CONTROLS
): StoneMeshData {
  const { mesh } = FACETED_ROCK_CONFIG;
  const shape = composeRock(id, seed, controls);
  const random = StoneRandom.fromSeed(seed).fork(`${id}:carving`);
  const bodies = shape.masses.map(createRockBody);
  const vertices: Vertex[] = [];
  const triangles: number[] = [];
  shape.masses.forEach((mass, index) => {
    const carving = carveMass(
      random.fork(`mass:${index}`),
      mass,
      bodies[index],
      controls.cracks,
      index === 0 ? shape.seamHeight : undefined
    );
    emitMass(shape, bodies, index, carving, controls.detail, vertices, triangles);
  });

  const lowest = vertices.reduce((least, { point }) => Math.min(least, point[1]), Infinity);
  const indices = Uint16Array.from(triangles);
  const positions = Float32Array.from(
    vertices.flatMap(({ point }) => [point[0], point[1] - lowest, point[2]])
  );
  const normals = Float32Array.from(vertices.flatMap(({ normal }) => normal));
  const extent = { ...measureBody(positions), seed: seed + 1 };
  const { height, footprintRadius } = extent;
  const stream = (resolve: (vertex: Vertex, x: number, y: number, z: number) => number) =>
    Float32Array.from(vertices, (vertex, index) =>
      resolve(vertex, positions[index * 3], positions[index * 3 + 1], positions[index * 3 + 2])
    );

  const tones = stream(({ normal, crease, tint }, _x, y) =>
    resolveCornerTone(tint, normal[1], y, height, crease)
  );
  const contactRadius = vertices.reduce((radius, _, index) => {
    const isLow = positions[index * 3 + 1] <= height * mesh.embed + GROUND_BAND;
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
      clamp01(
        Math.max(crease * 0.8, (1 - y / (height * MOSS_CLIMB)) * 0.6) * (0.5 + 0.5 * Math.abs(normal[1]))
      )
    ),
    minerals: stream((_vertex, x, y, z) => resolveCornerMineral(x, y, z, extent)),
    weatherings: stream(({ normal }, x, y, z) =>
      resolveCornerWeathering(x, y, z, normal[1], height, extent)
    ),
    cavities: stream(({ crease, cavity, normal }, _x, y) => {
      const foot = 1 - smoothstep(y, height * mesh.embed * 0.5, height * mesh.footHeight);
      const stain = foot * mesh.footStain * (0.45 + 0.55 * clamp01(0.45 - normal[1]));
      return clamp01(Math.max(cavity, crease * 0.8, stain));
    }),
    metrics: {
      vertexCount: vertices.length,
      triangleCount: indices.length / 3,
      height,
      contactRadius,
      footprintRadius,
      materialHeight: height,
      materialFootprintRadius: footprintRadius,
      embed: Math.min(MAXIMUM_EMBED, mesh.embed * controls.embedScale),
      bedding: 0,
      silhouetteVariant: 'weathered',
      fractureAzimuth: 0,
      contactOffsetX: 0,
      contactOffsetZ: 0,
      fingerprint: fingerprintMesh(positions, tones)
    }
  };
}
