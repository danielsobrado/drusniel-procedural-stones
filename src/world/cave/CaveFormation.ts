import type { FormationControls } from '../../config/formationConfig';
import { measureBody } from '../stones/MeshSignals';
import { fingerprintMesh, type StoneMeshData } from '../stones/StoneGeometry';
import { withoutSplinters } from '../stones/formation/NetParts';
import { splitCreases } from '../stones/formation/CreaseNormals';
import { facingsOf, meshField, type SolidField } from '../stones/formation/DualContour';
import type { Bounds } from '../stones/formation/FormationField';
import type { Formation, FormationSolids } from '../stones/formation/FormationMesh';
import { hangDrips, hangIcicles, join, raiseSpires, stoneBody, type PlainMesh } from './CaveBodies';
import { bakeCrystalLight, crustOn, crystalLamps, growCrystals, socketStones, type Crystal, type CrystalLamp, type CrystalLight } from './CaveCrystals';
import { CaveField } from './CaveField';
import { CaveFloor, type CaveStone } from './CaveFloor';
import { bakeCaveLight, type CaveLight } from './CaveLight';
import { CaveShape, type CaveControls } from './CaveShape';

/** What a host needs beside the meshes to light and furnish a cave. */
export interface CaveScene {
  readonly controls: CaveControls;
  readonly seed: number;
  readonly light: CaveLight;
  /** Absent in a cave without crystals. */
  readonly crystals?: { readonly all: readonly Crystal[]; readonly light: CrystalLight };
  /** The brightest spots, for hosts that light with lamps of their own. */
  readonly lamps: readonly CrystalLamp[];
  /** Where the way begins, where there is one. */
  readonly start?: readonly [number, number, number];
}

const CELL = 0.13;
const OUTSIDE_CELL = 0.5;
const FLOOR = -0.7;
const LEAST_DETAIL = 0.2;
const LIGHT_PITCH = 0.42;
const SMOOTH = Math.cos((58 * Math.PI) / 180);
/** Marks for the second number of `ice`: skin, snowy outside, and flowstone at its strongest. */
const SNOWY = -1;
const FLOW = 0.45;
/** Divisions of the rock round a root. */
const SOCKET_PARTS = 5;
/** Sides of a chip meet in edges sharper than this, as a cosine. */
const CHIP_EDGE = Math.cos((20 * Math.PI) / 180);

export function caveControls(controls: FormationControls): CaveControls {
  return {
    length: controls.caveLength,
    width: controls.caveWidth,
    height: controls.height,
    bend: controls.caveBend,
    chambers: controls.caveChambers,
    mouth: controls.caveMouth,
    skylight: controls.caveSkylight,
    scallopSize: Math.max(0.3, controls.caveScallops),
    scallopDepth: controls.caveScallopDepth,
    ribs: controls.caveRibs,
    layers: controls.caveLayers,
    icicles: controls.caveIcicles,
    pillars: controls.cavePillars,
    bulges: controls.caveBulges,
    blocks: controls.caveBlocks,
    roof: controls.caveRoof,
    stream: controls.caveStream,
    stones: controls.caveStones,
    spires: controls.caveSpires,
    teeth: controls.caveTeeth,
    steps: controls.caveSteps,
    snow: controls.caveSnow,
    frozen: controls.caveFrozen,
    sculpt: controls.caveSculpt,
    shelf: controls.caveShelf,
    rock: controls.caveRock,
    crystals: controls.caveCrystals,
    crystalSize: Math.max(0.3, controls.caveCrystalSize),
    crystalRoof: controls.caveCrystalRoof,
    crystalMix: controls.caveCrystalMix,
    coat: controls.caveCoat,
    beams: controls.caveBeams,
    pillarRibs: controls.cavePillarRibs,
    sockets: controls.caveSockets,
    folds: controls.caveFolds,
    drips: controls.caveDrips,
    arches: controls.caveArches,
    crystalGirth: controls.caveCrystalGirth,
    route: controls.caveRoute,
    lamps: controls.caveLamps,
    lampMix: controls.caveLampMix
  };
}

