import * as THREE from 'three';
import { LOOKS_CONFIG } from '../config/looksConfig';

export const OUTLINE_NAME = 'stone-outline';

/** Dark shell drawn behind a stone, widened with distance to keep its line weight. */
export function createOutlineMaterial(): THREE.MeshBasicMaterial {
  const { outlineColor, outlineWidth } = LOOKS_CONFIG.toon;
  const material = new THREE.MeshBasicMaterial({ color: outlineColor, side: THREE.BackSide });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uOutlineWidth = { value: outlineWidth / 4 };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uOutlineWidth;')
      .replace(
        '#include <project_vertex>',
        `vec4 outlineView = modelViewMatrix * vec4(transformed, 1.0);
outlineView.xyz += normalize(normalMatrix * normal) * uOutlineWidth * -outlineView.z;
vec4 mvPosition = outlineView;
gl_Position = projectionMatrix * mvPosition;`
      );
  };
  return material;
}
