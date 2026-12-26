import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { AMBIENCE_CONFIG } from '../src/config/ambienceConfig';
import { ShadeRidge } from '../src/engine/ShadeRidge';

const SUN = { azimuth: 1.2, elevation: 0.4 };
const TOWARDS = new THREE.Vector3(Math.sin(SUN.azimuth) * Math.cos(SUN.elevation), Math.sin(SUN.elevation), Math.cos(SUN.azimuth) * Math.cos(SUN.elevation));

function shaded(ridge: ShadeRidge, at: THREE.Vector3): boolean {
  ridge.mesh.updateMatrixWorld();
  return new THREE.Raycaster(at, TOWARDS).intersectObject(ridge.mesh).length > 0;
}

describe('the ridge that shades low ground', () => {
  it('keeps the sun off what lies low and leaves what stands high in the light', () => {
    const ridge = new ShadeRidge();
    const rough = AMBIENCE_CONFIG.ridge.crown + AMBIENCE_CONFIG.ridge.tooth;
    ridge.place(5, SUN);
    for (const x of [-12, 0, 12]) {
      const aside = new THREE.Vector3(Math.cos(SUN.azimuth), 0, -Math.sin(SUN.azimuth)).multiplyScalar(x);
      expect(shaded(ridge, aside.clone().setY(5 - rough - 0.1))).toBe(true);
      expect(shaded(ridge, aside.clone().setY(5 + rough + 0.1))).toBe(false);
    }
    ridge.dispose();
  });

  it('is never drawn itself and is gone at 0', () => {
    const ridge = new ShadeRidge();
    ridge.place(0, SUN);
    expect(ridge.mesh.visible).toBe(false);
    expect((ridge.mesh.material as THREE.Material).colorWrite).toBe(false);
    ridge.dispose();
  });
});
