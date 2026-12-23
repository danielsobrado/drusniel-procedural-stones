import {
  FORMATION_CONFIG,
  type FormationControls,
  type FormationId,
  type FormationPart
} from '../../../config/formationConfig';
import { computeCurvature, creaseSignal, measureBody, ridgeSignal } from '../MeshSignals';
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
import { ShaftIndex } from './ShaftIndex';
import { meshField, type NetMesh } from './SurfaceNets';

const MAXIMUM_VERTICES = 65535;
const TONE_SHADE = 0.45;
const CAVITY_SHADE = 0.8;
const MINIMUM_DETAIL = 0.2;
const MOSS_EDGE = [0.82, 0.18] as const;
const MOSS_EDGE_SOFTNESS = 0.07;
const MOSS_FINE_SHARE = 0.16;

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

/** Drop crumbs that carving has cut loose: every solid part reaches down to the floor. */
function withoutLoose({ positions, normals, indices }: NetMesh, floor: number): NetMesh {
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
  return {
    positions,
    normals,
    indices: indices.filter((_, index) => grounded[rootOf(indices[index - (index % 3)])] === 1)
  };
}

/** Drop triangles hidden inside other bodies, and the vertices only they used. */
function withoutHidden(net: NetMesh, body: number, index: ShaftIndex, depth: number): NetMesh {
  const { positions, normals, indices } = net;
  const count = positions.length / 3;
  const hidden = new Uint8Array(count);
  for (let vertex = 0; vertex < count; vertex += 1) {
    const at = vertex * 3;
    hidden[vertex] =
      index.distance(positions[at], positions[at + 1], positions[at + 2], body) < -depth ? 1 : 0;
  }
  const remap = new Int32Array(count).fill(-1);
  const kept: NetMesh = { positions: [], normals: [], indices: [] };
  for (let face = 0; face < indices.length; face += 3) {
    if (hidden[indices[face]] && hidden[indices[face + 1]] && hidden[indices[face + 2]]) {
      continue;
    }
    for (let corner = 0; corner < 3; corner += 1) {
      const vertex = indices[face + corner];
      if (remap[vertex] < 0) {
        remap[vertex] = kept.positions.length / 3;
        for (let axis = 0; axis < 3; axis += 1) {
          kept.positions.push(positions[vertex * 3 + axis]);
          kept.normals.push(normals[vertex * 3 + axis]);
        }
      }
      kept.indices.push(remap[vertex]);
    }
  }
  return kept;
}

function meshBody(body: FormationBody, at: number, index: ShaftIndex, detail: number): NetMesh {
  const { cells, buriedDepth, growOnOverflow } = FORMATION_CONFIG.mesh;
  const field = new BodyField(body);
  let cell = cells[body.part] / Math.max(MINIMUM_DETAIL, detail);
  for (;;) {
    const solid = withoutLoose(meshField(field, cell, -buriedDepth), 0);
    const net = withoutHidden(solid, at, index, field.slack * 0.6 + 0.06);
    if (net.positions.length / 3 <= MAXIMUM_VERTICES) {
      return net;
    }
    cell *= growOnOverflow;
  }
}

interface Surroundings {
  readonly index: ShaftIndex;
  readonly seed: number;
  readonly height: number;
  readonly moss: number;
}

/** Share of the space around a point that other rock takes up. */
function occlusionAt(index: ShaftIndex, x: number, y: number, z: number, nx: number, ny: number, nz: number): number {
  const { occlusion, occlusionStrength } = FORMATION_CONFIG.surface;
  let closed = 0;
  for (const [reach, share] of occlusion) {
    const open = index.distance(x + nx * reach, y + ny * reach, z + nz * reach);
    closed += clamp01(1 - open / reach) * share;
  }
  return clamp01(closed * occlusionStrength);
}

