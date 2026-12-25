import * as THREE from 'three';
import { ConvexGeometry } from 'three/examples/jsm/geometries/ConvexGeometry.js';
import { zipSync } from 'three/examples/jsm/libs/fflate.module.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { TrailPlan } from '../world/stones/trails/TrailPlan';
import type { LevelSpec } from '../stones/DetailLevels';
import type { StoneSurfaceTexture } from '../world/stones/StoneTextureShader';
import { writeGlb } from './exporters';
import { GROUND } from './measureGlb';
import { COLLISION, WALKABLE } from './optimiseGlb';
import { walkableSurface } from './walkableSurface';
import { lodPlugin } from './LodExtension';
import { createExportSkin, type ExportSkin, type ExportTextures } from './TexturedStoneExport';

/** The stones of a scene at one level of detail, placed in the scene's own space. */
export interface ExportLevel extends LevelSpec {
  readonly meshes: readonly THREE.Mesh[];
}

export const EXPORT_LAYOUTS = ['together', 'apart'] as const;
/** Every level in one file, or a file for each. */
export type ExportLayout = (typeof EXPORT_LAYOUTS)[number];

export const COLLISION_KINDS = ['none', 'hulls', 'mesh', 'light'] as const;
/** Convex hulls named `UCX_…`, or the coarsest mesh named `…-colonly`, which `light` marks for `optimiseGlb` to thin out. */
export type CollisionKind = (typeof COLLISION_KINDS)[number];

export interface LevelExportOptions {
  readonly name: string;
  readonly layout: ExportLayout;
  readonly collision: CollisionKind;
  /** Join the stones of a level into one mesh. */
  readonly joined: boolean;
  readonly surface?: StoneSurfaceTexture;
  /** Images of the material's own, which stand in for the scan. */
  readonly own?: ExportTextures;
  /** Trails and homes, written as empty nodes. */
  readonly places?: TrailPlan;
  /** The ground round the rocks, in its own material. */
  readonly ground?: THREE.Mesh;
  /** Steepest slope, in degrees, of a surface to walk on; absent for none. */
  readonly maxSlope?: number;
  /** Longest side of a picture. */
  readonly textureSize?: number;
}

export interface ExportFile {
  readonly name: string;
  readonly data: Uint8Array<ArrayBuffer>;
}

export function trianglesOf(meshes: readonly THREE.Mesh[]): number {
  return meshes.reduce((sum, { geometry }) => {
    const { index, attributes } = geometry as THREE.BufferGeometry;
    return sum + (index?.count ?? attributes.position.count) / 3;
  }, 0);
}

function placed(geometry: THREE.BufferGeometry, stone: THREE.Mesh): THREE.BufferGeometry {
  stone.updateMatrix();
  // Attributes may be shared with the stage, so the copy is moved.
  return geometry.clone().applyMatrix4(stone.matrix);
}

function merged(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const whole = mergeGeometries(parts);
  parts.forEach((part) => part.dispose());
  return whole;
}

function levelNode(meshes: readonly THREE.Mesh[], name: string, skin: ExportSkin, joined: boolean): THREE.Object3D {
  if (joined) {
    const node = new THREE.Mesh(merged(meshes.map((stone) => placed(skin.geometry(stone), stone))), skin.material);
    node.name = name;
    return node;
  }
  const node = new THREE.Group();
  node.name = name;
  meshes.forEach((stone, index) => {
    const part = new THREE.Mesh(skin.geometry(stone), skin.material);
    part.name = `${name}_${String(index).padStart(2, '0')}`;
    part.position.copy(stone.position);
    part.quaternion.copy(stone.quaternion);
    part.scale.copy(stone.scale);
    node.add(part);
  });
  return node;
}

function pointsOf({ geometry }: THREE.Mesh): THREE.Vector3[] {
  const position = (geometry as THREE.BufferGeometry).getAttribute('position');
  return Array.from({ length: position.count }, (_, index) => new THREE.Vector3().fromBufferAttribute(position, index));
}

/** Shapes for a physics engine, named the way importers look for them. */
function collisionNodes(
  meshes: readonly THREE.Mesh[], base: string, nearest: string, kind: CollisionKind, material: THREE.Material
): THREE.Object3D[] {
  if (kind === 'none') {
    return [];
  }
  const shapeOf = (stone: THREE.Mesh): THREE.BufferGeometry => {
    if (kind === 'hulls') {
      return placed(new ConvexGeometry(pointsOf(stone)), stone);
    }
    const source = stone.geometry as THREE.BufferGeometry;
    const bare = new THREE.BufferGeometry().setAttribute('position', source.getAttribute('position'));
    return placed(bare.setIndex(source.getIndex()), stone);
  };
  const shapes = meshes.map(shapeOf);
  const named = (geometry: THREE.BufferGeometry, name: string): THREE.Mesh => {
    const node = new THREE.Mesh(geometry, material);
    node.name = name;
    return node;
  };
  return kind === 'hulls'
    ? shapes.map((shape, index) => named(shape, `UCX_${nearest}_${String(index).padStart(2, '0')}`))
    : [named(merged(shapes), `${base}${COLLISION}`)];
}

