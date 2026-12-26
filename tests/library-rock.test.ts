import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { applyPresetToDraft } from '../src/app/PresetDraft';
import { recipeFromProject } from '../src/app/ProjectRecipe';
import { createDefaultProject, normalizeProject } from '../src/app/ProjectState';
import {
  createDefaultStoneAssetRecipe,
  createRockRecipe,
  generateRockLevels,
  generateRockScene,
  generateStoneFromAssetRecipe,
  normalizeRockRecipe,
  serializeRockRecipe,
  settleRockScene,
  UnsupportedRockRecipeError,
  UnsupportedStoneAssetRecipeVersionError
} from '../src/library';
import { analyseRockWalkability, createRockCollision } from '../src/library/collision';
import { createRock, createRockMaterial, RockBuilder, type StoneTextureSource } from '../src/library/three';
import { STONE_PRESETS } from '../src/stones/presets';

const SMALL = { cluster: { budget: 5, radius: 4 } };

describe('rock recipes', () => {
  it.each(STONE_PRESETS.map((preset) => [preset.id, preset] as const))(
    'describes preset %s as the Lab does and survives JSON',
    (id, preset) => {
      const project = createDefaultProject();
      applyPresetToDraft(project, preset);
      const recipe = createRockRecipe(id);
      expect(recipe).toEqual(recipeFromProject(normalizeProject(project)));
      expect(normalizeRockRecipe(JSON.parse(serializeRockRecipe(recipe)))).toEqual(recipe);
    }
  );

  it('carries version 1 recipes over to the same mesh', () => {
    const old = { ...createDefaultStoneAssetRecipe(), archetype: 'shard', seed: 274, valueScale: 0.9 };
    const { parts, recipe } = generateRockScene(old);
    const before = generateStoneFromAssetRecipe(old);
    expect(recipe.version).toBe(2);
    expect(parts).toHaveLength(1);
    expect(parts[0].mesh.metrics.fingerprint).toBe(before.mesh.metrics.fingerprint);
    expect(parts[0].surface.colors).toEqual(before.surface.colors);
  });

  it('opens retired tor rocks as the granite tor', () => {
    const recipe = normalizeRockRecipe({ version: 1, archetype: 'tor-dome', seed: 3 });
    expect(recipe).toEqual(normalizeRockRecipe({ version: 1, archetype: 'granite-tor', seed: 3 }));
    expect(recipe.archetype).toBe('granite-tor');
  });

  it('holds broken input to safe values', () => {
    const recipe = normalizeRockRecipe({
      version: 2,
      seed: 'x',
      scale: 1e9,
      look: 'neon',
      stages: 7,
      cluster: { budget: NaN, radius: -5 },
      sculpt: { key: 3 },
      model: 'missing'
    });
    expect(recipe).toMatchObject({ archetype: 'boulder', look: 'realistic', sculpt: null, model: null });
    expect(recipe.cluster.radius).toBeGreaterThan(0);
    expect(normalizeRockRecipe(null)).toEqual(normalizeRockRecipe({}));
  });

  it('refuses what it cannot read', () => {
    expect(() => normalizeRockRecipe({ version: 3 })).toThrow(UnsupportedStoneAssetRecipeVersionError);
    expect(() => normalizeRockRecipe({ format: 'other' })).toThrow(UnsupportedRockRecipeError);
    expect(() => normalizeRockRecipe(createDefaultProject())).toThrow(/Lab project/u);
    expect(() => createRockRecipe('nothing')).toThrow(/Expected one of/u);
    expect(() => generateRockScene({ model: 'simpleRock' })).toThrow(/simpleRock/u);
  });
});

describe('rock scenes', () => {
  it.each([
    ['cracked-collection', SMALL],
    ['alpine-granite-block', { layout: 'cluster', ...SMALL }],
    ['meadow-boulder', { layout: 'cluster', ...SMALL }]
  ] as const)('keeps every part of %s in place across levels', (id, overrides) => {
    const [near, far] = generateRockLevels(createRockRecipe(id, overrides), [1, 0.4]);
    const triangles = (scene: typeof near): number =>
      scene.parts.reduce((sum, { mesh }) => sum + mesh.metrics.triangleCount, 0);
    expect(near.parts.length).toBeGreaterThan(1);
    expect(far.parts.map(({ position }) => position)).toEqual(near.parts.map(({ position }) => position));
    expect(triangles(far)).toBeLessThan(triangles(near));
  });

  it('keeps the size of a formation across its default levels', () => {
    const levels = generateRockLevels(createRockRecipe('mossy-ledges'));
    const tops = levels.map(({ parts }) =>
      createRockCollision({ parts }).positions.reduce((top, value, at) => (at % 3 === 1 ? Math.max(top, value) : top), 0)
    );
    tops.forEach((top) => expect(Math.abs(top / tops[0] - 1)).toBeLessThan(0.1));
  });

  it('follows the ground it is settled on', () => {
    const level = generateRockScene(createRockRecipe('cracked-collection', SMALL));
    const settled = settleRockScene(level, (x) => x * 0.5);
    settled.parts.forEach(({ position: [x, y] }, index) =>
      expect(y).toBeCloseTo(level.parts[index].position[1] + x * 0.5, 6)
    );
  });

  it('merges parts for physics and finds where to stand', () => {
    const scene = generateRockScene(createRockRecipe('walkable-terrace'));
    const { positions, indices } = createRockCollision(scene);
    const vertices = scene.parts.reduce((sum, { mesh }) => sum + mesh.metrics.vertexCount, 0);
    expect(positions).toHaveLength(vertices * 3);
    expect(indices.reduce((most, index) => Math.max(most, index), 0)).toBe(vertices - 1);
    expect(analyseRockWalkability(scene).area).toBeGreaterThan(0);
  });
});