/** The mass of the glacier round the lining, as seen from outside. */
class GlacierField implements SolidField<number> {
  public readonly parts = [0] as const;
  public readonly slack = 0;
  public readonly bounds: Bounds;

  public constructor(private readonly cave: CaveShape) {
    const { width, height, roof, bend } = cave.controls;
    const across = width / 2 + roof * 1.3 + bend * 1.4 + 0.5;
    this.bounds = { min: [-across, 0, -cave.half - 1], max: [across, height + roof * 2.2, cave.half + roof] };
  }

  public boxOf(): readonly [readonly [number, number, number], readonly [number, number, number]] {
    return [[-1e3, -1e3, -1e3], [1e3, 1e3, 1e3]];
  }

  public surface(x: number, y: number, z: number): number {
    return Math.max(this.cave.outer(x, y, z) + 0.12, 0.7 - this.cave.hollow(x, y, z));
  }

  public shape(x: number, y: number, z: number): number {
    return this.surface(x, y, z);
  }
}

/** Fill in the streams of a stone mesh; ice reads only its own. */
function dressIce({ positions, normals, indices }: Pick<StoneMeshData, 'positions' | 'normals'> & { readonly indices: ArrayLike<number> }, ice: Float32Array): StoneMeshData {
  const count = positions.length / 3;
  const filled = (value: number): Float32Array => new Float32Array(count).fill(value);
  const { height, footprintRadius } = measureBody(positions);
  const tones = filled(0.8);
  return {
    positions, normals, tones, ice,
    wears: filled(0), bounces: filled(0), mosses: filled(-1), minerals: filled(0.5), weatherings: filled(0.5), cavities: filled(0),
    indices: (count > 65535 ? Uint32Array.from(indices) : Uint16Array.from(indices)) as Uint16Array,
    metrics: {
      vertexCount: count, triangleCount: indices.length / 3, height, contactRadius: footprintRadius, footprintRadius,
      materialHeight: height, materialFootprintRadius: footprintRadius, embed: 0, bedding: 0, silhouetteVariant: 'weathered',
      fractureAzimuth: 0, contactOffsetX: 0, contactOffsetZ: 0, fingerprint: fingerprintMesh(positions, tones)
    }
  };
}

/** Let snow lie against the foot of a body. */
function drifted(mesh: StoneMeshData, above: (x: number, y: number, z: number) => number, snow: number): StoneMeshData {
  const { positions, ice } = mesh;
  for (let vertex = 0; snow > 0 && vertex < positions.length / 3; vertex += 1) {
    const height = above(positions[vertex * 3], positions[vertex * 3 + 1], positions[vertex * 3 + 2]);
    const lies = Math.min(0.98, Math.max(0, 1 - height / (0.3 * snow)));
    ice![vertex * 2 + 1] = lies > 0.02 ? -lies : 0;
  }
  return mesh;
}

function plain({ positions, normals, indices }: PlainMesh, proud: number, flow = 0): StoneMeshData {
  const ice = Float32Array.from({ length: (positions.length / 3) * 2 }, (_, at) => (at % 2 === 0 ? proud : flow));
  return dressIce({ positions: Float32Array.from(positions), normals: Float32Array.from(normals), indices }, ice);
}

/** How far a point of the wall stands out between the hollows beside it, -1 to 1. */
function proudness(cave: CaveShape, x: number, y: number, z: number): number {
  const { scallopDepth } = cave.controls;
  return Math.max(-1, Math.min(1, -cave.relief(x, y, z) / (scallopDepth * 1.6 + 0.05)));
}

