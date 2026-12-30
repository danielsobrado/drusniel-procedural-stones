import * as THREE from 'three';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { PACK_CONFIG } from '../src/config/packConfig';
import { measureGlb } from '../src/export/measureGlb';
import { GENERATOR_VERSION, generateRockLevels, normalizeRockRecipe } from '../src/library';
import { createRockRecipe } from '../src/library/presets';
import { createPackedRock, createRockMaterial, loadRockPack, RockField, type RockPack } from '../src/library/three';
import { createRockNodeMaterial } from '../src/library/webgpu';
import { bakeRockPack, readPackInfo, requestRockPack, rockPackKey, type PackStore } from '../src/pack';
import { unpackFragmentShader, unpackVertexShader } from '../src/pack/packShader';

const recipe = createRockRecipe('moss-blanket');
let data: Uint8Array<ArrayBuffer>;
let pack: RockPack;

beforeAll(async () => {
  data = await bakeRockPack(recipe);
  pack = await loadRockPack(data);
});

afterEach(() => {
  vi.doUnmock('../src/config/generatorVersion.generated');
});

const memoryStore = (): PackStore & { readonly kept: Map<string, Uint8Array> } => {
  const kept = new Map<string, Uint8Array>();
  return { kept, get: async (key) => kept.get(key), put: async (key, pack) => void kept.set(key, pack) };
};

describe('rock packs', () => {
  it('gives the same key for the same rock, however the recipe is written', async () => {
    const turned = Object.fromEntries(Object.entries(recipe).reverse());
    expect(await rockPackKey(turned)).toBe(await rockPackKey(recipe));
    expect(await rockPackKey({ ...recipe, seed: recipe.seed + 1 })).not.toBe(await rockPackKey(recipe));
    expect(await rockPackKey(recipe, { simplify: 0.04 })).not.toBe(await rockPackKey(recipe));
    expect(await rockPackKey(recipe, PACK_CONFIG.defaults)).toBe(await rockPackKey(recipe));
  });

  it('gives another key once the generators have changed', async () => {
    expect(GENERATOR_VERSION).toMatch(/^[0-9a-f]{16}$/);
    vi.resetModules();
    vi.doMock('../src/config/generatorVersion.generated', () => ({ GENERATOR_VERSION: 'another' }));
    const changed = await import('../src/pack/packKey');
    expect(await changed.rockPackKey(recipe)).not.toBe(await rockPackKey(recipe));
  });

  it('bakes the same bytes each time', async () => {
    expect(await bakeRockPack(recipe)).toEqual(data);
  });

  it('keeps the recipe, and levels that get lighter and start farther away', () => {
    const { levels, recipe: kept, key } = readPackInfo(data);
    expect(kept).toEqual(JSON.parse(JSON.stringify(normalizeRockRecipe(recipe))));
    expect(key).toMatch(/^[0-9a-f]{32}$/);
    expect(levels).toHaveLength(recipe.levels.length);
    levels.slice(1).forEach((level, index) => {
      expect(level.triangles).toBeLessThan(levels[index].triangles);
      expect(level.distance).toBeGreaterThan(levels[index].distance);
    });
  });

  it('puts every vertex back where it was built', async () => {
    const plain = await loadRockPack(await bakeRockPack(recipe, { simplify: 0 }));
    const [near] = generateRockLevels(recipe);
    const built = new THREE.Box3();
    near.parts.forEach(({ mesh, position, yaw, scale }) => {
      const matrix = new THREE.Matrix4().compose(new THREE.Vector3(...position), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3().setScalar(scale));
      built.union(new THREE.Box3().setFromBufferAttribute(new THREE.BufferAttribute(mesh.positions.slice(), 3).applyMatrix4(matrix)));
    });
    const packed = new THREE.Box3();
    plain.levels[0].parts.forEach(({ geometry, matrix }) => packed.union(new THREE.Box3().setFromBufferAttribute(geometry.getAttribute('position') as THREE.BufferAttribute).applyMatrix4(matrix)));
    expect(packed.min.distanceTo(built.min)).toBeLessThan(0.001);
    expect(packed.max.distanceTo(built.max)).toBeLessThan(0.001);
  });

  it('needs 32 bytes for a vertex and one mesh for bodies of one colour', () => {
    const { levels } = measureGlb(data);
    const { memory, vertices, triangles } = levels.get(0)!;
    expect(memory - triangles * 6).toBe(vertices * 32);
    expect(pack.levels[0].parts).toHaveLength(1);
  });

  it('gives collision and walkable ground in metres', () => {
    const box = new THREE.Box3().setFromArray(pack.collision.positions);
    expect(box.max.y).toBeCloseTo(pack.info.height, 0);
    expect(pack.walkable!.indices.length).toBeGreaterThan(0);
  });

  it('asks the store first and stores what it bakes', async () => {
    const store = memoryStore();
    const first = await requestRockPack(recipe, { store });
    expect([...store.kept.keys()]).toEqual([await rockPackKey(recipe)]);
    expect(await requestRockPack(recipe, { store })).toBe(first);
  });

  it('still bakes when the store fails', async () => {
    const broken: PackStore = { get: () => Promise.reject(new Error('full')), put: () => Promise.reject(new Error('full')) };
    expect((await requestRockPack(recipe, { store: broken })).length).toBe(data.length);
  });

  it('leaves no listeners on a worker that fails, and can ask it again', async () => {
    const listeners = new Map<string, Set<(event: unknown) => void>>();
    const emit = (type: string, event: unknown): void => [...(listeners.get(type) ?? [])].forEach((listener) => listener(event));
    let act: (id: number) => void = () => { throw new Error('could not be cloned'); };
    const worker = {
      addEventListener: (type: string, listener: (event: unknown) => void) => listeners.set(type, (listeners.get(type) ?? new Set()).add(listener)),
      removeEventListener: (type: string, listener: (event: unknown) => void) => listeners.get(type)?.delete(listener),
      postMessage: ({ id }: { id: number }) => act(id)
    } as unknown as Worker;
    const left = (): number => [...listeners.values()].reduce((sum, { size }) => sum + size, 0);
    await expect(requestRockPack(recipe, { worker })).rejects.toThrow('could not be cloned');
    expect(left()).toBe(0);
    act = () => emit('messageerror', {});
    await expect(requestRockPack(recipe, { worker })).rejects.toThrow('could not be read');
    expect(left()).toBe(0);
    act = () => emit('error', { message: 'crashed' });
    await expect(requestRockPack(recipe, { worker })).rejects.toThrow('crashed');
    expect(left()).toBe(0);
    act = (id) => emit('message', { data: { id, pack: data } });
    expect(await requestRockPack(recipe, { worker })).toBe(data);
    expect(left()).toBe(0);
  });

  it('stops waiting when it is told to, and still stores what was being baked', async () => {
    const store = memoryStore();
    let answer = (): void => undefined;
    const listeners = new Map<string, (event: unknown) => void>();
    const worker = {
      addEventListener: (type: string, listener: (event: unknown) => void) => listeners.set(type, listener),
      removeEventListener: (type: string) => listeners.delete(type),
      postMessage: ({ id }: { id: number }) => { answer = () => listeners.get('message')?.({ data: { id, pack: data } }); }
    } as unknown as Worker;
    await expect(requestRockPack(recipe, { store, worker, signal: AbortSignal.abort() })).rejects.toMatchObject({ name: 'AbortError' });
    expect(listeners.size).toBe(0);
    const control = new AbortController();
    const asked = requestRockPack(recipe, { store, worker, signal: control.signal });
    await vi.waitFor(() => expect(listeners.size).toBe(3));
    control.abort();
    await expect(asked).rejects.toMatchObject({ name: 'AbortError' });
    answer();
    await vi.waitFor(() => expect(store.kept.size).toBe(1));
    expect(await requestRockPack(recipe, { store, signal: new AbortController().signal })).toBe(data);
  });

  it('refuses other files, and rocks it cannot hold', async () => {
    await expect(loadRockPack(new Uint8Array(64))).rejects.toThrow();
    await expect(bakeRockPack(createRockRecipe('blue-tunnel'))).rejects.toThrow('cannot be packed');
  });
});

