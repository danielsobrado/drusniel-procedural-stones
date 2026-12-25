import {
  FORMATION_CONFIG,
  MANTLES,
  SNOW_PILLOW,
  SNOW_FRINGE,
  SNOW_TIDY,
  isCaveId,
  torLayoutOf,
  type FormationControls,
  type FormationId,
  type FormationPart,
  type MantleKind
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
import { latticeOf } from './DistanceLattice';
import { fieldNoise } from './FieldNoise';
import { BodyField, type Bounds, type FormationBody } from './FormationField';
import { planFormation, type FormationStand } from './FormationLayout';
import { meshBlocks, type RockBlock } from './BlockNet';
import { splitCreases, type CreasedMesh } from './CreaseNormals';
import { meshField, softly, type FacetNet, type SolidField } from './DualContour';
import { heightOver, type DrawnMesh } from './DrawnRock';
import { MantleField, settleMantle, type RockDistance } from './MantleField';
import { FRAYED, MANTLE_MARK } from '../StoneMantle';
import { ShaftIndex } from './ShaftIndex';
import type { TrailBody, TrailWork } from '../trails/TrailWork';
import { shapeRock, type RockWork } from '../carve/RockWork';
import type { TrailPlan } from '../trails/TrailPlan';
import type { PathPlan } from '../../../settlement/PathSettings';
import type { TorField } from './TorField';
import { cavePiece, caveSolids, generateCave, type CaveScene } from '../../cave/CaveFormation';
import { planTor, torDistance } from './TorLayout';
import { bedMineral, bedShade, type WindRelief } from './WindRelief';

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
/** Share of a body's triangles below which a part is a splinter. */
const SPLINTER = 0.03;
const MINIMUM_DETAIL = 0.06;
/** Columns lose their worn edges and chips below this detail. */
const WORN_DETAIL = 0.4;
/** Cells grow this much more than a mesh that is too fine asks for. */
const OVERFLOW_ROOM = 1.04;
/** Bodies whose box is larger than this share of the vertices are tried at a coarser scale first; creases then add to them. */
const TRIAL_FROM = 0.5;
const TRIAL_SCALE = 3;
const TRIAL_CREASES = 1.95;
/** Distance between the points at which carved rock is measured for its shade, in metres. */
const SHADE_PITCH = 0.42;
const MOSS_EDGE = [0.82, 0.18] as const;
const MOSS_EDGE_SOFTNESS = 0.16;
const OCCLUSION_REACH = Math.max(...FORMATION_CONFIG.surface.occlusion.map(([reach]) => reach));
/** Depth inside a carved neighbour at which a face cannot show. */
const CARVED_COVER = 0.2;
const MOSS_FINE_SHARE = 0.16;

/** The lattice that a body was meshed on. */
export interface MeshGrid {
  readonly cell: number;
  readonly floor: number;
  /** Kind of layer that lies on the body, if it is not the body itself. */
  readonly mantle?: MantleKind;
}

export interface FormationPiece {
  readonly part: FormationPart;
  /** Lattice of a body or of a layer on it; loose rock has none. */
  readonly grid?: MeshGrid;
  /** Index of the body the mesh belongs to; loose rock has none. */
  readonly place?: number;
  /** Trodden ground, which the floor runs up to instead of piling against it. */
  readonly worn?: boolean;
  /** Index of the home the mesh is. */
  readonly home?: number;
  /** Mesh in the formation's own space, standing on y = 0. */
  readonly mesh: StoneMeshData;
}

export interface Formation {
  readonly pieces: readonly FormationPiece[];
  readonly stand: FormationStand;
  readonly radius: number;
  readonly height: number;
  /** Trails cut into the rock and places for homes beside them. */
  readonly trails?: TrailPlan;
  /** Light and furniture of a hollow that is seen from within. */
  readonly cave?: CaveScene;
}

/** Answers how far a point is from rock, optionally leaving out one body. */
export type NearbyRock = Pick<ShaftIndex, 'distance'>;

/** Carved rock, and a quick smooth reading of it for shade. */
interface CarvedRock extends NearbyRock {
  readonly soft: NearbyRock;
}

/** Finds one vertex that stands for the whole connected part a vertex belongs to. */
function partsOf({ positions, indices }: FacetNet): (vertex: number) => number {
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
  return rootOf;
}

/** Drop crumbs that carving has cut loose: every solid part reaches down to the floor. */
function withoutLoose(net: FacetNet, floor: number): FacetNet {
  const { positions, indices } = net;
  const rootOf = partsOf(net);
  const count = positions.length / 3;
  const grounded = new Uint8Array(count);
  for (let vertex = 0; vertex < count; vertex += 1) {
    if (positions[vertex * 3 + 1] < floor) {
      grounded[rootOf(vertex)] = 1;
    }
  }
  return withFaces(net, (face) => grounded[rootOf(indices[face])] === 1);
}

/** Drop splinters that a trail has cut off a body whose masses need not reach the floor. */
function withoutSplinters(net: FacetNet): FacetNet {
  const { positions, indices } = net;
  const rootOf = partsOf(net);
  const sizes = new Uint32Array(positions.length / 3);
  for (let face = 0; face < indices.length; face += 3) {
    sizes[rootOf(indices[face])] += 1;
  }
  return withFaces(net, (face) => sizes[rootOf(indices[face])] * 3 > indices.length * SPLINTER);
}

/** Drop the parts of a layer that cover less level ground than an area. */
function withoutScraps(net: FacetNet, area: number): FacetNet {
  if (area <= 0) {
    return net;
  }
  const { positions, indices } = net;
  const rootOf = partsOf(net);
  const covered = new Float32Array(positions.length / 3);
  for (let face = 0; face < indices.length; face += 3) {
    const [a, b, c] = [indices[face] * 3, indices[face + 1] * 3, indices[face + 2] * 3];
    const double = (positions[b + 2] - positions[a + 2]) * (positions[c] - positions[a]) - (positions[b] - positions[a]) * (positions[c + 2] - positions[a + 2]);
    covered[rootOf(indices[face])] += Math.max(0, double) / 2;
  }
  return withFaces(net, (face) => covered[rootOf(indices[face])] >= area);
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
export function withoutHidden(net: FacetNet, body: number, index: NearbyRock, depth: number, restingDepth = 0): FacetNet {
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
    ) < -restingDepth;
  return withFaces(
    net,
    (face) => !resting(face) && !(hidden[indices[face]] && hidden[indices[face + 1]] && hidden[indices[face + 2]])
  );
}

/** The cell, or a larger one where a coarse trial shows that the mesh would outgrow its indices. */
function roomyCell(field: BodyField, cell: number, floor: number): number {
  const { min, max } = field.bounds;
  const [wide, high, deep] = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  if (((wide + deep) * high + wide * deep) * 2 < MAXIMUM_VERTICES * TRIAL_FROM * cell * cell) {
    return cell;
  }
  const vertices = (meshField(field, cell * TRIAL_SCALE, floor).positions.length / 3) * TRIAL_SCALE ** 2 * TRIAL_CREASES;
  return cell * Math.max(1, Math.sqrt(vertices / MAXIMUM_VERTICES));
}

type GridMesh = CreasedMesh & { readonly grid?: MeshGrid };

/** `cover` is the depth below the uncarved rock at which nothing can show. */
function meshBody(body: FormationBody, at: number, index: NearbyRock, detail: number, cover: number, trails?: RockWork): GridMesh {
  const { cells, buriedDepth, growOnOverflow } = FORMATION_CONFIG.mesh;
  const field = new BodyField(body);
  const cut = trails?.cut(field) ?? field;
  const floor = Math.max(-buriedDepth, field.bounds.min[1]);
  // A bed or roof that rests on others has no foot in the floor of its own.
  const lowest = body.shafts.reduce((least, { foot }) => Math.min(least, foot), Infinity);
  const loose = body.relief.wind === undefined || lowest > 0 ? lowest + LOOSE_RISE : 0;
  const { wind } = FORMATION_CONFIG.layout;
  const { fracture } = body.relief;
  const sharp = wind.fracture.smooth + (wind.smooth - wind.fracture.smooth) * (fracture?.calm?.amount ?? 0);
  const widest = fracture === undefined ? wind.smooth : sharp;
  const smooth = body.relief.wind && Math.cos((widest * Math.PI) / 180);
  let cell = (body.cell ?? cells[body.part]) / Math.max(MINIMUM_DETAIL, detail);
  if (fracture !== undefined) {
    cell = roomyCell(field, cell, floor);
  }
  for (;;) {
    const solid = withoutLoose(meshField(cut, cell, floor), Math.max(loose, 0));
    const mesh = splitCreases(withoutHidden(solid, at, index, cover), smooth);
    if (mesh.positions.length / 3 <= MAXIMUM_VERTICES) {
      return { ...mesh, grid: { cell, floor } };
    }
    cell *= Math.max(growOnOverflow, Math.sqrt(mesh.positions.length / 3 / MAXIMUM_VERTICES) * OVERFLOW_ROOM);
  }
}

/** What lies round a mesh and colours it. */
export interface Surroundings {
  readonly index: NearbyRock;
  readonly seed: number;
  readonly height: number;
  readonly moss: number;
  /** The surface shader alone decides where moss grows. */
  readonly openGround?: boolean;
  readonly bedding?: number;
  readonly wind?: WindRelief;
  /** Contrast of colour between beds. */
  readonly bedTint?: number;
}

/** Nearby rock as the wind has carved it, so that beds shade each other. */
function carvedRock(bodies: readonly FormationBody[], index: NearbyRock): CarvedRock {
  const fields = bodies.map((body) => new BodyField(body));
  const carved: NearbyRock = {
    distance: (x, y, z, except = -1) => {
      const coarse = index.distance(x, y, z, except);
      const reach = OCCLUSION_REACH;
      if (coarse >= reach) {
        return coarse;
      }
      return fields.reduce((nearest, field, body) => {
        const { min, max } = field.bounds;
        const outside =
          body === except ||
          x < min[0] - reach || x > max[0] + reach || y > max[1] + reach || z < min[2] - reach || z > max[2] + reach;
        return outside ? nearest : Math.min(nearest, field.surface(x, y, z));
      }, reach);
    }
  };
  return { ...carved, soft: { distance: latticeOf((x, y, z) => carved.distance(x, y, z), SHADE_PITCH) } };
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

/** Add every surface stream a stone material reads. */
export function dress(mesh: CreasedMesh, part: FormationPart, around: Surroundings): StoneMeshData {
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

    const bed = around.wind === undefined ? 1 : 1 + bedShade(x, y, z, around.wind) * FORMATION_CONFIG.layout.wind.shade;
    tones[vertex] = clamp01(bed * resolveCornerTone(0, ny, y, height, crease) * (1 - TONE_SHADE * closed) * streak);
    wears[vertex] = clamp01(ridge[vertex] * surface.edgeWear * (0.25 + 0.75 * worn) * (1 - closed) * (1 - (packed ? 0 : TOP_CALM) * clamp01(ny)));
    bounces[vertex] = resolveCornerBounce(y, height, ny, Math.max(crease * 0.7, closed));
    const mineral = resolveCornerMineral(x, y, z, extent);
    const tint = around.wind === undefined ? 0 : around.bedTint ?? 0;
    minerals[vertex] = tint > 0 ? clamp01(mineral + (bedMineral(x, y, z, around.wind!) - mineral) * tint) : mineral;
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

/** Mantles are soft: only folds sharper than this, as a cosine, stay hard. */
const MANTLE_SMOOTH = Math.cos((85 * Math.PI) / 180);
/** Depth inside the rock at which a mantle cannot show. */
const MANTLE_COVER = 0.015;
/** How often a layer of snow is evened out. */
const SNOW_ROUNDS = 4;

function coarsenessOf({ parts: [{ coarse = 1 }] }: TorField): number {
  return coarse;
}

interface RockBody<Part> {
  readonly field: SolidField<Part>;
  readonly around: RockDistance;
  readonly floor: number;
  readonly coarse: number;
  readonly trails?: RockWork;
}

/** A moss or snow layer over one body as a solid. */
function mantleOver<Part>(
  kind: MantleKind, { field, around, trails }: Pick<RockBody<Part>, 'field' | 'around' | 'trails'>, seed: number, controls: FormationControls
): { readonly solid: SolidField<Part>; readonly cell: number } {
  const { cushion, snowpack, snowPillow, snowSlip } = controls;
  const depth = kind === 'moss' ? cushion : snowpack;
  const settled = settleMantle(MANTLES[kind], SNOW_PILLOW, depth, kind === 'snow' ? snowPillow : 0);
  const slip = kind === 'snow' ? snowSlip : 0;
  const form = { ...settled, hold: [settled.hold[0] + slip, settled.hold[1] + slip] as const };
  const settledOn = new MantleField(field, around, form, depth, seed);
  const solid = trails?.cutLayer(settledOn) ?? settledOn;
  return { solid: kind === 'snow' ? softly(solid, SNOW_ROUNDS) : solid, cell: form.cell };
}

/** Mark where a layer of snow comes close to the rock, so that its border need not follow its triangles. */
function frayed(mesh: StoneMeshData, height: RockDistance, reach: number): StoneMeshData {
  const mosses = mesh.mosses.map((mark, vertex) => {
    const [x, y, z] = [mesh.positions[vertex * 3], mesh.positions[vertex * 3 + 1], mesh.positions[vertex * 3 + 2]];
    return mark - FRAYED * (1 - clamp01(height(x, y, z) / reach));
  });
  return { ...mesh, mosses };
}

/** The part of a moss or snow layer over one body that shows above the rock. */
function meshMantle<Part>(kind: MantleKind, body: RockBody<Part>, seed: number, controls: FormationControls): GridMesh {
  const { field, around, floor, coarse } = body;
  const { solid: mantle, cell: plain } = mantleOver(kind, body, seed, controls);
  const rock: NearbyRock = {
    distance: (x, y, z) => Math.min(field.surface(x, y, z, field.parts), around(x, y, z))
  };
  const tidy = kind === 'snow' ? controls.snowTidy : 0;
  let cell = (plain * coarse) / Math.max(MINIMUM_DETAIL, controls.detail, SNOW_TIDY.detail * tidy);
  for (;;) {
    const mesh = splitCreases(withoutScraps(withoutHidden(meshField(mantle, cell, floor), 0, rock, MANTLE_COVER), SNOW_TIDY.scrap * tidy), MANTLE_SMOOTH);
    if (mesh.positions.length / 3 <= MAXIMUM_VERTICES) {
      return { ...mesh, grid: { cell, floor } };
    }
    cell *= FORMATION_CONFIG.mesh.growOnOverflow;
  }
}

/** Give a layer of moss or snow its streams, marked so that the material knows it. */
export function dressMantle(kind: MantleKind, mesh: CreasedMesh, around: Omit<Surroundings, 'moss' | 'openGround' | 'bedding'>): StoneMeshData {
  return {
    ...dress(mesh, 'block', { ...around, moss: 0, openGround: true, bedding: FALLEN }),
    mosses: new Float32Array(mesh.positions.length / 3).fill(MANTLE_MARK[kind])
  };
}

/** Every moss and snow layer that the controls ask for. */
function layMantles<Part>(
  bodies: readonly RockBody<Part>[], drawn: readonly DrawnMesh[], around: Omit<Surroundings, 'moss' | 'openGround' | 'bedding'>, controls: FormationControls
): FormationPiece[] {
  const kinds: MantleKind[] = [
    ...(controls.cushion > 0 ? (['moss'] as const) : []),
    ...(controls.snowpack > 0 ? (['snow'] as const) : [])
  ];
  const reach = Math.min(SNOW_FRINGE.reach, controls.snowpack * SNOW_FRINGE.share);
  const height = controls.snowpack > 0 ? heightOver(drawn, reach) : undefined;
  return kinds.flatMap((kind) =>
    bodies
      .map((body, place) => ({ place, mesh: meshMantle(kind, body, around.seed + place, controls) }))
      .filter(({ mesh }) => mesh.indices.length > 0)
      .map(({ place, mesh }) => ({
        part: 'block' as const,
        place,
        grid: mesh.grid && { ...mesh.grid, mantle: kind },
        mesh: kind === 'snow' && height !== undefined ? frayed(dressMantle(kind, mesh, around), height, reach) : dressMantle(kind, mesh, around)
      }))
  );
}

/** A tor: rounded masses parted by sheet joints, with loose rock at the foot. */
function generateTor(id: FormationId, seed: number, controls: FormationControls, paths?: PathPlan): Formation {
  const layout = torLayoutOf(id);
  const plan = planTor(seed, controls, layout);
  const trails = shapeRock(plan.bodies.filter(({ loose }) => !loose).map(({ field }) => coreBody('block', field, coarsenessOf(field) > 1)), seed, controls, paths);
  const whole: NearbyRock = { distance: torDistance(plan) };
  const index = trails?.around(whole) ?? whole;
  const { cells, buried, resting } = layout;
  const { growOnOverflow } = FORMATION_CONFIG.mesh;
  const pieces = plan.bodies
    .map(({ field, loose }, body) => {
      let cell = (cells[loose ? 2 : Math.min(body, 1)] * coarsenessOf(field)) / Math.max(MINIMUM_DETAIL, controls.detail);
      for (;;) {
        const net = trails === undefined || loose
          ? meshField(trails?.cut(field) ?? field, cell, -buried)
          : withoutSplinters(meshField(trails.cut(field), cell, -buried));
        const mesh = splitCreases(withoutHidden(net, body, index, loose ? 0.02 : field.slack, resting));
        if (mesh.positions.length / 3 <= MAXIMUM_VERTICES) {
          return { part: loose ? ('rubble' as const) : ('block' as const), place: loose ? undefined : body, mesh, grid: { cell, floor: -buried } };
        }
        cell *= growOnOverflow;
      }
    })
    .filter(({ mesh }) => mesh.indices.length > 0);
  const height = Math.max(1, ...pieces.map(({ mesh }) => measureBody(mesh.positions).height));
  const dressed = [
    ...pieces.map(({ part, place, mesh, grid }) => ({
      part,
      place,
      grid,
      mesh: dress(mesh, 'block', {
        index, seed, height, moss: controls.moss, openGround: true, bedding: part === 'rubble' ? FALLEN : 0
      })
    })),
    ...layMantles(
      plan.bodies.map(({ field }, body) => ({
        field: trails?.cut(field) ?? field,
        trails,
        around: (x: number, y: number, z: number) => index.distance(x, y, z, body),
        floor: -buried,
        coarse: coarsenessOf(field)
      })),
      pieces.map(({ mesh }) => mesh),
      { index, seed, height },
      controls
    ),
    ...(trails === undefined ? [] : [
      ...trails.bankPieces({ index, seed, height, moss: controls.moss, openGround: true }, controls.detail),
      ...trails.pieces({ index, seed, height, moss: 0 }, controls.detail)
    ])
  ];
  return {
    pieces: dressed,
    stand: plan.stand,
    height,
    trails: trails?.plan,
    radius: Math.max(1, ...dressed.map(({ mesh }) => mesh.metrics.footprintRadius))
  };
}

/** Bodies of a formation as trails see them; packed columns are one. */
function trailBodies({ bodies, groups, index }: ReturnType<typeof planFormation>): TrailBody[] {
  const packed = groups.find(({ part }) => part === 'prism');
  const solid = bodies.map((body) => coreBody(body.part, new BodyField(body), body.distant ?? false));
  return packed === undefined ? solid : [...solid, coreBody('prism', packedField(packed.blocks, index), false)];
}

/** Generate every piece of a rock formation. */
export function generateFormation(
  id: FormationId,
  seed: number,
  controls: FormationControls = FORMATION_CONFIG.kinds[id].defaults,
  paths?: PathPlan
): Formation {
  if (isCaveId(id)) {
    return generateCave(seed, controls);
  }
  if (FORMATION_CONFIG.kinds[id].columnStyle === 'massive') {
    return generateTor(id, seed, controls, paths);
  }
  const plan = planFormation(id, seed, controls);
  const { bodies, stand } = plan;
  const trails = shapeRock(trailBodies(plan), seed, controls, paths);
  const groups = trails?.clear(plan.groups) ?? plan.groups;
  const index = trails?.around(plan.index) ?? plan.index;
  const wind = bodies.find(({ relief }) => relief.wind !== undefined)?.relief.wind;
  const eaten = wind === undefined ? undefined : carvedRock(bodies, plan.index);
  const around: NearbyRock = eaten === undefined ? index : trails?.around(eaten) ?? eaten;
  const shade = eaten?.soft ?? index;
  // Wind carves too deep to tell from the uncarved rock what stays hidden.
  const cover =
    wind === undefined ? bodies.reduce((most, body) => Math.max(most, new BodyField(body).slack), 0) : CARVED_COVER;
  const meshes = [
    ...bodies.map((body, at) => ({ part: body.part, place: at as number | undefined, distant: body.distant, mesh: meshBody(body, at, around, controls.detail, cover, trails) })),
    ...groups.flatMap(({ part, blocks }) => chunked(blocks).map((chunk) => ({ part, place: undefined, distant: false, mesh: meshLoose(part === 'prism' ? chunk.map((block) => blockAt(block, controls.detail)) : chunk, part === 'rubble' ? undefined : index) })))
  ].filter(({ mesh }) => mesh.indices.length > 0);
  const subject = meshes.filter(({ distant }) => !distant);
  const height = Math.max(1, ...subject.map(({ mesh }) => measureBody(mesh.positions).height));
  const mantled = layMantles(
    bodies.map((body, at) => ({
      field: trails?.cut(new BodyField(body)) ?? new BodyField(body),
      trails,
      around: (x: number, y: number, z: number) => {
        const distance = around.distance(x, y, z, at);
        return distance >= OCCLUSION_REACH ? Infinity : distance;
      },
      floor: -FORMATION_CONFIG.mesh.buriedDepth,
      coarse: 1
    })),
    meshes.map(({ mesh }) => mesh),
    { index: around, seed, height },
    controls
  );
  const pieces = [
    ...meshes.map(({ part, place, mesh }) => ({
      part,
      place,
      grid: (mesh as GridMesh).grid,
      mesh: dress(mesh, part, {
        index: shade, wind: part === 'rubble' ? undefined : wind, bedTint: controls.bedTint, seed, height, moss: controls.moss
      })
    })),
    ...mantled,
    ...(trails === undefined ? [] : [
      ...trails.bankPieces({ index: shade, wind, bedTint: controls.bedTint, seed, height, moss: controls.moss }, controls.detail),
      ...trails.pieces({ index: shade, seed, height, moss: 0 }, controls.detail)
    ])
  ];
  return {
    pieces,
    stand,
    height,
    trails: trails?.plan,
    radius: Math.max(1, ...pieces.filter((_, at) => !meshes[at]?.distant).map(({ mesh }) => mesh.metrics.footprintRadius))
  };
}

/** The solids that the pieces of a formation were meshed from. */
export interface FormationSolids {
  /** In the order of `place`; loose rock of a tor comes last, as one body. */
  readonly bodies: readonly { readonly field: SolidField<unknown>; readonly distant: boolean; readonly loose: boolean }[];
  /** A layer over one of the bodies. */
  readonly mantle: (kind: MantleKind, place: number) => SolidField<unknown>;
  readonly trails?: TrailWork;
  /** Bodies that stand on each other rather than on the ground come loose by their own rules. */
  readonly wind?: WindRelief;
}

/** Plan the solids of a formation again, without meshing them. */
export function formationSolids(id: FormationId, seed: number, controls: FormationControls, paths?: PathPlan): FormationSolids {
  if (isCaveId(id)) {
    return caveSolids(seed, controls);
  }
  if (FORMATION_CONFIG.kinds[id].columnStyle === 'massive') {
    const plan = planTor(seed, controls, torLayoutOf(id));
    const trails = shapeRock(plan.bodies.filter(({ loose }) => !loose).map(({ field }) => coreBody('block', field, coarsenessOf(field) > 1)), seed, controls, paths);
    const whole: NearbyRock = { distance: torDistance(plan) };
    const index = trails?.around(whole) ?? whole;
    const bodies = plan.bodies.map(({ field, loose }) => ({ field: (trails?.cut(field) ?? field) as SolidField<unknown>, distant: coarsenessOf(field) > 1, loose }));
    return {
      bodies,
      trails: trails?.trails,
      mantle: (kind, place) =>
        mantleOver(kind, { field: bodies[place].field, trails, around: (x, y, z) => index.distance(x, y, z, place) }, seed + place, controls).solid
    };
  }
  const plan = planFormation(id, seed, controls);
  const trails = shapeRock(trailBodies(plan), seed, controls, paths);
  const index = trails?.around(plan.index) ?? plan.index;
  const wind = plan.bodies.find(({ relief }) => relief.wind !== undefined)?.relief.wind;
  const eaten = wind === undefined ? undefined : carvedRock(plan.bodies, plan.index);
  const around: NearbyRock = eaten === undefined ? index : trails?.around(eaten) ?? eaten;
  const fields = plan.bodies.map((body) => new BodyField(body));
  const bodies = fields.map((field, at) => ({ field: (trails?.cut(field) ?? field) as SolidField<unknown>, distant: plan.bodies[at].distant ?? false, loose: false }));
  return {
    bodies,
    trails: trails?.trails,
    wind,
    mantle: (kind, place) =>
      mantleOver(kind, {
        field: bodies[place].field,
        trails,
        around: (x, y, z) => {
          const distance = around.distance(x, y, z, place);
          return distance >= OCCLUSION_REACH ? Infinity : distance;
        }
      }, seed + place, controls).solid
  };
}

/** A length of column as far as it can be told from the distance that a mesh density is meant for. */
function blockAt(block: RockBlock, detail: number): RockBlock {
  return detail >= WORN_DETAIL ? block : { ...block, bevel: 0, chips: 0, dome: 0 };
}

/** Blocks per mesh, so that indices stay within 16 bits. */
function chunked(blocks: readonly RockBlock[]): (readonly RockBlock[])[] {
  return Array.from({ length: Math.ceil(blocks.length / BLOCKS_PER_MESH) }, (_, index) =>
    blocks.slice(index * BLOCKS_PER_MESH, (index + 1) * BLOCKS_PER_MESH)
  );
}

/** Packed blocks hide each other; loose ones lie on carved ground, so all of their faces stay. */
function meshLoose(blocks: readonly RockBlock[], index: NearbyRock | undefined): CreasedMesh {
  return meshBlocks(blocks, (x, y, z) => index !== undefined && index.distance(x, y, z) < 0);
}

/** One body of a formation as a plain shape, for rock that is laid over it. */
export interface CoreBody {
  readonly part: FormationPart;
  readonly distant: boolean;
  readonly bounds: Bounds;
  readonly distance: (x: number, y: number, z: number) => number;
}

/** Where a loose rock lies: the middle of its foot, and its half width. */
export interface LooseSpot {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly size: number;
}

/** The plan of a formation without its meshes. */
export interface FormationCore {
  readonly bodies: readonly CoreBody[];
  readonly loose: readonly LooseSpot[];
  readonly stand: FormationStand;
  readonly wind?: WindRelief;
  /** Trails that the bodies are already cut by. */
  readonly trails?: RockWork;
}

function coreBody<Part>(part: FormationPart, field: SolidField<Part>, distant: boolean): CoreBody {
  return { part, distant, bounds: field.bounds, distance: (x, y, z) => field.surface(x, y, z, field.parts) };
}

/** Loose or packed blocks as spots for other rock. */
function blockSpots(blocks: readonly RockBlock[]): LooseSpot[] {
  return blocks.map(({ centre: [x, y, z], sides, halfHeight }) => ({
    x,
    y: y - halfHeight,
    z,
    size: Math.max(...sides.map(({ reach }) => reach))
  }));
}

/** Packed columns as one solid. */
function packedField(blocks: readonly RockBlock[], index: ShaftIndex): SolidField<number> {
  const spots = blockSpots(blocks);
  const reachOf = (axis: 'x' | 'z'): number => Math.max(...spots.map((spot) => Math.abs(spot[axis]) + spot.size));
  const top = Math.max(...blocks.map(({ centre, halfHeight }) => centre[1] + halfHeight));
  const [x, z] = [reachOf('x'), reachOf('z')];
  const distance = (px: number, py: number, pz: number): number => index.distance(px, py, pz);
  const bounds: Bounds = { min: [-x, 0, -z], max: [x, top, z] };
  return { parts: [0], bounds, slack: 0, boxOf: () => [bounds.min, bounds.max], shape: distance, surface: distance };
}

/** Bodies and loose rock of a formation, in the order of its places. */
export function planFormationCore(id: FormationId, seed: number, controls: FormationControls, paths?: PathPlan): FormationCore {
  const core = uncutCore(id, seed, controls);
  const trails = shapeRock(core.bodies, seed, controls, paths);
  return trails === undefined
    ? core
    : {
        ...core,
        trails,
        bodies: [
          ...core.bodies.map((body) => ({
            ...body,
            distance: (x: number, y: number, z: number) => Math.max(body.distance(x, y, z), -trails.reserved(x, y, z))
          })),
          ...(trails.bank === undefined ? [] : [coreBody('ledge', trails.bank, false)])
        ],
        loose: core.loose.filter(({ x, y, z, size }) => trails.reserved(x, y + size * 0.5, z) > size)
      };
}

function uncutCore(id: FormationId, seed: number, controls: FormationControls): FormationCore {
  if (isCaveId(id)) {
    return { bodies: caveSolids(seed, controls).bodies.map(({ field, distant }) => coreBody('block', field, distant)), loose: [], stand: { x: 0, y: 0, z: 0 } };
  }
  const { columnStyle } = FORMATION_CONFIG.kinds[id];
  if (columnStyle === 'massive') {
    const { bodies, stand } = planTor(seed, controls, torLayoutOf(id));
    return {
      bodies: bodies
        .filter(({ loose }) => !loose)
        .map(({ field }) => coreBody('block', field, coarsenessOf(field) > 1)),
      loose: bodies
        .filter(({ loose }) => loose)
        .flatMap(({ field }) => field.parts.map(({ x, y, z, radii }) => ({ x, y: Math.max(0, y - radii[1]), z, size: radii[0] }))),
      stand
    };
  }
  const { bodies, groups, index, stand } = planFormation(id, seed, controls);
  const rubble = groups.filter(({ part }) => part === 'rubble').flatMap(({ blocks }) => blockSpots(blocks));
  if (columnStyle === 'prismatic') {
    // Packed columns are too thin to clad one by one; the cluster is one body.
    const [packed, ...fallen] = groups.filter(({ part }) => part === 'prism');
    return {
      bodies: [coreBody('prism', packedField(packed.blocks, index), false)],
      loose: [...fallen.flatMap(({ blocks }) => blockSpots(blocks)), ...rubble],
      stand
    };
  }
  return {
    bodies: bodies.map((body) => coreBody(body.part, new BodyField(body), body.distant ?? false)),
    loose: rubble,
    stand,
    wind: bodies.find(({ relief }) => relief.wind !== undefined)?.relief.wind
  };
}

/** The leading piece of a formation on its own, centred on the origin. */
export function generateFormationPiece(
  id: FormationId,
  seed: number,
  controls: FormationControls = FORMATION_CONFIG.kinds[id].defaults
): StoneMeshData {
  if (isCaveId(id)) {
    return cavePiece(seed);
  }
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
