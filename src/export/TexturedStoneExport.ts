import * as THREE from 'three';
import type { PartTextures, TextureMap } from '../config/materialConfig';
import type { StoneSurfaceTexture } from '../world/stones/StoneTextureShader';

const LUMA = [0.2126, 0.7152, 0.0722] as const;
const DETAIL_RANGE = [0.3, 2.2] as const;
const ROUGHNESS = 0.92;
/** Headroom kept in the 8-bit map for detail brighter than the palette colour. */
const DETAIL_HEADROOM = DETAIL_RANGE[1];

/** Side of a box whose face a triangle looks out of most: two per axis. */
function dominantSide({ x, y, z }: THREE.Vector3): number {
  const [across, up, along] = [Math.abs(x), Math.abs(y), Math.abs(z)];
  if (across >= up && across >= along) {
    return x >= 0 ? 0 : 1;
  }
  if (up >= along) {
    return y >= 0 ? 2 : 3;
  }
  return z >= 0 ? 4 : 5;
}

const SIDES = 6;

function projected(side: number, { x, y, z }: THREE.Vector3): readonly [number, number] {
  const sign = side % 2 === 0 ? 1 : -1;
  return [
    [-sign * z, y],
    [x, -sign * z],
    [sign * x, y]
  ][side >> 1] as [number, number];
}

/**
 * Copy a stone with box-projected UVs in metres. Corners are parted only where
 * neighbouring triangles take their texture from different sides.
 */