/** Add every surface stream a stone material reads. */
function dress(net: NetMesh, part: FormationPart, around: Surroundings): StoneMeshData {
  const { surface } = FORMATION_CONFIG;
  const { index, seed, height, moss } = around;
  const positions = Float32Array.from(net.positions);
  const normals = Float32Array.from(net.normals);
  const indices = Uint16Array.from(net.indices);
  const curvature = computeCurvature({ positions, indices }, normals);
  const extent = { ...measureBody(positions), seed };
  const { footprintRadius } = extent;
  const count = positions.length / 3;
  const stream = (): Float32Array => new Float32Array(count);
  const [tones, wears, bounces, mosses] = [stream(), stream(), stream(), stream()];
  const [minerals, weatherings, cavities] = [stream(), stream(), stream()];
  const mossAmount = moss * surface.mossShare[part];

  for (let vertex = 0; vertex < count; vertex += 1) {
    const at = vertex * 3;
    const [x, y, z] = [positions[at], positions[at + 1], positions[at + 2]];
    const [nx, ny, nz] = [normals[at], normals[at + 1], normals[at + 2]];
    const crease = creaseSignal(curvature[vertex], surface);
    const closed = occlusionAt(index, x, y, z, nx, ny, nz);
    const shade = Math.max(crease * 0.7, closed);

    tones[vertex] = resolveCornerTone(0, ny, y, height, crease) * (1 - TONE_SHADE * closed);
    wears[vertex] = clamp01(ridgeSignal(curvature[vertex], surface) * surface.edgeWear * (1 - closed));
    bounces[vertex] = resolveCornerBounce(y, height, ny, shade);
    minerals[vertex] = resolveCornerMineral(x, y, z, extent);
    weatherings[vertex] = resolveCornerWeathering(x, y, z, ny, height, extent);
    cavities[vertex] = clamp01(Math.max(resolveCornerCavity(crease, ny), closed) * CAVITY_SHADE);

    const patch = surface.mossPatchSize;
    const broad = fieldNoise(x / patch, y / patch, z / patch, seed + 41);
    const finePatch = patch * MOSS_FINE_SHARE;
    const fine = fieldNoise(x / finePatch, y / finePatch, z / finePatch, seed + 43);
    const growth = broad * (1 - surface.mossFrayed) + fine * surface.mossFrayed;
    const level = smoothstep(ny + (growth - 0.5) * 0.35, surface.mossSlope[0], surface.mossSlope[1]);
    const edge = MOSS_EDGE[0] + (MOSS_EDGE[1] - MOSS_EDGE[0]) * mossAmount;
    mosses[vertex] = level * (1 - closed) * smoothstep(growth, edge - MOSS_EDGE_SOFTNESS, edge + MOSS_EDGE_SOFTNESS) * clamp01(mossAmount * 6);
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
      bedding: 0,
      silhouetteVariant: 'weathered',
      fractureAzimuth: 0,
      contactOffsetX: 0,
      contactOffsetZ: 0,
      fingerprint: fingerprintMesh(positions, tones)
    }
  };
}

/** Generate every piece of a rock formation. */
export function generateFormation(
  id: FormationId,
  seed: number,
  controls: FormationControls = FORMATION_CONFIG.kinds[id].defaults
): Formation {
  const { bodies, stand } = planFormation(id, seed, controls);
  const reach = Math.max(...FORMATION_CONFIG.surface.occlusion.map(([distance]) => distance));
  const index = new ShaftIndex(bodies, reach);
  const nets = bodies.map((body, at) => meshBody(body, at, index, controls.detail));
  const height = nets.reduce(
    (most, { positions }) => positions.reduce((top, value, at) => (at % 3 === 1 ? Math.max(top, value) : top), most),
    1
  );
  const pieces = nets.flatMap((net, at): FormationPiece[] =>
    net.indices.length === 0
      ? []
      : [{ part: bodies[at].part, mesh: dress(net, bodies[at].part, { index, seed, height, moss: controls.moss }) }]
  );
  return {
    pieces,
    stand,
    height,
    radius: Math.max(1, ...pieces.map(({ mesh }) => mesh.metrics.footprintRadius))
  };
}

/** The leading body of a formation on its own, centred on the origin. */
export function generateFormationPiece(
  id: FormationId,
  seed: number,
  controls: FormationControls = FORMATION_CONFIG.kinds[id].defaults
): StoneMeshData {
  const { bodies } = planFormation(id, seed, controls);
  const body = bodies.reduce((best, candidate) =>
    Math.max(...candidate.shafts.map(({ top }) => top)) > Math.max(...best.shafts.map(({ top }) => top))
      ? candidate
      : best
  );
  const { x, z } = body.shafts[0];
  const centred: FormationBody = {
    ...body,
    shafts: body.shafts.map((shaft) => ({ ...shaft, x: shaft.x - x, z: shaft.z - z })),
    joints: body.joints.map((joint) => ({ ...joint, x: joint.x - x, z: joint.z - z }))
  };
  const reach = Math.max(...FORMATION_CONFIG.surface.occlusion.map(([distance]) => distance));
  const index = new ShaftIndex([centred], reach);
  const net = meshBody(centred, 0, index, controls.detail);
  const { height } = measureBody(Float32Array.from(net.positions));
  return dress(net, centred.part, { index, seed, height, moss: controls.moss });
}
