import * as THREE from 'three';
import { MATERIAL_CONFIG } from '../config/materialConfig';
import { MINING_CONFIG } from '../config/miningConfig';
import { normalizeMaterial, type MaterialSettings } from '../mining/MaterialSettings';
import { defineMaterial } from '../mining/OwnMaterials';

/** Plain rock of a cliff inside: its material in the hue of the skin, as red cliffs are red all through. */
export function kinOf(kind: MaterialSettings, skin: readonly [number, number, number]): MaterialSettings {
  const { look } = MATERIAL_CONFIG.materials[kind.key];
  const own = new THREE.Color().setRGB(...skin);
  const light = (color: THREE.Color): number => color.r * 0.2126 + color.g * 0.7152 + color.b * 0.0722;
  const fresh = look.fresh.map((hex) => {
    const color = new THREE.Color(hex);
    return `#${color.lerp(own.clone().multiplyScalar(light(color) / Math.max(light(own), 1e-3)), MINING_CONFIG.cliff.kin).multiplyScalar(MINING_CONFIG.cliff.shade).getHexString()}`;
  }) as unknown as typeof look.fresh;
  return normalizeMaterial({ ...kind, own: defineMaterial(`${kind.key}Cliff`, { from: kind.key, look: { fresh } }) }) ?? kind;
}

/** Mean colour of the weathered skin of some meshes. */
export function skinOf(meshes: readonly THREE.Mesh[]): readonly [number, number, number] {
  const sum: [number, number, number] = [0, 0, 0];
  let count = 0;
  for (const { geometry } of meshes) {
    const [color, fresh] = [geometry.getAttribute('color'), geometry.getAttribute('fresh')];
    for (let vertex = 0; color !== undefined && vertex < color.count; vertex += 5) {
      if (fresh === undefined || fresh.getX(vertex) < 0.5) {
        for (let axis = 0; axis < 3; axis += 1) {
          sum[axis] += color.getComponent(vertex, axis);
        }
        count += 1;
      }
    }
  }
  return sum.map((value) => value / Math.max(1, count)) as [number, number, number];
}
