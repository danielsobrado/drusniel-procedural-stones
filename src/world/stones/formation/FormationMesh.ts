import {
  FORMATION_CONFIG,
  torLayoutOf,
  type FormationControls,
  type FormationId,
  type FormationPart
} from '../../../config/formationConfig';
import { measureBody } from '../MeshSignals';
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
import { fieldNoise } from './FieldNoise';
import { BodyField, type FormationBody } from './FormationField';
import { planFormation, type FormationStand } from './FormationLayout';
import { meshBlocks, type RockBlock } from './BlockNet';
import { splitCreases, type CreasedMesh } from './CreaseNormals';
import { meshField, type FacetNet } from './DualContour';
import { ShaftIndex } from './ShaftIndex';
import { planTor, torDistance } from './TorLayout';

const MAXIMUM_VERTICES = 65535;
/** Faces pointing down this much are left out where another body lies right below. */
const UNDERSIDE = -0.7;
const RESTING_PROBE = 0.1;
/** Low steps across a top wear less brightly than exposed edges. */
const TOP_CALM = 0.6;
/** Share of moss kept between patches, so that no patch ends along a triangle. */
const MOSS_LEAST = 0.25;
const TONE_SHADE = 0.22;
const CAVITY_SHADE = 0.38;
/** Joints between packed columns are gaps too thin to catch light. */
const JOINT_SHADE = 0.95;
/** Bedding of blocks that fell: the shader draws no joints across them. */
const FALLEN = -1;
/** Parts of a body whose lowest point stays above its foot by more than this have come loose. */
const LOOSE_RISE = 0.35;
const BLOCKS_PER_MESH = 420;
const MINIMUM_DETAIL = 0.2;
const MOSS_EDGE = [0.82, 0.18] as const;
const MOSS_EDGE_SOFTNESS = 0.16;
const MOSS_FINE_SHARE = 0.16;
/** How far inside the edge the top above a face is looked up, and the highest edge that still counts. */
const LIP_PROBES = [0.18, 0.36] as const;
const LIP_RISE = 1.2;
const LIP_SLACK = 0.2;

export interface FormationPiece {
  readonly part: FormationPart;
  /** Mesh in the formation's own space, standing on y = 0. */
  readonly mesh: StoneMeshData;
}

export interface Formation {
  readonly pieces: readonly FormationPiece[];
  readonly stand: FormationStand;
  readonly radius: number;
  readonly height: number;
}

/** Answers how far a point is from rock, optionally leaving out one body. */
type NearbyRock = Pick<ShaftIndex, 'distance'>;

/** Drop crumbs that carving has cut loose: every solid part reaches down to the floor. */
function withoutLoose(net: FacetNet, floor: number): FacetNet {
  const { positions, indices } = net;
  const parent = Int32Array.from({ length: positions.length / 3 }, (_, vertex) => vertex);
  const rootOf = (vertex: number): number => {
    let root = vertex;
    while (parent[root] !== root) {
      parent[root] = parent[parent[root]];
      root = parent[root];
    }
    return root;
  };
  for (let index = 0; index < indices.length; index += 1) {
    parent[rootOf(indices[index])] = rootOf(indices[index % 3 === 2 ? index - 2 : index + 1]);
  }
  const grounded = new Uint8Array(parent.length);
  for (let vertex = 0; vertex < parent.length; vertex += 1) {
    if (positions[vertex * 3 + 1] < floor) {
      grounded[rootOf(vertex)] = 1;
    }
  }
  return withFaces(net, (face) => grounded[rootOf(indices[face])] === 1);
}

/** Keep the triangles that pass a test on their first index. */
function withFaces({ positions, indices, facings }: FacetNet, keep: (face: number) => boolean): FacetNet {
  const kept: { indices: number[]; facings: number[] } = { indices: [], facings: [] };
  for (let face = 0; face < indices.length; face += 3) {
    if (keep(face)) {
      kept.indices.push(indices[face], indices[face + 1], indices[face + 2]);
      kept.facings.push(facings[face], facings[face + 1], facings[face + 2]);
    }
  }
  return { positions, ...kept };
}

