import * as THREE from 'three';
import type { GroundField } from '../floor/GroundField';
import type { PreviewBounds, SculptTarget, StonePreviewResult } from '../stones/StonePreview';
import type { MeshGrid } from '../world/stones/formation/FormationMesh';
import type { CaveScene } from '../world/cave/CaveFormation';
import type { TrailPlan } from '../world/stones/trails/TrailPlan';
import type { WalkabilityReport } from '../walk/Walkability';
import type { PlacedPlatform } from '../walk/WalkCourse';

type VertexArray = Float32Array | Uint16Array | Uint32Array;

/** A geometry as plain arrays, which can cross between threads. */
export interface PackedGeometry {
  readonly attributes: Readonly<Record<string, { readonly array: VertexArray; readonly size: number }>>;
  readonly index: VertexArray | null;
}

export interface PackedMesh {
  /** Index of the rock in its scene. */
  readonly place?: number;
  /** Index of the home the mesh is. */
  readonly home?: number;
  /** Trodden ground of a trail. */
  readonly worn?: boolean;
  /** Lattice of a formation's body. */
  readonly grid?: MeshGrid;
  readonly geometry: PackedGeometry;
  readonly position: readonly number[];
  readonly quaternion: readonly number[];
  readonly scale: readonly number[];
}

/** Everything needed to put a previewed scene on stage, without three.js objects. */
export interface PreviewPacket {
  readonly meshes: readonly PackedMesh[];
  readonly bounds: PreviewBounds;
  /** Coarse, with a finer build to follow. */
  readonly draft: boolean;
  readonly ground: GroundField;
  /** Mountainside behind the stage. */
  readonly massif?: PackedGeometry;
  readonly stand?: StonePreviewResult['stand'];
  readonly view?: StonePreviewResult['view'];
  /** Whether rules found that view for this very scene. */
  readonly composed?: boolean;
  /** Trails of a formation and places for homes. */
  readonly trails?: TrailPlan;
  /** Light and furniture of a cave. */
  readonly cave?: CaveScene;
  readonly sculpt?: Omit<SculptTarget, 'mesh'>;
  /** Only for a single stone. */
  readonly walkability?: WalkabilityReport;
}

/** A scene at every level of detail, nearest first. */
export interface LevelsPacket {
  readonly levels: readonly (readonly PackedMesh[])[];
  readonly bounds: PreviewBounds;
}

export interface CoursePacket {
  readonly platforms: readonly { readonly platform: PlacedPlatform; readonly geometry: PackedGeometry }[];
  readonly ground: GroundField;
  readonly collision: PackedGeometry;
  readonly spawn: readonly [number, number, number];
}

export function packGeometry(geometry: THREE.BufferGeometry): PackedGeometry {
  return {
    attributes: Object.fromEntries(
      Object.entries(geometry.attributes).map(([name, attribute]) => [
        name,
        { array: attribute.array as VertexArray, size: attribute.itemSize }
      ])
    ),
    index: (geometry.getIndex()?.array as VertexArray | undefined) ?? null
  };
}

export function unpackGeometry({ attributes, index }: PackedGeometry): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  for (const [name, { array, size }] of Object.entries(attributes)) {
    geometry.setAttribute(name, new THREE.BufferAttribute(array, size));
  }
  geometry.setIndex(index === null ? null : new THREE.BufferAttribute(index, 1));
  return geometry;
}

export function packMesh({ geometry, position, quaternion, scale, userData }: THREE.Mesh): PackedMesh {
  return {
    place: userData.place as number | undefined,
    home: userData.home as number | undefined,
    worn: userData.worn as boolean | undefined,
    grid: userData.grid as MeshGrid | undefined,
    geometry: packGeometry(geometry),
    position: position.toArray(),
    quaternion: quaternion.toArray(),
    scale: scale.toArray()
  };
}

export function unpackMesh(packed: PackedMesh, material: THREE.Material): THREE.Mesh {
  const mesh = new THREE.Mesh(unpackGeometry(packed.geometry), material);
  mesh.userData.place = packed.place;
  mesh.userData.home = packed.home;
  mesh.userData.worn = packed.worn;
  mesh.userData.grid = packed.grid;
  mesh.position.fromArray(packed.position);
  mesh.quaternion.fromArray(packed.quaternion);
  mesh.scale.fromArray(packed.scale);
  return mesh;
}
