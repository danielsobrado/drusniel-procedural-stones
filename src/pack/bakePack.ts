import * as THREE from 'three';
import { DRESSING_CONFIG } from '../config/dressingConfig';
import { PACK_CONFIG } from '../config/packConfig';
import { bakeOcclusion } from '../dressing/RockOcclusion';
import { FLOAT, packGlb, type Gltf, type GltfNode } from '../export/glb';
import { levelErrors, seenFrom, solidOf, toleranceAt } from '../export/levelError';
import { COMPRESSION, GlbWriter, lighten, loadMeshTools, QUANTISATION, reorder, simplify, type MeshNumbers, type MeshTools } from '../export/meshTools';
import { COLLISION, WALKABLE } from '../export/nodeNames';
import { walkableSurface } from '../export/walkableSurface';
import { normalizeRockRecipe } from '../library/RockRecipe';
import { generateRockLevels, type RockScene } from '../library/rockScene';
import type { CompositionOptions } from '../stones/RockComposition';
import { PACK_FORMAT, type PackInfo, type PackTint } from './packFormat';
import { rockPackKey, type PackOptions } from './packKey';
import { packMeshes, type PackMesh } from './packMeshes';

/** Geometry that a recipe names and only the host has. */
export type PackSources = Pick<CompositionOptions, 'model' | 'pieces'>;

const [SMALL, WORD, LONG, SIGNED] = [5121, 5123, 5125, 5120];
const MOST = 65535;
const UP = new THREE.Vector3(0, 1, 0);

function matrixOf({ pose }: Pick<PackMesh, 'pose'>): THREE.Matrix4 {
  const matrix = new THREE.Matrix4();
  return pose === undefined
    ? matrix
    : matrix.compose(new THREE.Vector3(...pose.position), new THREE.Quaternion().setFromAxisAngle(UP, pose.yaw), new THREE.Vector3().setScalar(pose.scale));
}

/** A mesh for the tools that measure shapes. */
function shapeOf({ numbers: { indices, attributes }, pose }: PackMesh): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.BufferGeometry()
      .setAttribute('position', new THREE.BufferAttribute(attributes.POSITION, 3))
      .setAttribute('normal', new THREE.BufferAttribute(attributes.NORMAL, 3))
      .setIndex(new THREE.BufferAttribute(indices, 1))
  );
  matrixOf({ pose }).decompose(mesh.position, mesh.quaternion, mesh.scale);
  return mesh;
}

function occlude(level: readonly PackMesh[], rays: number, radius: number): void {
  const { reach, reachLimits } = DRESSING_CONFIG.occlusion;
  const work = bakeOcclusion(
    level.map((mesh) => ({ geometry: shapeOf(mesh).geometry, matrix: matrixOf(mesh) })),
    { rays, reach: THREE.MathUtils.clamp(radius * reach, ...reachLimits), groundAt: () => 0 }
  );
  let step = work.next();
  while (!step.done) {
    step = work.next();
  }
  step.value.forEach((values, index) => values.forEach((value, vertex) => {
    level[index].numbers.attributes.COLOR_0[vertex * 4 + 3] = value;
  }));
}

/** Writes meshes and the nodes that place them. */
class PackWriter {
  public readonly json: Gltf & { extras?: unknown; asset: object; scene: number; scenes: object[]; extensionsUsed: string[]; extensionsRequired: string[] };
  private readonly writer: GlbWriter;

  public constructor({ encoder }: MeshTools, private readonly tools = { encoder }) {
    this.writer = new GlbWriter(encoder);
    this.json = {
      asset: { version: '2.0', generator: PACK_FORMAT },
      scene: 0,
      scenes: [{ nodes: [] }],
      nodes: [],
      meshes: [],
      materials: [],
      buffers: [],
      extensionsUsed: [QUANTISATION, COMPRESSION],
      extensionsRequired: [QUANTISATION, COMPRESSION]
    };
  }

  public add(name: string, { indices, count, attributes }: MeshNumbers, matrix: THREE.Matrix4, tint?: PackMesh['tint']): void {
    const { POSITION, NORMAL, COLOR_0, _GROWTH, _SURFACE, _COVER, _ICE } = attributes;
    const box = new THREE.Box3().setFromArray(POSITION);
    const span = Math.max(...box.getSize(new THREE.Vector3()).toArray(), Number.EPSILON);
    const { min } = box;
    const places = new Uint16Array(count * 4);
    POSITION.forEach((value, at) => {
      places[Math.floor(at / 3) * 4 + (at % 3)] = Math.round(((value - min.getComponent(at % 3)) / span) * MOST);
    });
    const most = box.max.clone().sub(min).divideScalar(span).toArray().map((value) => Math.round(value * MOST));
    const words = (values: Float32Array): Uint16Array => Uint16Array.from(values, (value) => Math.round(value * MOST));
    const bytes = (values: Float32Array): Uint8Array => Uint8Array.from(values, (value) => Math.round(Math.min(1, Math.max(0, value)) * 255));
    const written: Record<string, number> = {
      POSITION: this.writer.add(places, count, 8, { componentType: WORD, normalized: true, type: 'VEC3', min: [0, 0, 0], max: most })
    };
    if (NORMAL !== undefined) {
      const wide = new Float32Array(count * 4);
      NORMAL.forEach((value, at) => {
        wide[Math.floor(at / 3) * 4 + (at % 3)] = value;
      });
      written.NORMAL = this.writer.add(this.tools.encoder.encodeFilterOct(wide, count, 4, 8), count, 4, { componentType: SIGNED, normalized: true, type: 'VEC3' }, 'OCTAHEDRAL');
    }
    if (tint !== undefined) {
      written.COLOR_0 = this.writer.add(bytes(COLOR_0), count, 4, { componentType: SMALL, normalized: true, type: 'VEC4' });
      written._GROWTH = this.writer.add(words(_GROWTH), count, 8, { componentType: WORD, normalized: true, type: 'VEC4' });
      written._SURFACE = this.writer.add(bytes(_SURFACE), count, 4, { componentType: SMALL, normalized: true, type: 'VEC4' });
      written._COVER = this.writer.add(words(_COVER), count, 4, { componentType: WORD, normalized: true, type: 'VEC2' });
    }
    if (_ICE !== undefined) {
      written._ICE = this.writer.add(_ICE, count, 8, { componentType: FLOAT, type: 'VEC2' });
    }
    const triangles = count > MOST ? indices : Uint16Array.from(indices);
    const primitive = {
      attributes: written,
      indices: this.writer.add(triangles, triangles.length, triangles.BYTES_PER_ELEMENT, { componentType: count > MOST ? LONG : WORD, type: 'SCALAR' }),
      ...(tint && { material: 0 })
    };
    const mesh = this.json.meshes!.push({ name, primitives: [primitive] }) - 1;
    const grid = new THREE.Matrix4().makeScale(span, span, span).setPosition(min);
    const node: GltfNode & { extras?: PackTint } = { name, mesh, matrix: matrix.clone().multiply(grid).toArray(), ...(tint && { extras: { ...tint, origin: [min.x / span, min.y / span, min.z / span] } }) };
    this.json.nodes!.push(node);
  }

