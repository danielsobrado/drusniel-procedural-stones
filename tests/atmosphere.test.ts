import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createDefaultProject, normalizeProject } from '../src/app/ProjectState';
import { DRESSING_CONFIG } from '../src/config/dressingConfig';
import { LOOKS_CONFIG, SKYLINE_LAYERS } from '../src/config/looksConfig';
import { WORLDS_CONFIG } from '../src/config/worldsConfig';
import { sprigGeometry } from '../src/dressing/SprigGeometry';
import { AIR_UNIFORMS, installAir, setDust } from '../src/engine/Air';
import { skylineProfile } from '../src/engine/Skyline';
import { driftHeights, duneHeight } from '../src/floor/Dunes';
import { computeGroundField } from '../src/floor/GroundField';
import { STONE_PRESETS } from '../src/stones/presets';
import { resolveWorlds } from '../src/stones/worlds';

describe('air', () => {
  it('reaches every built-in material that has fog, once', () => {
    installAir();
    installAir();
    expect(THREE.ShaderChunk.fog_fragment.match(/airHaze =/g)).toHaveLength(1);
    expect(THREE.ShaderLib.physical.uniforms).toHaveProperty('labAir');
    expect(THREE.ShaderLib.basic.uniforms).toHaveProperty('labAir');
    const copies = [THREE.ShaderLib.physical, THREE.ShaderLib.lambert].map(
      ({ uniforms }) => THREE.UniformsUtils.clone(uniforms).labAir.value
    );
    expect(copies[0]).toBe(copies[1]);
  });

  it('is off unless asked for', () => {
    const { light, floor, surface } = normalizeProject({ version: 1 });
    expect([light.air, light.sunDisc, light.sunGlow]).toEqual([0, 0, 0]);
    expect([light.veil, light.rim, light.scatter, light.bounce]).toEqual([0, 0, 0, 0]);
    expect([floor.dunes, floor.ripples, floor.drift, floor.tint]).toEqual([0, 0, 0, 0]);
    expect([floor.scoop, floor.crust]).toEqual([0, 0]);
    expect([floor.growth, surface.skyline]).toEqual(['ground', 'backdrop']);
  });

  it('leaves nothing for the shaders to add when its amounts are zero', () => {
    const none = { veil: 0, veilStart: 5, veilGround: 0.4, reach: 10, rim: 0, scatter: 0, bounce: new THREE.Color(0) };
    setDust(none);
    const values = AIR_UNIFORMS.labAir.value;
    expect([values[16], values[20], values[21], values[27]]).toEqual([0, 0, 0, 0]);
    setDust({ ...none, veil: 0.5, bounce: new THREE.Color(1, 0.8, 0.5) });
    expect(values[16]).toBe(0.5);
    expect(values[27]).toBeGreaterThan(0);
    setDust(none);
  });

  it('keeps saved choices and drops unknown ones', () => {
    const project = createDefaultProject();
    project.surface.skyline = 'mesas';
    project.floor.growth = 'desert';
    expect(normalizeProject(project)).toEqual(project);
    const broken = normalizeProject({ surface: { skyline: 'nowhere' }, floor: { growth: 'nothing' } });
    expect([broken.surface.skyline, broken.floor.growth]).toEqual(['backdrop', 'ground']);
  });
});

describe('skylines', () => {
  it('stay within their height and meet themselves at the seam', () => {
    for (const { layers } of Object.values(LOOKS_CONFIG.skylines)) {
      expect(layers.length).toBeLessThanOrEqual(SKYLINE_LAYERS);
      layers.forEach((layer, index) => {
        const { crest, shade } = skylineProfile(layer, index, 1024);
        expect(Math.max(...crest)).toBeGreaterThan(layer.height * 0.4);
        expect(Math.max(...crest)).toBeLessThan(layer.height * 1.25);
        expect(Math.min(...crest)).toBeGreaterThanOrEqual(0);
        expect([...shade].every(Number.isFinite)).toBe(true);
      });
    }
  });

  it('are known to every backdrop that names one', () => {
    for (const { air } of Object.values(LOOKS_CONFIG.backdrops)) {
      if (air !== undefined) {
        expect(LOOKS_CONFIG.skylines).toHaveProperty(air.skyline);
      }
    }
  });
});