/** Bare triangles of the rocks where they stand. */
function solidOf(meshes: readonly THREE.Mesh[]): THREE.BufferGeometry[] {
  return meshes.map((stone) => {
    const { geometry } = stone as THREE.Mesh<THREE.BufferGeometry>;
    const count = geometry.getAttribute('position').count;
    const bare = new THREE.BufferGeometry().setAttribute('position', geometry.getAttribute('position'));
    const index = geometry.getIndex()?.array ?? Array.from({ length: count }, (_, at) => at);
    return placed(bare.setIndex(new THREE.BufferAttribute(Uint32Array.from(index), 1)), stone);
  });
}

function walkableNodes(meshes: readonly THREE.Mesh[], ground: THREE.Mesh | undefined, base: string, maxSlope: number, material: THREE.Material): THREE.Object3D[] {
  const solid = merged(solidOf(ground === undefined ? meshes : [...meshes, ground]));
  const found = walkableSurface(solid, maxSlope);
  solid.dispose();
  if (found === undefined) {
    return [];
  }
  const node = new THREE.Mesh(found.geometry, material);
  node.name = `${base}${WALKABLE}`;
  node.userData = { maxSlope, area: Math.round(found.area) };
  return [node];
}

function groundNode(ground: THREE.Mesh, base: string): THREE.Mesh {
  const node = new THREE.Mesh((ground.geometry as THREE.BufferGeometry).clone(), ground.material);
  node.name = `${base}${GROUND}`;
  return node;
}

const round = (value: number): number => Math.round(value * 1000) / 1000;

/** Empty nodes for the start, rests and viewpoint of every trail and for every home, with what a game needs of them. */
function placeNodes(places: TrailPlan | undefined): THREE.Object3D[] {
  if (places === undefined) {
    return [];
  }
  const node = (name: string, [x, y, z]: readonly [number, number, number], data: object = {}, yaw = 0): THREE.Object3D => {
    const place = new THREE.Object3D();
    place.name = name;
    place.position.set(x, y, z);
    place.rotation.y = yaw;
    place.userData = { ...data };
    return place;
  };
  return [
    ...places.trails.flatMap(({ points, rests, viewpoint }, index) => {
      const [{ x, y, z }] = points;
      const line = points.map((point) => [point.x, point.y, point.z, point.half].map(round));
      return [
        node(`trail_${index}_start`, [x, y, z], { points: line }),
        ...rests.map((rest, at) => node(`trail_${index}_rest_${at}`, rest)),
        node(`trail_${index}_viewpoint`, viewpoint)
      ];
    }),
    ...places.homes.map(({ x, y, z, yaw, style, size, door, trail, point }, index) =>
      node(`home_${index}`, [x, y, z], { style, size, trail, point, door: door.map(round) }, yaw)
    )
  ];
}

function disposeNode(root: THREE.Object3D): void {
  root.traverse((node) => {
    if (node instanceof THREE.Mesh) {
      (node.geometry as THREE.BufferGeometry).dispose();
    }
  });
}

/** Write levels as binary glTF: all in one file with MSFT_lod and `_LODn` names, or a file each. */
export async function exportLevels(
  levels: readonly ExportLevel[],
  { name, layout, collision, joined, surface, own, places, ground, maxSlope, textureSize }: LevelExportOptions
): Promise<ExportFile[]> {
  if (levels.length === 0) {
    throw new Error('Choose at least one level to export.');
  }
  const skin = createExportSkin(surface, own, textureSize !== undefined);
  const ghost = new THREE.MeshStandardMaterial();
  ghost.name = 'collision';
  const single = levels.length === 1;
  const nameOf = (index: number): string => (single ? name : `${name}_LOD${index}`);
  const last = levels[levels.length - 1].meshes;
  const extras = (nearest: string): THREE.Object3D[] => [
    ...collisionNodes(last, name, nearest, collision, ghost),
    ...(maxSlope === undefined ? [] : walkableNodes(last, ground, name, maxSlope, ghost)),
    ...(ground === undefined ? [] : [groundNode(ground, name)]),
    ...placeNodes(places)
  ];
  try {
    const together = layout === 'together' || single;
    const files: ExportFile[] = [];
    // One file at a time, so that a phone holds no more than it must.
    for (const chosen of together ? [levels] : levels.map((level) => [level])) {
      const root = new THREE.Group();
      root.name = name;
      const first = levels.indexOf(chosen[0]);
      const nodes = chosen.map(({ meshes }, index) => levelNode(meshes, nameOf(first + index), skin, joined));
      root.add(...nodes, ...(first === 0 ? extras(nameOf(0)) : []));
      const plugins = nodes.length > 1 ? [lodPlugin(nodes, chosen)] : [];
      files.push({ name: `${together ? name : nameOf(first)}.glb`, data: new Uint8Array(await writeGlb([root], plugins, textureSize)) });
      disposeNode(root);
    }
    return files;
  } finally {
    skin.dispose();
    ghost.dispose();
  }
}

/** Pack files into a zip; models hardly shrink, so they are stored as they are. */
export function zipFiles(files: readonly ExportFile[]): Uint8Array<ArrayBuffer> {
  return new Uint8Array(zipSync(Object.fromEntries(files.map(({ name, data }) => [name, data])), { level: 0 }));
}