function meshLining(cave: CaveShape, detail: number): { readonly mesh: StoneMeshData; readonly cell: number } {
  const field = new CaveField(cave);
  const cell = CELL / Math.max(LEAST_DETAIL, detail);
  const { positions, indices, facings } = meshField(field, cell, FLOOR);
  const kept: { indices: number[]; facings: number[] } = { indices: [], facings: [] };
  for (let face = 0; face < indices.length; face += 3) {
    const at = indices[face] * 3;
    if (field.shows(positions[at], positions[at + 1], positions[at + 2])) {
      kept.indices.push(indices[face], indices[face + 1], indices[face + 2]);
      kept.facings.push(facings[face], facings[face + 1], facings[face + 2]);
    }
  }
  // Rough rock leaves chips hanging in the air.
  const mesh = splitCreases(cave.controls.arches > 0 ? withoutSplinters({ positions, ...kept }) : { positions, ...kept }, SMOOTH);
  const ice = new Float32Array((mesh.positions.length / 3) * 2);
  const flowing = cave.controls.pillarRibs > 0 || cave.controls.folds > 0;
  for (let vertex = 0; vertex < ice.length / 2; vertex += 1) {
    const [x, y, z] = [mesh.positions[vertex * 3], mesh.positions[vertex * 3 + 1], mesh.positions[vertex * 3 + 2]];
    ice[vertex * 2] = proudness(cave, x, y, z);
    ice[vertex * 2 + 1] = flowing ? FLOW * Math.max(cave.controls.pillarRibs * cave.onPillar(x, y, z), 0.75 * cave.folded(x, y, z)) : -cave.snowOnSteps(x, y, z);
  }
  return { mesh: dressIce(mesh, ice), cell };
}

function meshGlacier(cave: CaveShape, detail: number): { readonly mesh: StoneMeshData; readonly cell: number } {
  const cell = OUTSIDE_CELL / Math.max(LEAST_DETAIL, Math.min(1, detail));
  const { positions, indices, facings } = meshField(new GlacierField(cave), cell, -cell);
  const kept: { indices: number[]; facings: number[] } = { indices: [], facings: [] };
  for (let face = 0; face < indices.length; face += 3) {
    const at = indices[face] * 3;
    // Only the outside shows; the lining hides the rest.
    if (cave.outer(positions[at], positions[at + 1], positions[at + 2]) > -0.6 - cell * 0.5 && cave.hollow(positions[at], positions[at + 1], positions[at + 2]) > 0.8) {
      kept.indices.push(indices[face], indices[face + 1], indices[face + 2]);
      kept.facings.push(facings[face], facings[face + 1], facings[face + 2]);
    }
  }
  const mesh = splitCreases({ positions, ...kept }, 0);
  const ice = Float32Array.from({ length: (mesh.positions.length / 3) * 2 }, (_, at) => (at % 2 === 0 ? 0 : SNOWY));
  return { mesh: dressIce(mesh, ice), cell };
}

/** A body of radius 1 at the place, size and turn of a stone. */
function settled({ positions, normals, indices }: PlainMesh, { x, y, z, radius, yaw, tilt }: CaveStone): PlainMesh {
  const [cy, sy, ct, st] = [Math.cos(yaw), Math.sin(yaw), Math.cos(tilt), Math.sin(tilt)];
  const turn = (list: number[], size: number, move: readonly number[]): number[] => {
    const out: number[] = [];
    for (let at = 0; at < list.length; at += 3) {
      const [px, py, pz] = [list[at], list[at + 1] * ct - list[at + 2] * st, list[at + 1] * st + list[at + 2] * ct];
      out.push((px * cy + pz * sy) * size + move[0], py * size + move[1], (pz * cy - px * sy) * size + move[2]);
    }
    return out;
  };
  return { positions: turn(positions, radius, [x, y, z]), normals: turn(normals, 1, [0, 0, 0]), indices };
}

/** A body with hard edges. */
function chipped({ positions, indices }: PlainMesh): PlainMesh {
  const { positions: placed, normals, indices: corners } = splitCreases({ positions, indices, facings: facingsOf(positions, indices) }, CHIP_EDGE);
  return { positions: [...placed], normals: [...normals], indices: Array.from(corners) };
}

function fallenBlocks(cave: CaveShape): PlainMesh[] {
  const rugged = cave.controls.sculpt > 0;
  return new CaveFloor(cave).stones().filter(({ ice }) => ice > 0)
    .map((stone) => settled(stoneBody(stone.form, true, stone.ice === 2 ? 14 : rugged ? 10 : 7, stone.ice === 2, rugged), stone));
}

/** Let small crystals crust the rock under them. */
function crusted(mesh: StoneMeshData, crystals: readonly Crystal[]): StoneMeshData {
  crustOn(mesh.positions, crystals).forEach((crust, vertex) => { mesh.ice![vertex * 2] = crust; });
  return mesh;
}