describe('sand', () => {
  const dunes = { height: 4, length: 40, bearing: Math.PI / 2 };

  it('leaves the stage level and rises beyond it', () => {
    let highest = 0;
    for (let index = 0; index < 400; index += 1) {
      const angle = index * 0.7;
      expect(duneHeight(Math.cos(angle) * 9, Math.sin(angle) * 9, dunes, 10)).toBe(0);
      const height = duneHeight(Math.cos(angle) * (40 + index), Math.sin(angle) * (40 + index), dunes, 10);
      expect(height).toBeGreaterThanOrEqual(0);
      highest = Math.max(highest, height);
    }
    expect(highest).toBeGreaterThan(2.5);
    expect(highest).toBeLessThanOrEqual(4);
  });

  it('is steeper in the lee than to windward', () => {
    let [up, down] = [0, 0];
    // The wind comes from +x, so walking towards -x goes downwind.
    for (let x = 0; x > -400; x -= 0.25) {
      const change = duneHeight(x - 0.25, 90, dunes, 1) - duneHeight(x, 90, dunes, 1);
      up = Math.max(up, change);
      down = Math.max(down, -change);
    }
    expect(down).toBeGreaterThan(up * 1.4);
  });

  it('banks against rock and fades with distance', () => {
    const resolution = 64;
    const rock = new Uint8Array(resolution * resolution);
    for (let z = 28; z < 36; z += 1) {
      rock.fill(1, z * resolution + 28, z * resolution + 36);
    }
    const field = { extent: 8, resolution };
    const banks = driftHeights(rock, field, { height: 1, reach: 3, bearing: Math.PI / 2 });
    const at = (column: number): number => banks[32 * resolution + column];
    expect(at(38)).toBeGreaterThan(at(42));
    expect(at(42)).toBeGreaterThan(at(47));
    expect(at(60)).toBe(0);
    // The lee tail is lower and longer.
    expect(at(26)).toBeLessThan(at(37));
    expect(at(14)).toBeGreaterThan(0);
    expect(banks[4 * resolution + 32]).toBe(0);
  });

  it('gathers more against a wall than against a pebble', () => {
    const resolution = 64;
    const field = { extent: 8, resolution };
    const drift = { height: 1, reach: 3, bearing: Math.PI / 2 };
    const highest = (from: number, to: number): number => {
      const rock = new Uint8Array(resolution * resolution);
      for (let z = from; z < to; z += 1) {
        rock.fill(1, z * resolution + from, z * resolution + to);
      }
      return Math.max(...driftHeights(rock, field, drift));
    };
    expect(highest(20, 44)).toBeGreaterThan(highest(31, 33) * 2);
  });

  it('fills the inside of a stone that meets the floor only along its outline', () => {
    // Four upright walls round an empty middle.
    const corners = [[-2, -2], [2, -2], [2, 2], [-2, 2]];
    const positions = corners.flatMap(([x, z]) => [x, -0.1, z, x, 2, z]);
    const indices = corners.flatMap((_, side) => {
      const [a, b] = [side * 2, ((side + 1) % 4) * 2];
      return [a, b, b + 1, a, b + 1, a + 1];
    });
    // Leaning a little, so that the walls cover cells from above.
    const lean = positions.map((value, index) => (index % 3 === 1 ? value : value * (1 + positions[index - (index % 3) + 1] * 0.1)));
    const source = { positions: lean, indices, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] };
    const options = { extent: 6, resolution: 48, relief: 0, berm: 0, bermWidth: 1, apronWidth: 0 };
    const middle = (24 * 48 + 24) * 4 + 3;
    expect(computeGroundField([source], options).data[middle]).toBeGreaterThan(1);
    const drift = { height: 1, reach: 2, bearing: 0 };
    expect(computeGroundField([source], { ...options, drift }).data[middle]).toBe(0);
  });

  it('is scoured to a hollow at the foot of a rock, with a lip beyond', () => {
    const field = { extent: 5, resolution: 32, relief: 0, berm: 0, bermWidth: 1, apronWidth: 0 };
    const source = {
      positions: [-1, 0, -1, 1, 0, -1, 0, 0, 1], indices: [0, 1, 2],
      matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
    };
    const { data } = computeGroundField([source], { ...field, scoop: { depth: 0.4, width: 0.6 } });
    const heights = data.filter((_, index) => index % 4 === 0);
    expect(Math.min(...heights)).toBeLessThan(-0.1);
    expect(Math.max(...heights)).toBeGreaterThan(0.02);
  });

  it('changes nothing in ground without drifts', () => {
    const options = { extent: 5, resolution: 32, relief: 0.2, berm: 0.1, bermWidth: 0.4, apronWidth: 0.5 };
    const drift = { height: 0, reach: 4, bearing: 1 };
    expect(computeGroundField([], { ...options, drift }).data).toEqual(computeGroundField([], options).data);
  });
});

describe('desert plants', () => {
  it('have shapes with a facing for every point of the solid ones', () => {
    for (const { layers } of Object.values(DRESSING_CONFIG.growths)) {
      for (const { shape } of layers) {
        const { positions, rises, indices, normals } = sprigGeometry(shape);
        expect(positions).toHaveLength(rises.length * 3);
        expect(positions.every(Number.isFinite)).toBe(true);
        expect(Math.max(...indices)).toBeLessThan(rises.length);
        expect(normals?.length ?? positions.length).toBe(positions.length);
      }
    }
  });
});

describe('worlds', () => {
  it('only name presets that exist, and place every preset', () => {
    const worlds = resolveWorlds(WORLDS_CONFIG.worlds, STONE_PRESETS);
    const placed = new Set(worlds.flatMap(({ presets }) => presets.map(({ id }) => id)));
    expect(STONE_PRESETS.filter(({ id }) => !placed.has(id)).map(({ id }) => id)).toEqual([]);
  });

  it('report an unknown preset by name', () => {
    const world = { label: 'Moon', description: '', presets: ['moon-rock'] };
    expect(() => resolveWorlds([world], STONE_PRESETS)).toThrow(/Moon.*moon-rock/);
  });
});
