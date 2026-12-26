import * as THREE from 'three';
import { DRESSING_CONFIG } from '../config/dressingConfig';
import type { SprigShape } from '../config/dressingConfig';
import { sprigGeometry } from '../dressing/SprigGeometry';
import { holdsSnow, lyingSnow, sprigTexture } from '../dressing/SprigTexture';
import { TREE } from './nodeNames';

/** Shade by the stem and light at the tips of the boughs. */
const SHADE = [0.5, 1] as const;
const SNOW = [0.78, 0.84, 0.92] as const;
const CUTOFF = 0.45;
const ROUGHNESS = 0.92;

/** A picture of boughs with their snow, as any engine reads it. */
function picture(shape: SprigShape, snow: number, colors: readonly string[]): THREE.DataTexture {
  const { image } = sprigTexture(shape)!;
  const source = image.data as Uint8Array;
  const own = colors.reduce((sum, hex) => sum.add(new THREE.Color(hex)), new THREE.Color(0, 0, 0)).multiplyScalar(1 / colors.length).toArray();
  const color = new THREE.Color();
  const data = new Uint8Array(source.length);
  for (let at = 0; at < source.length; at += 4) {
    const [light, lying] = [(source[at] / 255) * 1.28, holdsSnow(shape) ? source[at + 2] / 255 : 0];
    const share = lyingSnow(lying, snow);
    color.fromArray(own.map((value, channel) => {
      const white = SNOW[channel] * (0.62 + 0.38 * lying);
      return value * light + (white - value * light) * share;
    })).convertLinearToSRGB();
    [color.r, color.g, color.b].forEach((value, channel) => { data[at + channel] = Math.min(255, Math.max(0, value * 255)); });
    data[at + 3] = source[at + 3];
  }
  const texture = new THREE.DataTexture(data, image.width, image.height, THREE.RGBAFormat);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.userData.mimeType = 'image/png';
  texture.needsUpdate = true;
  return texture;
}

function solid(shape: SprigShape): THREE.BufferGeometry {
  const { positions, normals = [], uvs, rises, indices } = sprigGeometry(shape);
  const geometry = new THREE.BufferGeometry();
  const facing = new Float32Array(normals);
  for (let at = 0; at < facing.length; at += 3) {
    const long = Math.hypot(facing[at], facing[at + 1], facing[at + 2]) || 1;
    [0, 1, 2].forEach((axis) => { facing[at + axis] /= long; });
  }
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([...positions], 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(facing, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute([...uvs], 2));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(rises.flatMap((rise) => Array<number>(3).fill(SHADE[0] + (SHADE[1] - SHADE[0]) * rise)), 3));
  return geometry.setIndex([...indices]);
}

/** Trees and brushwood of a dressed stage as nodes that share a mesh for each kind, so that an engine draws them together. */
export function treeNodes(cover: THREE.Object3D, base: string): THREE.Mesh[] {
  const stands = cover.children.filter((child): child is THREE.Mesh => child instanceof THREE.Mesh && child.userData.standing === true);
  return stands.flatMap(({ geometry: planted, userData }) => {
    const shape = userData.shape as SprigShape;
    const geometry = solid(shape);
    const material = new THREE.MeshStandardMaterial({
      name: shape, map: picture(shape, Number(userData.snow ?? 0), shape.toLowerCase().endsWith('fir') ? DRESSING_CONFIG.trees.colors : DRESSING_CONFIG.front.scrub.colors), alphaTest: CUTOFF, side: THREE.DoubleSide, vertexColors: true, roughness: ROUGHNESS, metalness: 0
    });
    const [roots, ups, alongs] = ['sprigRoot', 'sprigNormal', 'sprigDirection'].map((name) => planted.getAttribute(name));
    return Array.from({ length: roots.count }, (_, index) => {
      const node = new THREE.Mesh(geometry, material);
      const up = new THREE.Vector3().fromBufferAttribute(ups, index);
      const along = new THREE.Vector3().fromBufferAttribute(alongs, index);
      const size = roots.getW(index);
      node.name = `${base}${TREE}_${shape}_${index}`;
      node.matrixAutoUpdate = false;
      node.matrix.makeBasis(new THREE.Vector3().crossVectors(up, along), up, along)
        .scale(new THREE.Vector3(size, size, size))
        .setPosition(roots.getX(index), roots.getY(index), roots.getZ(index));
      node.matrix.decompose(node.position, node.quaternion, node.scale);
      return node;
    });
  });
}