/** A tunnel in a glacier: its icy lining, the mass around it, icicles and fallen blocks. */
export function generateCave(seed: number, controls: FormationControls): Formation {
  const own = caveControls(controls);
  const cave = new CaveShape(own, seed);
  const lining = meshLining(cave, controls.detail);
  const glacier = meshGlacier(cave, controls.detail);
  const icicles = hangIcicles(cave);
  const ground = new CaveFloor(cave);
  const spires = raiseSpires(cave, (x, z) => ground.height(x, z));
  const blocks = fallenBlocks(cave);
  const light = bakeCaveLight(cave, LIGHT_PITCH);
  const { all, feet, stones, view } = growCrystals(cave, (x, z) => ground.height(x, z));
  const drips = hangDrips(cave, (x, z) => ground.height(x, z), all);
  const sockets = [...socketStones(cave, (x, z) => ground.height(x, z), feet), ...stones].map((stone) => settled(chipped(stoneBody(stone.form, true, SOCKET_PARTS)), stone));
  const ribbed = FLOW * own.pillarRibs;
  if (own.rock > 0) {
    // Walls of rock carry their crust where those of ice tell how far they stand out.
    crusted(lining.mesh, all);
  }
  const standZ = -cave.half * 0.25;
  const [streamAt, wide] = new CaveFloor(cave).stream(standZ);
  const standX = streamAt - wide - 0.9;
  return {
    pieces: [
      { part: 'block', place: 0, grid: { cell: lining.cell, floor: FLOOR }, mesh: lining.mesh },
      { part: 'block', place: 1, grid: { cell: glacier.cell, floor: -glacier.cell }, mesh: glacier.mesh },
      ...(icicles.length > 0 ? [{ part: 'rubble' as const, mesh: plain(join(icicles), own.rock > 0 ? 0 : 0.75, ribbed) }] : []),
      ...(spires.length > 0 ? [{ part: 'rubble' as const, mesh: drifted(plain(join(spires), own.rock > 0 ? 0 : 0.15, ribbed), (x, y, z) => y - ground.height(x, z), own.snow) }] : []),
      ...(drips.length > 0 ? [{ part: 'rubble' as const, mesh: plain(join(drips), 0, FLOW * 0.6) }] : []),
      ...(sockets.length > 0 ? [{ part: 'rubble' as const, mesh: crusted(plain(join(sockets), 0), all) }] : []),
      ...(blocks.length > 0 ? [{ part: 'rubble' as const, mesh: plain(join(blocks), 0.35) }] : [])
    ],
    stand: { x: standX, y: new CaveFloor(cave).height(standX, standZ), z: standZ },
    radius: cave.half,
    height: own.height,
    view,
    cave: { controls: own, seed, light, lamps: crystalLamps(all), start: startOf(cave, ground), ...(all.length > 0 && { crystals: { all, light: bakeCrystalLight(all, light) } }) }
  };
}

/** The near end of the way, on the ground. */
function startOf({ plan }: CaveShape, ground: CaveFloor): readonly [number, number, number] | undefined {
  if (plan === undefined) {
    return undefined;
  }
  const z = plan.to - 1;
  const x = plan.way(z);
  return [x, ground.height(x, z), z];
}

/** The solids behind the first two pieces of a cave. */
export function caveSolids(seed: number, controls: FormationControls): FormationSolids {
  const cave = new CaveShape(caveControls(controls), seed);
  const field = new CaveField(cave);
  return {
    bodies: [
      { field: field as SolidField<unknown>, distant: false, loose: false },
      { field: new GlacierField(cave) as SolidField<unknown>, distant: true, loose: false }
    ],
    mantle: () => field as SolidField<unknown>
  };
}


/** A block of glacier ice on its own. */
export function cavePiece(seed: number): StoneMeshData {
  const { positions, normals, indices } = stoneBody(seed % 6, true, 10);
  // It has settled on a flat foot.
  const foot = -0.3;
  return plain({ positions: positions.map((value, at) => (at % 3 === 1 ? Math.max(value, foot) - foot : value)), normals, indices }, 0.35);
}
