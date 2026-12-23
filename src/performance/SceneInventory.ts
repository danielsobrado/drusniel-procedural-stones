import * as THREE from 'three';

const MIPMAP_SHARE = 4 / 3;
const BYTES_PER_TEXEL = 4;
const HALF_FLOAT_TEXEL = 8;

export interface MeshEntry {
  readonly name: string;
  readonly copies: number;
  readonly vertices: number;
  readonly triangles: number;
  readonly bytes: number;
}

export interface SceneInventory {
  readonly meshes: readonly MeshEntry[];
  readonly geometryBytes: number;
  readonly textureBytes: number;
  readonly textureCount: number;
}

export function geometryBytes(geometry: THREE.BufferGeometry): number {
  const attributes = Object.values(geometry.attributes) as THREE.BufferAttribute[];
  const total = attributes.reduce((sum, { array }) => sum + array.byteLength, 0);
  return total + (geometry.getIndex()?.array.byteLength ?? 0);
}

/** Uncompressed size on the GPU, mipmaps included. */
export function textureBytes(texture: THREE.Texture): number {
  const image = texture.image as { width?: number; height?: number } | undefined;
  const texels = (image?.width ?? 0) * (image?.height ?? 0);
  const size = texture.type === THREE.HalfFloatType ? HALF_FLOAT_TEXEL : BYTES_PER_TEXEL;
  return texels * size * (texture.generateMipmaps ? MIPMAP_SHARE : 1);
}

/** Account for the visible meshes and for textures the materials cannot reveal themselves. */
export function takeInventory(
  scene: THREE.Scene,
  textures: Iterable<THREE.Texture>
): SceneInventory {
  const byGeometry = new Map<THREE.BufferGeometry, { name: string; copies: number }>();
  scene.traverseVisible((object) => {
    if (object instanceof THREE.Mesh) {
      const geometry = object.geometry as THREE.BufferGeometry;
      const entry = byGeometry.get(geometry);
      if (entry === undefined) {
        byGeometry.set(geometry, { name: object.name || 'stone', copies: 1 });
      } else {
        entry.copies += 1;
      }
    }
  });
  const meshes = [...byGeometry].map(([geometry, { name, copies }]): MeshEntry => {
    const vertices = geometry.getAttribute('position').count;
    return {
      name,
      copies,
      vertices,
      triangles: (geometry.getIndex()?.count ?? vertices) / 3,
      bytes: geometryBytes(geometry)
    };
  });
  const unique = [...new Set(textures)];
  return {
    meshes: meshes.sort((a, b) => b.triangles * b.copies - a.triangles * a.copies),
    geometryBytes: meshes.reduce((sum, { bytes }) => sum + bytes, 0),
    textureBytes: unique.reduce((sum, texture) => sum + textureBytes(texture), 0),
    textureCount: unique.length
  };
}