/** Drop undersides and triangles hidden inside other bodies. */
function withoutHidden(net: FacetNet, body: number, index: NearbyRock, depth: number): FacetNet {
  const { positions, indices } = net;
  const hidden = Uint8Array.from({ length: positions.length / 3 }, (_, vertex) =>
    index.distance(positions[vertex * 3], positions[vertex * 3 + 1], positions[vertex * 3 + 2], body) < -depth ? 1 : 0
  );
  const resting = (face: number): boolean =>
    net.facings[face + 1] < UNDERSIDE &&
    index.distance(
      positions[indices[face] * 3],
      positions[indices[face] * 3 + 1] - RESTING_PROBE,
      positions[indices[face] * 3 + 2],
      body
    ) < 0;
  return withFaces(
    net,
    (face) => !resting(face) && !(hidden[indices[face]] && hidden[indices[face + 1]] && hidden[indices[face + 2]])
  );
}

/** `cover` is the depth below the uncarved rock at which nothing can show. */
function meshBody(body: FormationBody, at: number, index: ShaftIndex, detail: number, cover: number): CreasedMesh {
  const { cells, buriedDepth, growOnOverflow } = FORMATION_CONFIG.mesh;
  const field = new BodyField(body);
  const floor = Math.max(-buriedDepth, field.bounds.min[1]);
  // A bed that rests on others has no foot in the floor of its own.
  const loose = body.shafts.reduce((least, { foot }) => Math.min(least, foot), Infinity) + LOOSE_RISE;
  let cell = cells[body.part] / Math.max(MINIMUM_DETAIL, detail);
  for (;;) {
    const solid = withoutLoose(meshField(field, cell, floor), Math.max(loose, 0));
    const mesh = splitCreases(withoutHidden(solid, at, index, cover));
    if (mesh.positions.length / 3 <= MAXIMUM_VERTICES) {
      return mesh;
    }
    cell *= growOnOverflow;
  }
}

interface Surroundings {
  readonly index: NearbyRock;
  readonly seed: number;
  readonly height: number;
  readonly moss: number;
  /** The surface shader alone decides where moss grows. */
  readonly openGround?: boolean;
  readonly bedding?: number;
  /** Height of the band under each open edge that moss rolls over. */
  readonly lip?: { readonly reach: number; readonly topAt: ShaftIndex['topAt'] };
}

/** Share of the space around a point that other rock takes up. */
function occlusionAt(index: NearbyRock, x: number, y: number, z: number, nx: number, ny: number, nz: number): number {
  const { occlusion, occlusionStrength } = FORMATION_CONFIG.surface;
  let closed = 0;
  for (const [reach, share] of occlusion) {
    const open = index.distance(x + nx * reach, y + ny * reach, z + nz * reach);
    closed += clamp01(1 - open / reach) * share;
  }
  return clamp01(closed * occlusionStrength);
}

/** Moss that rolls over the edge of a top reaches down the face below it: 1 at the edge, 0 at its lowest. */
function rolledMoss(lip: NonNullable<Surroundings['lip']>, x: number, y: number, z: number, nx: number, nz: number): number {
  const level = Math.max(Math.hypot(nx, nz), 1e-3);
  for (const probe of LIP_PROBES) {
    const drop = lip.topAt(x - (nx / level) * probe, z - (nz / level) * probe) - y;
    if (drop > -LIP_SLACK && drop < LIP_RISE) {
      return clamp01(1 - Math.max(0, drop) / lip.reach);
    }
  }
  return 0;
}