describe('packed rocks on stage', () => {
  it('leaves none of the unpacked attributes in the shader', () => {
    const material = createRockMaterial(recipe, { packed: true });
    const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
    material.onBeforeCompile(shader as never, undefined as never);
    expect(shader.vertexShader).not.toMatch(/attribute float stone(?!Bluff)/);
    expect(shader.vertexShader).toContain('(transformed + stoneOrigin)');
    expect(shader.vertexShader).toContain('instanceMatrix');
    expect(shader.fragmentShader).not.toContain('normalMatrix * stoneTilt');
    expect(unpackVertexShader('modelMatrix modelViewMatrix')).toBe('stoneModel modelViewMatrix');
    expect(unpackFragmentShader('normalMatrix * stoneTilt')).toContain('vStoneRight');
    expect(material.customProgramCacheKey()).not.toBe(createRockMaterial(recipe).customProgramCacheKey());
  });

  it('changes levels at the measured distances', () => {
    const rock = createPackedRock(pack, new THREE.Material());
    expect(rock.levels.map(({ distance }) => distance)).toEqual(pack.levels.map(({ distance }) => distance));
  });

  it('sorts copies into levels and leaves out what is behind the camera', () => {
    const far = pack.levels[pack.levels.length - 1].distance * 3;
    const places = [[0, -3], [0, -far], [0, far]].map(([x, z]) => new THREE.Matrix4().makeTranslation(x, 0, z));
    const field = new RockField(pack, places, new THREE.Material());
    const camera = new THREE.PerspectiveCamera(50, 1, 0.1, far * 4);
    field.update(camera);
    const counts = field.children.map((mesh) => (mesh as THREE.InstancedMesh).count);
    expect(counts).toEqual([1, 0, 1]);
    camera.rotation.y = Math.PI;
    field.update(camera);
    expect(field.children.reduce((sum, mesh) => sum + (mesh as THREE.InstancedMesh).count, 0)).toBeLessThanOrEqual(2);
    field.dispose();
  });

  it('makes a node material for WebGPU from any look', () => {
    for (const preset of ['moss-blanket', 'snow-pass', 'canyon-wall', 'copper-outcrop', 'blue-ice-block', 'obsidian-field', 'moorland-tor', 'cracked-collection', 'glacier-field']) {
      const material = createRockNodeMaterial(createRockRecipe(preset));
      expect(material.colorNode).not.toBeNull();
      expect(material.normalNode).not.toBeNull();
      expect(material.metalnessNode).not.toBeNull();
    }
  });
});
