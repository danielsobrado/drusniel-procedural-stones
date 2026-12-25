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
import { raise } from '../../raise';

const MAXIMUM_EMBED = 0.6;
const FACE_TINT = 0.13;
const EDGE_LIGHT = [0.45, 1] as const;
const GROUND_BAND = 0.02;
const SEAM_EDGE = 1e-3;
const MOSS_CLIMB = 0.45;
const REFINE_PASSES = 9;
/** Groove outline in half widths: floor, wall top and the end of the worn lip. */
const GROOVE_FLOOR = 0.5;
const GROOVE_WALL = 1;
const GROOVE_LIP = 2.3;
const GROOVE_OUTLINES = [GROOVE_FLOOR, GROOVE_WALL, GROOVE_LIP].flatMap((width) => [-width, width]);
const HOLLOW_SHADE = 0.25;
/** Half height of the strip in which a kinked body turns, relative to the body. */
const RIDGE_WIDTH = 0.022;
/** Wear on the upper wall of a crack compared with the lower one, which faces the light. */
const UPPER_LIP = 0.25;
const LIP_DEPTH = 0.12;
const LIP_TILT = 0.75;
const LIP_WEAR = 0.5;
const PIT_CAVITY = 0.5;
/** Lines cut along each bevel, in bevel radii outside its rim. */
const BEVEL_OUTLINES = [0] as const;
const PIT_OUTLINES = [0.5, 1, 1.5] as const;
const SHALLOWEST_CROSSING = 0.25;
/** Parts of a compound rock share its triangles: 0 gives each the full density. */
const PART_THRIFT = 0.6;
/** Below this, bevels of small parts fall apart. */
const MINIMUM_DENSITY = 0.36;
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

/** Distance to the closest neighbouring part, measured once per sample. */
function createNeighbourhood(others: readonly RockBody[]): (sample: SurfaceSample) => number {
  const known = new Map<SurfaceSample, number>();
  return (sample) => {
    let distance = known.get(sample);
    if (distance === undefined) {
      distance = others.reduce((least, other) => Math.min(least, other.distance(sample.point)), Infinity);
      known.set(sample, distance);
    }
    return distance;
  };
}

/** Walls deep between two blocks are never seen. */
function isInsideJoint(point: Vector3, { shell, creaseReach }: Mass, neighbour: number): boolean {
  return (
    shell !== undefined &&
    neighbour < creaseReach &&
    bodyDistance(shell, point) < -BURIED_JOINTS * creaseReach
  );
}

/** Half width of a groove measured along the surface. */
function reachOnSurface(groove: Groove, { point, normal }: SurfaceSample): number {
  const reach = groove.reach(point);
  if (reach <= 0) {
    return 0;
  }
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
    lip = Math.max(lip, rim * (line * groove.across[1] < 0 ? 1 : UPPER_LIP));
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
  neighbourOf: (sample: SurfaceSample) => number,
  carving: Carving,
  detail: number,
  seamHeight?: number
): AdaptiveSurface {
  const { mesh } = FACETED_ROCK_CONFIG;
  const surface = new AdaptiveSurface(body, mass.centre, mass.size);
  const extent = Math.cbrt(mass.size[0] * mass.size[1] * mass.size[2]);
  const { grooves, pits } = carving;
  const longest = (extent * mesh.faceLength) / detail;
  const bend = Math.max(mass.bevel * mesh.bevelLength, extent * mesh.shortestLength) / detail;
  const turnLimit = Math.cos((mesh.bendAngle * Math.PI) / 180);
  const isBuried = (sample: SurfaceSample): boolean => {
    const neighbour = neighbourOf(sample);
    return neighbour < -mesh.creaseReach / 2 || isInsideJoint(sample.point, mass, neighbour);
  };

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
      const reach = Math.max(groove.reach(from.point), groove.reach(to.point));
      if (reach <= 0) {
        continue;
      }
      const [a, b] = [groove.line(from.point), groove.line(to.point)];
      if (a * b <= 0 || Math.min(Math.abs(a), Math.abs(b)) < reach * GROOVE_LIP) {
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
  surface.cutCrests();
  surface.cut(({ clearance }) => ({ value: clearance, scale: 1 }), BEVEL_OUTLINES);
  if (seamHeight !== undefined) {
    // The ridge turns within one narrow strip, so both sides stay flat up to it.
    surface.cut(({ point }) => ({ value: point[1] - seamHeight, scale: extent * RIDGE_WIDTH }), [-1, 1]);
  }
  for (const groove of grooves) {
    surface.cut(
      (sample) => ({ value: groove.line(sample.point), scale: reachOnSurface(groove, sample) }),
      GROOVE_OUTLINES
    );
  }
  for (const { centre, radius } of pits) {
    surface.cut(
      ({ point }) => ({ value: Math.hypot(...subtract(point, centre)), scale: radius }),
      PIT_OUTLINES
    );
  }
  // Blocks of one body keep apart; other parts overlap and need a clean seam.
  for (const other of mass.shell === undefined ? others : []) {
    surface.cut(({ point }) => ({ value: other.distance(point), scale: 1 }), [-GROUND_BAND]);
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
  const others = bodies.filter((_, other) => {
    const { centre, size } = shape.masses[other];
    return (
      other !== index &&
      Math.hypot(...subtract(centre, mass.centre)) <
        Math.hypot(...size) + Math.hypot(...mass.size) + mass.creaseReach
    );
  });
  const neighbourOf = createNeighbourhood(others);
  const surface = carvedSurface(mass, bodies[index], others, neighbourOf, carving, detail, shape.seamHeight);
  const known = new Map<number, number>();
  const vertexOf = (sampleIndex: number): number => {
    let target = known.get(sampleIndex);
    if (target === undefined) {
      const sample = surface.samples[sampleIndex];
      const carved = carve(sample, carving);
      const crease = clamp01(1 - Math.abs(neighbourOf(sample)) / mass.creaseReach);
      const placed = shape.bend(carved.point, carved.normal);
      target = vertices.length;
      known.set(sampleIndex, target);
      vertices.push({
        ...placed,
        edge: Math.max(sample.edge, carved.lip * LIP_WEAR) * edgeLight(sample.point, placed.normal[1]) * (1 - carved.cavity),
        tint: sample.tint * FACE_TINT,
        crease,
        cavity: Math.max(carved.cavity, sample.hollow * HOLLOW_SHADE)
      });
    }
    return target;
  };
  // Seams are cut just inside the neighbour, so a covered triangle has no corner outside it.
  for (const triangle of surface.triangles) {
    const corners = triangle.map((corner) => surface.samples[corner]);
    const isHidden =
      corners.every((sample) => neighbourOf(sample) < SEAM_EDGE - GROUND_BAND) ||
      corners.every((sample) => isInsideJoint(sample.point, mass, neighbourOf(sample)));
    if (!isHidden) {
      indices.push(...triangle.map(vertexOf));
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
  const parts = shape.masses.filter(({ density }) => density === undefined).length;
  shape.masses.forEach((mass, index) => {
    const carving = carveMass(
      random.fork(`mass:${index}`),
      mass,
      bodies[index],
      controls.cracks,
      index === 0 ? shape.seamHeight : undefined
    );
    const density = Math.max(
      MINIMUM_DENSITY * Math.min(1, Math.sqrt(controls.detail)),
      controls.detail * raise(parts, -PART_THRIFT)
    ) * (mass.density ?? 1);
    emitMass(shape, bodies, index, carving, density, vertices, triangles);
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