  /** The file. Only the nearest level is in its scene, so any viewer shows the rock once. */
  public finish(name: string, info: PackInfo, near: number): Uint8Array<ArrayBuffer> {
    const { json } = this;
    json.scenes = [{ name, nodes: Array.from({ length: near }, (_, at) => at) }];
    json.materials = [{ name: 'rock', pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: PACK_CONFIG.nodes.roughness } } as object];
    json.bufferViews = this.writer.views;
    json.accessors = this.writer.accessors;
    json.buffers = this.writer.buffers();
    json.extras = info;
    return packGlb({ json, bin: this.writer.bin() });
  }
}

/** Pack scenes that are built already, nearest first. */
export async function packRockScenes(scenes: readonly RockScene[], options: PackOptions = {}): Promise<Uint8Array<ArrayBuffer>> {
  const [near] = scenes;
  if (near.recipe.mined !== null || near.cave !== undefined) {
    throw new Error('Mined rocks and caves cannot be packed.');
  }
  const { simplify: change, rays, walkable, maxSlope } = { ...PACK_CONFIG.defaults, ...options };
  const tools = await loadMeshTools();
  const levels = scenes.map((scene) => packMeshes(scene.massif === undefined ? scene : { ...scene, parts: [...scene.parts, scene.massif] }));
  const built = levels.map((meshes) => ({ meshes: meshes.map(shapeOf) }));
  const errors = levelErrors(built);
  const tolerances = errors.map((error) => toleranceAt(change, error));
  const solid = solidOf(built[built.length - 1].meshes);

  const writer = new PackWriter(tools);
  levels.forEach((level, index) => {
    for (const { numbers, pose } of change > 0 ? level : []) {
      simplify(numbers, tolerances[index] / (pose?.scale ?? 1), tools, index > 0);
    }
    // What was dropped needs no light.
    level.forEach(({ numbers }) => reorder(numbers, tools));
    occlude(level, rays, near.radius);
    level.forEach((mesh, part) => writer.add(`rock_LOD${index}_${part}`, mesh.numbers, matrixOf(mesh), mesh.tint));
  });

  const place = new THREE.Matrix4();
  const bare = (geometry: THREE.BufferGeometry): MeshNumbers => ({
    count: geometry.getAttribute('position').count,
    indices: Uint32Array.from(geometry.getIndex()!.array),
    attributes: { POSITION: geometry.getAttribute('position').array as Float32Array }
  });
  const surface = walkable ? walkableSurface(solid, maxSlope) : undefined;
  if (surface !== undefined) {
    const numbers = bare(surface.geometry);
    reorder(numbers, tools);
    writer.add(`rock${WALKABLE}`, numbers, place);
  }
  const collision = bare(solid);
  lighten(collision, tools);
  reorder(collision, tools);
  writer.add(`rock${COLLISION}`, collision, place);

  const { recipe, radius, height, stand, trails } = near;
  const info: PackInfo = {
    format: PACK_FORMAT,
    version: PACK_CONFIG.version,
    key: await rockPackKey(recipe, options),
    recipe,
    radius,
    height,
    stand,
    trails,
    levels: levels.map((level, index) => ({
      triangles: level.reduce((sum, { numbers }) => sum + numbers.indices.length / 3, 0),
      vertices: level.reduce((sum, { numbers }) => sum + numbers.count, 0),
      error: index === 0 ? 0 : errors[index] + tolerances[index],
      distance: index === 0 ? 0 : seenFrom(errors[index] + tolerances[index])
    }))
  };
  return writer.finish(recipe.archetype, info, levels[0].length);
}

/** Build a recipe at all its levels and pack the result into a binary glTF file. */
export async function bakeRockPack(recipe: unknown, options: PackOptions = {}, sources: PackSources = {}): Promise<Uint8Array<ArrayBuffer>> {
  return packRockScenes(generateRockLevels(normalizeRockRecipe(recipe), undefined, sources), options);
}
