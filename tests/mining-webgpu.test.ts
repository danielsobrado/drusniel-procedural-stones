import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createMinedGeometry, createMinedNodeMaterial, createParticleNodeLooks, createToolModel, MinedState, MineParticles, MINING_CONFIG, TOOL_MODELS } from '../src/library/webgpu/mining';
import { breakSolid, crackField, meshVolume, NO_DAMAGE, solidFromMesh, strikeRock, type Solid } from '../src/mining';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** A rock of a host: welded, and coloured by height. */
function hostRock(): Solid {
  const geometry = mergeVertices(new THREE.IcosahedronGeometry(1, 4).deleteAttribute('uv').deleteAttribute('normal'));
  geometry.computeVertexNormals();
  const positions = geometry.getAttribute('position').array;
  const colors = Float32Array.from(positions, (_, at) => (at % 3 === 0 ? (positions[at + 1] + 1) / 2 : 0.25));
  return solidFromMesh({ positions, normals: geometry.getAttribute('normal').array, indices: geometry.index!.array, colors }, { material: 'copper', seed: 7 });
}
const solid = hostRock();
const strike = { point: [0, 1, 0], direction: [0, -1, 0], tool: 'pickaxe' } as const;

describe('mining the rocks of a host', () => {
  it('breaks a mesh that the library did not make, and loses none of it', () => {
    const shards = breakSolid(solid, { strike });
    expect(shards.length).toBeGreaterThan(2);
    expect(shards.reduce((sum, { volume }) => sum + volume, 0) / meshVolume(solid.mesh)).toBeCloseTo(1, 2);
  });

  it('carries the skin colour of the host on to the pieces', () => {
    for (const shard of breakSolid(solid, { strike })) {
      const geometry = createMinedGeometry(shard);
      const [position, color, mined] = ['position', 'color', 'mined'].map((name) => geometry.getAttribute(name));
      for (let vertex = 0; vertex < position.count; vertex += 1) {
        if (mined.getX(vertex) === 0) {
          expect(Math.abs(color.getX(vertex) - (position.getY(vertex) + 1) / 2)).toBeLessThan(0.15);
        }
      }
    }
  });

  it('draws cracks where they have run', () => {
    const { damage } = strikeRock(solid, NO_DAMAGE, strike);
    const field = crackField(solid, damage);
    const mined = createMinedGeometry({ ...solid, ...field }, { cracks: field }).getAttribute('mined');
    const near = Array.from({ length: mined.count }, (_, vertex) => mined.getY(vertex)).filter((away) => away < 0.001);
    expect(near.length).toBeGreaterThan(10);
  });

  it('refuses a mesh with more vertices than corners can name', () => {
    expect(() => solidFromMesh({ positions: new Float32Array(70_000 * 3), normals: new Float32Array(70_000 * 3) }, { material: 'granite', seed: 1 })).toThrow(/65536/);
  });

  it('keeps the last bruises and glows apart from the rock it came from', () => {
    const state = new MinedState([1, 2, 3]);
    expect(state.marks.every(({ w }) => w === 0)).toBe(true);
    for (let blow = 1; blow <= 8; blow += 1) {
      state.mark({ x: blow, y: 0, z: 0 }, 0.1);
    }
    expect(state.marks.map(({ x }) => x).sort()).toEqual([3, 4, 5, 6, 7, 8]);
    expect(state.glowing(0.5).glow.w).toBe(0.5);
    expect(state.glow.w).toBe(0);
  });

  it('makes a material for every kind of rock, whole and as an overlay', () => {
    for (const material of ['granite', 'copper', 'crystal', 'obsidian', 'ice', 'glowOre']) {
      expect(createMinedNodeMaterial({ material }).transparent).toBe(false);
      expect(createMinedNodeMaterial({ material, overlay: true }).transparent).toBe(true);
    }
    expect(() => createMinedNodeMaterial({ material: 'cheese' })).toThrow(/Unknown rock material/);
  });

  it('lands stones on ground given in the space of a moved group', () => {
    const particles = new MineParticles(MINING_CONFIG.budget.low, () => 5, createParticleNodeLooks());
    particles.group.position.set(100, 0, 0);
    particles.stone({ at: new THREE.Vector3(0, 6, 0), out: new THREE.Vector3(0, 1, 0), speed: 0, spread: 0 }, [1, 1, 1], 0.1);
    const camera = new THREE.PerspectiveCamera();
    for (let step = 0; step < 200; step += 1) {
      particles.advance(0.02, camera);
    }
    expect(particles.busy).toBe(false);
    particles.dispose();
  });

  it('has a model of every tool', () => {
    expect([...TOOL_MODELS].sort()).toEqual(Object.keys(MINING_CONFIG.tools).sort());
    expect(createToolModel('pickaxe').children.length).toBeGreaterThan(1);
    expect(() => createToolModel('spoon')).toThrow(/Unknown tool/);
  });
});