/** Add every surface stream a stone material reads. */
function dress(mesh: CreasedMesh, part: FormationPart, around: Surroundings): StoneMeshData {
  const { surface } = FORMATION_CONFIG;
  const { index, seed, height, moss } = around;
  const { positions, normals, ridge, crease: creases } = mesh;
  const indices = Uint16Array.from(mesh.indices);
  const extent = { ...measureBody(positions), seed };
  const { footprintRadius } = extent;
  const count = positions.length / 3;
  const stream = (): Float32Array => new Float32Array(count);
  const [tones, wears, bounces, mosses] = [stream(), stream(), stream(), stream()];
  const [minerals, weatherings, cavities] = [stream(), stream(), stream()];
  const mossAmount = moss * surface.mossShare[part];
  // Tops of packed columns are single faces: pale all over, with moss on some of them.
  const packed = part === 'prism';
  const least = packed ? 0 : MOSS_LEAST;

  for (let vertex = 0; vertex < count; vertex += 1) {
    const at = vertex * 3;
    const [x, y, z] = [positions[at], positions[at + 1], positions[at + 2]];
    const [nx, ny, nz] = [normals[at], normals[at + 1], normals[at + 2]];
    const crease = creases[vertex];
    const closed = occlusionAt(index, x, y, z, nx, ny, nz);
    // Edges wear bright in places, never as an even outline.
    const worn = smoothstep(fieldNoise(x * 1.7, y * 1.7, z * 1.7, seed + 47), 0.25, 0.75);

    // Water runs down steep rock in streaks; between them lie calm patches.
    const steep = around.openGround ? 0 : (1 - Math.abs(ny)) * surface.streaks;
    const calm = smoothstep(fieldNoise(x * 0.28, y * 0.2, z * 0.28, seed + 61), 0.35, 0.65);
    const run = fieldNoise(x * 2.4, y * 0.14, z * 2.4, seed + 53) - 0.5;
    const streak = 1 + run * steep * (0.35 + 0.65 * calm);

    tones[vertex] = clamp01(resolveCornerTone(0, ny, y, height, crease) * (1 - TONE_SHADE * closed) * streak);
    wears[vertex] = clamp01(ridge[vertex] * surface.edgeWear * (0.25 + 0.75 * worn) * (1 - closed) * (1 - (packed ? 0 : TOP_CALM) * clamp01(ny)));
    bounces[vertex] = resolveCornerBounce(y, height, ny, Math.max(crease * 0.7, closed));
    minerals[vertex] = resolveCornerMineral(x, y, z, extent);
    weatherings[vertex] = resolveCornerWeathering(x, y, z, ny, height, extent);
    const joint = packed ? crease * JOINT_SHADE : 0;
    cavities[vertex] = clamp01(Math.max(resolveCornerCavity(crease * 0.6, ny) * CAVITY_SHADE, closed * CAVITY_SHADE, joint));

    const patch = surface.mossPatchSize;
    const broad = fieldNoise(x / patch, y / patch, z / patch, seed + 41);
    const finePatch = patch * MOSS_FINE_SHARE;
    const fine = fieldNoise(x / finePatch, y / finePatch, z / finePatch, seed + 43);
    const growth = broad * (1 - surface.mossFrayed) + fine * surface.mossFrayed;
    const level = smoothstep(ny + (growth - 0.5) * 0.35, surface.mossSlope[0], surface.mossSlope[1]);
    const edge = MOSS_EDGE[0] + (MOSS_EDGE[1] - MOSS_EDGE[0]) * mossAmount;
    const bare = 1 - ridge[vertex] * surface.mossRim;
    mosses[vertex] = around.openGround ? mossAmount : surface.mossStrength * bare * level * (1 - closed * 0.5) * (least + (1 - least) * smoothstep(growth, edge - MOSS_EDGE_SOFTNESS, edge + MOSS_EDGE_SOFTNESS)) * clamp01(mossAmount * 6);
    if (around.lip !== undefined && ny > UNDERSIDE) {
      mosses[vertex] = Math.max(mosses[vertex], rolledMoss(around.lip, x, y, z, nx, nz) * clamp01(mossAmount * 2));
    }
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
      vertexCount: count,
      triangleCount: indices.length / 3,
      height: extent.height,
      contactRadius: footprintRadius,
      footprintRadius,
      materialHeight: height,
      materialFootprintRadius: footprintRadius,
      embed: 0,
      bedding: around.bedding ?? 0,
      silhouetteVariant: 'weathered',
      fractureAzimuth: 0,
      contactOffsetX: 0,
      contactOffsetZ: 0,
      fingerprint: fingerprintMesh(positions, tones)
    }
  };
}

/** A tor: rounded masses parted by sheet joints, with loose rock at the foot. */
function generateTor(id: FormationId, seed: number, controls: FormationControls): Formation {
  const layout = torLayoutOf(id);
  const plan = planTor(seed, controls, layout);
  const index: NearbyRock = { distance: torDistance(plan) };
  const { cells, buried } = layout;
  const { growOnOverflow } = FORMATION_CONFIG.mesh;
  const pieces = plan.bodies
    .map(({ field, loose }, body) => {
      let cell = cells[loose ? 2 : Math.min(body, 1)] / Math.max(MINIMUM_DETAIL, controls.detail);
      for (;;) {
        const net = meshField(field, cell, -buried);
        const mesh = splitCreases(withoutHidden(net, body, index, loose ? 0.02 : field.slack));
        if (mesh.positions.length / 3 <= MAXIMUM_VERTICES) {
          return { part: loose ? ('rubble' as const) : ('block' as const), mesh };
        }
        cell *= growOnOverflow;
      }
    })
    .filter(({ mesh }) => mesh.indices.length > 0);
  const height = Math.max(1, ...pieces.map(({ mesh }) => measureBody(mesh.positions).height));
  const dressed = pieces.map(({ part, mesh }) => ({
    part,
    mesh: dress(mesh, 'block', {
      index, seed, height, moss: controls.moss, openGround: true, bedding: part === 'rubble' ? FALLEN : 0
    })
  }));
  return {
    pieces: dressed,
    stand: plan.stand,
    height,
    radius: Math.max(1, ...dressed.map(({ mesh }) => mesh.metrics.footprintRadius))
  };
}