describe('three.js rocks', () => {
  it('places meshes exactly where the merged collision has them', async () => {
    const rock = await createRock(createRockRecipe('split-columns', SMALL), {
      dressing: false,
      levels: [{ detail: 1, reach: 0 }]
    });
    rock.object.updateMatrixWorld(true);
    const { positions } = createRockCollision(rock.levels[0]);
    const point = new THREE.Vector3();
    let offset = 0;
    rock.object.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        point.fromBufferAttribute(child.geometry.getAttribute('position'), 0).applyMatrix4(child.matrixWorld);
        point.toArray().forEach((value, axis) => expect(value).toBeCloseTo(positions[offset + axis], 4));
        offset += child.geometry.getAttribute('position').count * 3;
      }
    });
    expect(offset).toBe(positions.length);
    rock.dispose();
  });

  it('plants trees on ground that the host draws', async () => {
    const recipe = createRockRecipe('split-columns', { ...SMALL, ground: { trees: 1, treeArc: 360 } });
    const rock = await createRock(recipe, { quality: 'low', trees: true, ground: { heightAt: () => 2 } });
    await rock.ready;
    const heights: number[] = [];
    rock.object.traverse((child) => {
      if (child instanceof THREE.Mesh && String(child.userData.shape).toLowerCase().endsWith('fir')) {
        const at = child.geometry.getAttribute('sprigRoot');
        heights.push(...Array.from({ length: at.count }, (_, index) => at.getY(index)));
      }
    });
    expect(heights.length).toBeGreaterThan(5);
    expect(heights.every((height) => Math.abs(height) < 0.8)).toBe(true);
    rock.dispose();
  });

  it('dresses a rock on a slope, then frees what it made', async () => {
    const map = new THREE.Texture();
    const rock = await createRock(createRockRecipe('moss-blanket'), {
      quality: 'low',
      position: { x: 30, z: -4 },
      ground: { map, heightAt: (x) => x * 0.1 },
      levels: [{ detail: 0.6, reach: 0 }, { detail: 0.3, reach: 10 }]
    });
    await rock.ready;
    expect(rock.object.position.toArray()).toEqual([30, 3, -4]);
    const meshes: THREE.Mesh[] = [];
    rock.object.traverse((child) => child instanceof THREE.Mesh && meshes.push(child));
    const stones = meshes.filter(({ name }) => name.startsWith('rock-'));
    expect(stones).toHaveLength(2);
    expect(stones.every(({ geometry }) => geometry.hasAttribute('stoneOcclusion'))).toBe(true);
    expect(meshes.length).toBeGreaterThan(stones.length);
    const copy: THREE.BufferGeometry[] = [];
    rock.object.clone().traverse((child) => child instanceof THREE.Mesh && copy.push(child.geometry));
    expect(new Set(copy)).toEqual(new Set(meshes.map(({ geometry }) => geometry)));
    const freed = vi.fn();
    meshes.forEach(({ geometry }) => geometry.addEventListener('dispose', freed));
    const mapFreed = vi.fn();
    map.addEventListener('dispose', mapFreed);
    rock.dispose();
    expect(freed).toHaveBeenCalledTimes(meshes.length);
    expect(mapFreed).not.toHaveBeenCalled();
  });

  it('draws the joints a granite tor is cut along', () => {
    const material = createRockMaterial(createRockRecipe('moorland-tor'));
    expect(material.customProgramCacheKey()).toContain('STONE_SHEETS');
    material.dispose();
  });

  it('asks the texture source only for the maps a recipe uses', () => {
    const asked: string[] = [];
    const textures: StoneTextureSource = {
      texture: (path) => {
        asked.push(path);
        return undefined;
      }
    };
    createRockMaterial(createRockRecipe('mossy-basalt', { textureKey: 'basalt' }), { textures }).dispose();
    expect(asked).toEqual(
      expect.arrayContaining(['textures/rocks/basalt-color.webp', 'textures/rocks/basalt-arm.webp'])
    );
  });
});

describe('rock builder', () => {
  const recipe = createRockRecipe('garden-pebble');

  it('builds here when the worker fails to load', async () => {
    const broken = { postMessage: vi.fn(), terminate: vi.fn(), onerror: null as (() => void) | null };
    vi.stubGlobal('Worker', class {});
    const builder = new RockBuilder(() => broken as unknown as Worker);
    vi.unstubAllGlobals();
    expect(builder.threaded).toBe(true);
    const building = builder.build(recipe, [1]);
    broken.onerror?.();
    const [scene] = await building;
    expect(scene.parts[0].mesh.metrics.fingerprint).toBe(
      generateRockScene(recipe).parts[0].mesh.metrics.fingerprint
    );
    expect(builder.threaded).toBe(false);
  });

  it('rejects builds after disposal', async () => {
    const builder = new RockBuilder();
    builder.dispose();
    await expect(builder.build(recipe, [1])).rejects.toThrow(/disposed/u);
  });
});