function projectGeometry(source: THREE.BufferGeometry, scale: number, size: number): THREE.BufferGeometry {
  const position = source.getAttribute('position');
  const index = source.getIndex();
  const corners = index?.count ?? position.count;
  const vertexAt = (corner: number): number => index?.getX(corner) ?? corner;
  const places = new Int32Array(position.count * SIDES).fill(-1);
  const indices = new Uint32Array(corners);
  const origins: number[] = [];
  const uvs: number[] = [];
  const points = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const triangle = new THREE.Triangle();
  const normal = new THREE.Vector3();
  for (let start = 0; start < corners; start += 3) {
    points.forEach((point, corner) => point.fromBufferAttribute(position, vertexAt(start + corner)));
    const side = dominantSide(triangle.set(points[0], points[1], points[2]).getNormal(normal));
    points.forEach((point, corner) => {
      const vertex = vertexAt(start + corner);
      const place = vertex * SIDES + side;
      if (places[place] < 0) {
        places[place] = origins.length;
        origins.push(vertex);
        const [u, v] = projected(side, point);
        uvs.push((u * scale) / size, (v * scale) / size);
      }
      indices[start + corner] = places[place];
    });
  }
  const picked = (name: string, change: (value: number) => number = (value) => value): THREE.BufferAttribute => {
    const attribute = source.getAttribute(name);
    const values = new Float32Array(origins.length * 3);
    origins.forEach((vertex, target) => {
      for (let axis = 0; axis < 3; axis += 1) {
        values[target * 3 + axis] = change(attribute.getComponent(vertex, axis));
      }
    });
    return new THREE.BufferAttribute(values, 3);
  };

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', picked('position'));
  geometry.setAttribute('normal', picked('normal'));
  geometry.setAttribute('color', picked('color', (value) => Math.min(1, value * DETAIL_HEADROOM)));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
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

/** A material's own images, to write into a model as they are. */
export interface ExportTextures extends PartTextures {
  readonly images: Readonly<Partial<Record<TextureMap, ImageBitmap>>>;
}

type Write = (pixels: Uint8ClampedArray, at: number) => void;

/** A copy of an image on a canvas, or a plain one, with every pixel changed. */
function redraw(image: ImageBitmap | undefined, size: readonly [number, number], write: Write, colorSpace: THREE.ColorSpace, turn: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = size;
  const context = canvas.getContext('2d') as CanvasRenderingContext2D;
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, ...size);
  if (image !== undefined) {
    context.drawImage(image, 0, 0, ...size);
  }
  const pixels = context.getImageData(0, 0, ...size);
  for (let at = 0; at < pixels.data.length; at += 4) {
    write(pixels.data, at);
  }
  context.putImageData(pixels, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = colorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.rotation = turn;
  return texture;
}

/** Material whose maps are the host's own images; tint and contrast are baked in, as glTF has neither. */
function ownMaterial({ images, tint, brightness, contrast, normal, flipNormal, glow, turn }: ExportTextures, plain: THREE.MeshStandardMaterialParameters): { readonly material: THREE.MeshStandardMaterial; readonly maps: readonly THREE.Texture[] } {
  const first = Object.values(images)[0] as ImageBitmap;
  const size = [first.width, first.height] as const;
  const angle = (turn * Math.PI) / 180;
  const tone = new THREE.Color(tint).multiplyScalar(brightness).convertLinearToSRGB().toArray();
  const data = (image: ImageBitmap | undefined, write: Write = () => undefined): THREE.CanvasTexture => redraw(image, size, write, THREE.NoColorSpace, angle);
  const map = images.color && redraw(images.color, size, (pixels, at) => {
    for (let channel = 0; channel < 3; channel += 1) {
      pixels[at + channel] = (128 + (pixels[at + channel] - 128) * contrast) * tone[channel];
    }
  }, THREE.SRGBColorSpace, angle);
  const normalMap = images.normal && data(images.normal, (pixels, at) => {
    pixels[at + 1] = flipNormal ? 255 - pixels[at + 1] : pixels[at + 1];
  });
  // glTF wants occlusion, roughness and metalness in one image.
  const separate = { occlusion: images.occlusion, roughness: images.roughness, metalness: images.metalness };
  let arm = images.arm && data(images.arm);
  if (arm === undefined && Object.values(separate).some((image) => image !== undefined)) {
    const read = (image: ImageBitmap | undefined): Uint8ClampedArray | undefined =>
      image && (data(image).image as HTMLCanvasElement).getContext('2d')?.getImageData(0, 0, ...size).data;
    const [occlusion, roughness, metalness] = Object.values(separate).map(read);
    arm = data(undefined, (pixels, at) => {
      pixels[at] = occlusion?.[at] ?? 255;
      pixels[at + 1] = roughness?.[at] ?? Math.round(ROUGHNESS * 255);
      pixels[at + 2] = metalness?.[at] ?? 0;
    });
  }
  const light = images.glow && redraw(images.glow, size, () => undefined, THREE.SRGBColorSpace, angle);
  const material = new THREE.MeshStandardMaterial({
    ...plain,
    // The picture has the colour of the rock already.
    vertexColors: map === undefined,
    ...(map && { map }),
    ...(normalMap && { normalMap, normalScale: new THREE.Vector2(normal, normal) }),
    ...(arm && { aoMap: arm, roughnessMap: arm, metalnessMap: arm, roughness: 1, metalness: 1 }),
    ...(light && { emissiveMap: light, emissive: new THREE.Color('#ffffff'), emissiveIntensity: glow })
  });
  return { material, maps: [map, normalMap, arm, light].filter((texture) => texture !== undefined) };
}

/** How stones are written for viewers without the Lab's shader. */
export interface ExportSkin {
  /** One material for every stone and level, so that its textures are written once. */
  readonly material: THREE.MeshStandardMaterial;
  /** Geometry of a stone in its own space. */
  geometry(stone: THREE.Mesh): THREE.BufferGeometry;
  dispose(): void;
}

export type PictureType = 'image/jpeg' | 'image/webp' | 'image/png';

/** Tell the exporter how to write a picture. */
export function storeAs(map: THREE.Texture | null, type: PictureType): void {
  if (map !== null) {
    map.userData.mimeType = type;
  }
}

/** The material's own images, or vertex colours, over the scan when the stones show one. */
export function createExportSkin(surface: StoneSurfaceTexture | undefined, own?: ExportTextures, type: PictureType = 'image/png'): ExportSkin {
  const plain = { vertexColors: true, roughness: ROUGHNESS, metalness: 0 };
  if (own !== undefined) {
    const { material, maps } = ownMaterial(own, plain);
    maps.forEach((map) => storeAs(map, type));
    return {
      material,
      geometry: ({ geometry, scale }) => projectGeometry(geometry, scale.x, own.size),
      dispose: () => {
        material.dispose();
        maps.forEach((texture) => texture.dispose());
      }
    };
  }
  if (surface === undefined) {
    const material = new THREE.MeshStandardMaterial(plain);
    return {
      material,
      geometry: ({ geometry }) => {
        const copy = new THREE.BufferGeometry();
        for (const name of ['position', 'normal', 'color']) {
          copy.setAttribute(name, (geometry as THREE.BufferGeometry).getAttribute(name));
        }
        return copy.setIndex((geometry as THREE.BufferGeometry).getIndex());
      },
      dispose: () => material.dispose()
    };
  }
  const map = bakeDetailMap(surface);
  storeAs(map, type);
  // The stage goes on using its own.
  const normalMap = surface.normal.clone();
  storeAs(normalMap, type);
  const material = new THREE.MeshStandardMaterial({
    ...plain,
    map,
    normalMap,
    normalScale: new THREE.Vector2(surface.normalStrength, surface.normalStrength)
  });
  return {
    material,
    geometry: ({ geometry, scale }) => projectGeometry(geometry, scale.x, surface.size),
    dispose: () => {
      material.dispose();
      map.dispose();
      normalMap.dispose();
    }
  };
}

export interface TexturedExport {
  readonly meshes: readonly THREE.Mesh[];
  dispose(): void;
}

/** Copy stones into meshes any glTF viewer can texture without the Lab shader. */
export function createTexturedExport(
  sources: readonly THREE.Mesh[],
  surface: StoneSurfaceTexture | undefined,
  own?: ExportTextures
): TexturedExport {
  const skin = createExportSkin(surface, own);
  const meshes = sources.map((source) => {
    const mesh = new THREE.Mesh(skin.geometry(source), skin.material);
    mesh.name = source.name;
    source.updateWorldMatrix(true, false);
    source.matrixWorld.decompose(mesh.position, mesh.quaternion, mesh.scale);
    return mesh;
  });
  return {
    meshes,
    dispose: () => {
      meshes.forEach(({ geometry }) => geometry.dispose());
      skin.dispose();
    }
  };
}
