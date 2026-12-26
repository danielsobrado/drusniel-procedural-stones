import * as THREE from 'three';
import { AMBIENCE_CONFIG } from '../config/ambienceConfig';
import { fieldNoise } from '../world/stones/formation/FieldNoise';

/** Direction from the scene to the sun. */
export interface SunWay {
  readonly azimuth: number;
  readonly elevation: number;
}

/** Height of the ridge along its length: broad crowns with trees on them. */
export function ridgeHeight(along: number): number {
  const { crown, crownPeriod, tooth, toothPeriod } = AMBIENCE_CONFIG.ridge;
  return (fieldNoise(along / crownPeriod, 3.5, 7.5, 211) - 0.5) * 2 * crown + (fieldNoise(along / toothPeriod, 9.5, 1.5, 223) - 0.5) * 2 * tooth;
}

/** Outline of the ridge as an upright strip: x runs along it, y is its height over the line that throws the shade. */
export function ridgeStrip(): { readonly positions: Float32Array; readonly indices: number[] } {
  const { reach, step, foot } = AMBIENCE_CONFIG.ridge;
  const count = Math.ceil((reach * 2) / step) + 1;
  const positions = new Float32Array(count * 6);
  const indices: number[] = [];
  for (let index = 0; index < count; index += 1) {
    const along = index * step - reach;
    positions.set([along, -foot, 0, along, ridgeHeight(along), 0], index * 6);
    if (index > 0) {
      const at = index * 2;
      indices.push(at - 2, at, at - 1, at - 1, at, at + 1);
    }
  }
  return { positions, indices };
}

/** A ridge out of the picture that keeps the sun off low ground; only its shadow is ever seen. */
export class ShadeRidge {
  public readonly mesh: THREE.Mesh;

  public constructor() {
    const { positions, indices } = ridgeStrip();
    const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setIndex(indices);
    this.mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide }));
    this.mesh.name = 'shade-ridge';
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  /** Shade everything lower than `height` metres in the middle of the scene; 0 lets the sun in. */
  public place(height: number, { azimuth, elevation }: SunWay): void {
    const { away } = AMBIENCE_CONFIG.ridge;
    this.mesh.visible = height > 0;
    this.mesh.position.set(Math.sin(azimuth) * away, height + away * Math.tan(elevation), Math.cos(azimuth) * away);
    this.mesh.rotation.y = azimuth;
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}
