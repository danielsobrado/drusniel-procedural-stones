import { describe, expect, it } from 'vitest';
import { CRYSTAL_SPECIES_IDS, crystalParts, crystalSpecies, growCluster, SurfaceProbe } from '../src/library';
import { createCrystalGeometry, createCrystalNodeMaterial } from '../src/library/webgpu';
import { vec3 } from 'three/tsl';

/** A floor at 0 and a wall at x = -2. */
const probe = new SurfaceProbe((x, y) => Math.min(y, x + 2));
const floor = { at: [3, 0, 0], out: [0, 1, 0], main: 1.4 } as const;
const wall = { at: [-2, 3, 0], out: [1, 0, 0], main: 1 } as const;

describe('crystal clusters on any surface', () => {
  it('grows the same cluster from the same seed', () => {
    expect(growCluster(probe, floor, { seed: 4 })).toEqual(growCluster(probe, floor, { seed: 4 }));
    expect(growCluster(probe, floor, { seed: 5 })).not.toEqual(growCluster(probe, floor, { seed: 4 }));
  });

  it.each([['floor', floor], ['wall', wall]] as const)('roots every crystal of a cluster on a %s in the solid', (_, site) => {
    const crystals = growCluster(probe, site, { seed: 4, crowd: 1 });
    expect(crystals.length).toBeGreaterThan(10);
    for (const { at, along, length } of crystals) {
      expect(probe.room(at)).toBeLessThan(0.02);
      expect(probe.room([at[0] + along[0] * length, at[1] + along[1] * length, at[2] + along[2] * length])).toBeGreaterThan(0);
    }
  });

  it('leaves out what stands in the way', () => {
    expect(growCluster(probe, floor, { seed: 4 }, () => true)).toEqual([]);
  });
});

describe('crystals for WebGPU', () => {
  const crystals = growCluster(probe, floor, { seed: 4, crowd: 1 });

  it('draws every crystal once, in few draws', () => {
    const parts = crystalParts(crystals, crystalSpecies('glacier').habit);
    expect(parts.length).toBeLessThanOrEqual(7);
    expect(parts.reduce((sum, part) => sum + part.crystals.length, 0)).toBe(crystals.length);
    for (const part of parts) {
      const geometry = createCrystalGeometry(part);
      expect(geometry.instanceCount).toBe(part.crystals.length);
      const place = geometry.getAttribute('crystalPlace');
      part.crystals.forEach(({ at, along, length }, index) => {
        expect(place.getW(index)).toBeCloseTo(length, 5);
        const { center, radius } = geometry.boundingSphere!;
        for (const share of [0, 1]) {
          expect(Math.hypot(...at.map((value, axis) => value + along[axis] * length * share - center.getComponent(axis)))).toBeLessThan(radius);
        }
      });
    }
  });

  it('makes a material of every species', () => {
    const [part] = crystalParts(crystals, 'point');
    for (const species of CRYSTAL_SPECIES_IDS) {
      const material = createCrystalNodeMaterial(part, { species, light: { fall: () => vec3(1), around: () => vec3(0.2) } });
      expect(material.colorNode).not.toBeNull();
      expect(material.transparent).toBe(false);
    }
    expect(() => createCrystalNodeMaterial(part, { species: 'cheese', light: { fall: () => vec3(1), around: () => vec3(0) } })).toThrow(/Unknown crystal species/);
  });
});
