import * as THREE from 'three';
import type { StoneSurfaceTexture } from '../world/stones/StoneTextureShader';

const LUMA = [0.2126, 0.7152, 0.0722] as const;
const DETAIL_RANGE = [0.3, 2.2] as const;
const ROUGHNESS = 0.92;
/** Headroom kept in the 8-bit map for detail brighter than the palette colour. */
const DETAIL_HEADROOM = DETAIL_RANGE[1];

type UvProjection = (x: number, y: number, z: number) => readonly [number, number];

function dominantProjection(normal: THREE.Vector3): UvProjection {
  const x = Math.abs(normal.x);
  const y = Math.abs(normal.y);
  const z = Math.abs(normal.z);
  if (x >= y && x >= z) {
    const side = normal.x >= 0 ? 1 : -1;
    return (_, py, pz) => [-side * pz, py];
  }
  if (y >= z) {
    const side = normal.y >= 0 ? 1 : -1;
    return (px, _, pz) => [px, -side * pz];
  }
  const side = normal.z >= 0 ? 1 : -1;
  return (px, py) => [side * px, py];
}

/** Split triangles and give each one box-projected UVs in metres. */
function projectGeometry(source: THREE.BufferGeometry, scale: number, size: number): THREE.BufferGeometry {
  const split = source.toNonIndexed();
  const position = split.getAttribute('position');
  const uvs = new Float32Array(position.count * 2);
  const corners = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const triangle = new THREE.Triangle();
  const normal = new THREE.Vector3();
  for (let start = 0; start < position.count; start += 3) {
    corners.forEach((corner, index) => corner.fromBufferAttribute(position, start + index));
    triangle.set(corners[0], corners[1], corners[2]).getNormal(normal);
    const project = dominantProjection(normal);
    corners.forEach((corner, index) => {
      const uv = project(corner.x, corner.y, corner.z);
      uvs[(start + index) * 2] = (uv[0] * scale) / size;
      uvs[(start + index) * 2 + 1] = (uv[1] * scale) / size;
    });
  }

  const colors = split.getAttribute('color').clone();
  for (let index = 0; index < colors.array.length; index += 1) {
    colors.array[index] = Math.min(1, colors.array[index] * DETAIL_HEADROOM);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', position);
  geometry.setAttribute('normal', split.getAttribute('normal'));
  geometry.setAttribute('color', colors);
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return geometry;
}

/** Bake the scan as a multiplier around the palette colour, matching the Lab shader. */
function bakeDetailMap(surface: StoneSurfaceTexture): THREE.CanvasTexture {
  const image = surface.color.image as HTMLImageElement | undefined;
  if (image === undefined || image.width === 0) {
    throw new Error('The rock texture is still loading. Try the export again in a moment.');
  }
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext('2d');
  if (context === null) {
    throw new Error('Could not create a canvas for the texture export.');
  }
  context.drawImage(image, 0, 0);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  const mean = surface.meanLinear;
  const meanLuma = LUMA[0] * mean[0] + LUMA[1] * mean[1] + LUMA[2] * mean[2];
  const color = new THREE.Color();
  for (let offset = 0; offset < pixels.data.length; offset += 4) {
    color.setRGB(
      pixels.data[offset] / 255,
      pixels.data[offset + 1] / 255,
      pixels.data[offset + 2] / 255,
      THREE.SRGBColorSpace
    );
    const luma = (LUMA[0] * color.r + LUMA[1] * color.g + LUMA[2] * color.b) / meanLuma;
    const channel = (value: number, average: number): number => {
      const ratio = luma + (value / average - luma) * surface.tint;
      const detail = THREE.MathUtils.clamp(
        Math.max(ratio, 1e-4) ** surface.contrast,
        ...DETAIL_RANGE
      );
      return (1 + (detail - 1) * surface.strength) / DETAIL_HEADROOM;
    };
    color.setRGB(
      channel(color.r, mean[0]),
      channel(color.g, mean[1]),
      channel(color.b, mean[2])
    );
    color.convertLinearToSRGB();
    pixels.data[offset] = Math.round(THREE.MathUtils.clamp(color.r, 0, 1) * 255);
    pixels.data[offset + 1] = Math.round(THREE.MathUtils.clamp(color.g, 0, 1) * 255);
    pixels.data[offset + 2] = Math.round(THREE.MathUtils.clamp(color.b, 0, 1) * 255);
  }
  context.putImageData(pixels, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

export interface TexturedExport {
  readonly meshes: readonly THREE.Mesh[];
  dispose(): void;
}

/** Copy stones into meshes any glTF viewer can texture without the Lab shader. */
export function createTexturedExport(
  sources: readonly THREE.Mesh[],
  surface: StoneSurfaceTexture
): TexturedExport {
  const map = bakeDetailMap(surface);
  const material = new THREE.MeshStandardMaterial({
    map,
    normalMap: surface.normal,
    normalScale: new THREE.Vector2(surface.normalStrength, surface.normalStrength),
    vertexColors: true,
    roughness: ROUGHNESS,
    metalness: 0
  });
  const meshes = sources.map((source) => {
    const mesh = new THREE.Mesh(
      projectGeometry(source.geometry, source.scale.x, surface.size),
      material
    );
    mesh.name = source.name;
    source.updateWorldMatrix(true, false);
    source.matrixWorld.decompose(mesh.position, mesh.quaternion, mesh.scale);
    return mesh;
  });
  return {
    meshes,
    dispose: () => {
      for (const mesh of meshes) {
        mesh.geometry.dispose();
      }
      material.dispose();
      map.dispose();
    }
  };
}