/** Generate every piece of a rock formation. */
export function generateFormation(
  id: FormationId,
  seed: number,
  controls: FormationControls = FORMATION_CONFIG.kinds[id].defaults
): Formation {
  if (FORMATION_CONFIG.kinds[id].columnStyle === 'massive') {
    return generateTor(id, seed, controls);
  }
  const { bodies, groups, index, stand } = planFormation(id, seed, controls);
  const cover = bodies.reduce((most, body) => Math.max(most, new BodyField(body).slack), 0);
  const meshes = [
    ...bodies.map((body, at) => ({ part: body.part, mesh: meshBody(body, at, index, controls.detail, cover) })),
    ...groups.flatMap(({ part, blocks }) => chunked(blocks).map((chunk) => ({ part, mesh: meshLoose(chunk, part === 'rubble' ? undefined : index) })))
  ].filter(({ mesh }) => mesh.indices.length > 0);
  const height = Math.max(1, ...meshes.map(({ mesh }) => measureBody(mesh.positions).height));
  const pieces = meshes.map(({ part, mesh }) => ({
    part,
    mesh: dress(mesh, part, {
      index, seed, height, moss: controls.moss,
      lip: controls.mossLip > 0 ? { reach: controls.mossLip, topAt: (x, z) => index.topAt(x, z) } : undefined
    })
  }));
  return {
    pieces,
    stand,
    height,
    radius: Math.max(1, ...pieces.map(({ mesh }) => mesh.metrics.footprintRadius))
  };
}

/** Blocks per mesh, so that indices stay within 16 bits. */
function chunked(blocks: readonly RockBlock[]): (readonly RockBlock[])[] {
  return Array.from({ length: Math.ceil(blocks.length / BLOCKS_PER_MESH) }, (_, index) =>
    blocks.slice(index * BLOCKS_PER_MESH, (index + 1) * BLOCKS_PER_MESH)
  );
}

/** Packed blocks hide each other; loose ones lie on carved ground, so all of their faces stay. */
function meshLoose(blocks: readonly RockBlock[], index: ShaftIndex | undefined): CreasedMesh {
  return meshBlocks(blocks, (x, y, z) => index !== undefined && index.distance(x, y, z) < 0);
}

/** The leading piece of a formation on its own, centred on the origin. */
export function generateFormationPiece(
  id: FormationId,
  seed: number,
  controls: FormationControls = FORMATION_CONFIG.kinds[id].defaults
): StoneMeshData {
  if (FORMATION_CONFIG.kinds[id].columnStyle === 'massive') {
    return generateTor(id, seed, { ...controls, columns: 1, rubble: 0 }).pieces[0].mesh;
  }
  const { bodies, groups } = planFormation(id, seed, controls);
  const reach = Math.max(...FORMATION_CONFIG.surface.occlusion.map(([distance]) => distance));
  const topOf = ({ shafts }: FormationBody): number => Math.max(...shafts.map(({ top }) => top));
  const settle = (mesh: CreasedMesh, part: FormationPart, index: ShaftIndex): StoneMeshData =>
    dress(mesh, part, { index, seed, height: measureBody(mesh.positions).height, moss: controls.moss });
  if (bodies.length === 0) {
    const [{ part, blocks }] = groups;
    const index = new ShaftIndex([], reach);
    return settle(meshLoose(chunked(blocks)[0], index), part, index);
  }
  const body = bodies.reduce((best, candidate) => (topOf(candidate) > topOf(best) ? candidate : best));
  const { x, z } = body.shafts[0];
  const centred: FormationBody = {
    ...body,
    shafts: body.shafts.map((shaft) => ({ ...shaft, x: shaft.x - x, z: shaft.z - z }))
  };
  const index = new ShaftIndex([centred.shafts], reach);
  return settle(meshBody(centred, 0, index, controls.detail, 0), centred.part, index);
}
