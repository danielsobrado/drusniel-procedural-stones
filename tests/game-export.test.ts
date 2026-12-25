import { MeshoptDecoder } from 'meshoptimizer';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { EXPORT_CONFIG } from '../src/config/exportConfig';
import { packGlb, parseGlb } from '../src/export/glb';
import { levelErrors, seenFrom, toleranceAt } from '../src/export/levelError';
import { exportLevels, type ExportLevel, type LevelExportOptions } from '../src/export/LevelExport';
import { measureGlb } from '../src/export/measureGlb';
import { optimiseGlb, type OptimiseOptions } from '../src/export/optimiseGlb';
import { writeGlb } from '../src/export/exporters';
import { walkableSurface } from '../src/export/walkableSurface';
import { createRockRecipe } from '../src/library/presets';
import { generateRockLevels } from '../src/library/rockScene';
import { createRockMeshes } from '../src/library/three/rockObject';

const PLAIN: OptimiseOptions = { mode: 'none', tolerances: [], lightCollision: false };
let levels: ExportLevel[];

beforeAll(() => {
  globalThis.FileReader ??= class {
    public result: ArrayBuffer | null = null;
    public onloadend: (() => void) | null = null;
    public readAsArrayBuffer(blob: Blob): void {
      void blob.arrayBuffer().then((buffer) => {
        this.result = buffer;
        this.onloadend?.();
      });
    }
  } as unknown as typeof FileReader;
  const recipe = createRockRecipe('cracked-collection', { cluster: { budget: 3, radius: 4, tiers: 2 } });
  const material = new THREE.MeshStandardMaterial();
  levels = generateRockLevels(recipe, [1, 0.5]).map((scene, index) => ({ detail: 1 / (index + 1), reach: index * 10, meshes: createRockMeshes(scene, material) }));
}, 60000);

const write = async (options: Partial<LevelExportOptions> = {}): Promise<Uint8Array<ArrayBuffer>> =>
  (await exportLevels(levels, { name: 'rocks', layout: 'together', collision: 'none', joined: true, ...options }))[0].data;

async function load(data: Uint8Array<ArrayBuffer>): Promise<THREE.Group> {
  const { scene } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(data.buffer, '');
  scene.updateMatrixWorld(true);
  return scene;
}

/** Middle of every triangle in the scene, in an order that does not depend on the file. */
function middles(root: THREE.Object3D): number[][] {
  const found: number[][] = [];
  root.traverse((node) => {
    if (node instanceof THREE.Mesh) {
      const geometry = node.geometry as THREE.BufferGeometry;
      const [position, index] = [geometry.getAttribute('position'), geometry.getIndex()!];
      const corner = new THREE.Vector3();
      for (let face = 0; face < index.count; face += 3) {
        const sum = new THREE.Vector3();
        [0, 1, 2].forEach((at) => sum.add(corner.fromBufferAttribute(position, index.getX(face + at)).applyMatrix4(node.matrixWorld)));
        found.push(sum.divideScalar(3).toArray());
      }
    }
  });
  return found.sort((a, b) => Math.round((a[0] - b[0]) * 50) || Math.round((a[1] - b[1]) * 50) || a[2] - b[2]);
}

describe('optimised models', () => {
  it('stay as they are when nothing is asked for', async () => {
    const data = await write();
    expect(await optimiseGlb(data, PLAIN)).toBe(data);
  });

  it.each(['quantised', 'compressed'] as const)('are smaller and in the same place: %s', async (mode) => {
    const data = await write({ joined: false, collision: 'mesh' });
    const small = await optimiseGlb(data, { ...PLAIN, mode });
    expect(small.length).toBeLessThan(data.length * (mode === 'compressed' ? 0.25 : 0.62));
    const [before, after] = [await load(data), await load(small)];
    const names = (root: THREE.Object3D): string[] => {
      const list: string[] = [];
      root.traverse(({ name }) => list.push(name));
      return list;
    };
    expect(names(after)).toEqual(names(before));
    const [box, moved] = [before, after].map((root) => new THREE.Box3().setFromObject(root, true));
    expect(moved.min.distanceTo(box.min)).toBeLessThan(EXPORT_CONFIG.grid);
    expect(moved.max.distanceTo(box.max)).toBeLessThan(EXPORT_CONFIG.grid);
    const [old, now] = [middles(before), middles(after)];
    expect(now).toHaveLength(old.length);
    const total = (list: number[][], axis: number): number => list.reduce((sum, place) => sum + place[axis], 0) / list.length;
    [0, 1, 2].forEach((axis) => expect(total(now, axis)).toBeCloseTo(total(old, axis), 3));
    const { json } = parseGlb(small);
    expect(json.nodes!.find(({ name }) => name === 'rocks_LOD0')).toHaveProperty('extensions.MSFT_lod');
    expect(json.extensionsRequired).toContain('KHR_mesh_quantization');
  });

  it('keep texture coordinates and colours', async () => {
    const geometry = new THREE.PlaneGeometry(4, 4, 30, 30);
    const uv = geometry.getAttribute('uv');
    for (let at = 0; at < uv.count; at += 1) {
      uv.setXY(at, geometry.getAttribute('position').getX(at) * 5, geometry.getAttribute('position').getY(at) * -3);
    }
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: uv.count * 3 }, (_, at) => (at % 7) / 7), 3));
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ vertexColors: true }));
    const data = new Uint8Array(await writeGlb([mesh]));
    const back = (await load(await optimiseGlb(data, { ...PLAIN, mode: 'compressed' }))).getObjectByProperty('isMesh', true) as THREE.Mesh;
    const place = new THREE.Vector3();
    const [position, coordinates] = [back.geometry.getAttribute('position'), back.geometry.getAttribute('uv')];
    for (let at = 0; at < position.count; at += 1) {
      place.fromBufferAttribute(position, at).applyMatrix4(back.matrixWorld);
      expect(coordinates.getX(at)).toBeCloseTo(place.x * 5, 2);
      expect(coordinates.getY(at)).toBeCloseTo(place.y * -3, 2);
    }
    expect(back.geometry.getAttribute('color').count).toBe(position.count);
  });

  it('store texture coordinates as whole numbers on one grid', async () => {
    const plane = (shift: number): THREE.Mesh => {
      const geometry = new THREE.PlaneGeometry(4, 4, 8, 8);
      const uv = geometry.getAttribute('uv');
      Array.from({ length: uv.count }, (_, at) => uv.setX(at, uv.getX(at) * 9 - shift));
      return new THREE.Mesh(geometry, material);
    };
    const material = new THREE.MeshStandardMaterial();
    const { json, bin } = parseGlb(new Uint8Array(await writeGlb([plane(5), plane(-12)])));
    json.materials = [{ normalTexture: { index: 0 } }];
    json.textures = [{}];
    const small = parseGlb(await optimiseGlb(packGlb({ json, bin }), { ...PLAIN, mode: 'quantised' }));
    const { offset, scale } = small.json.materials![0].normalTexture!.extensions!.KHR_texture_transform as Record<'offset' | 'scale', number[]>;
    const edges = small.json.meshes!.map(({ primitives: [{ attributes }] }) => {
      const { bufferView, count, componentType } = small.json.accessors![attributes.TEXCOORD_0];
      expect(componentType).toBe(5123);
      const { byteOffset = 0 } = small.json.bufferViews![bufferView!];
      const values = Array.from(new Uint16Array(small.bin.slice(byteOffset, byteOffset + count * 4).buffer)).filter((_, at) => at % 2 === 0).map((value) => (value / 65535) * scale[0] + offset[0]);
      return [Math.min(...values), Math.max(...values)];
    });
    edges.forEach(([low, high], at) => {
      expect(low).toBeCloseTo([-5, 12][at], 2);
      expect(high).toBeCloseTo([4, 21][at], 2);
    });
  });

  it('drop triangles only from what is seen, and thin out what is collided with', async () => {
    const data = await write({ collision: 'light' });
    const [before, half] = [measureGlb(data), measureGlb(await optimiseGlb(data, { ...PLAIN, tolerances: [0.04, 0.04], lightCollision: true }))];
    expect(half.levels.get(0)!.triangles).toBeLessThan(before.levels.get(0)!.triangles * 0.65);
    expect(half.collision.triangles).toBeLessThanOrEqual(EXPORT_CONFIG.collision.triangles * 1.05);
    expect(half.collision.triangles).toBeGreaterThan(50);
  });
});

describe('distances of levels', () => {
  it('follow from how far they are off', () => {
    const errors = levelErrors(levels);
    expect(errors[0]).toBe(0);
    expect(errors[1]).toBeGreaterThan(0.001);
    expect(errors[1]).toBeLessThan(0.5);
    expect(seenFrom(0.1)).toBeGreaterThan(40);
    expect(seenFrom(0.2)).toBeCloseTo(seenFrom(0.1) * 2, 5);
    expect(toleranceAt(0, 0.1)).toBe(0);
    expect(toleranceAt(0.01, 0.1)).toBeGreaterThan(0.01);
  });

  it('are written for engines that switch by distance', async () => {
    const { json } = parseGlb(await write({ distances: [0, 63] }));
    expect(json.nodes!.find(({ name }) => name === 'rocks_LOD0')).toHaveProperty('extras.lodDistances', [0, 63]);
    expect((await load(await optimiseGlb(await write({ distances: [0, 63] }), { ...PLAIN, mode: 'compressed' }))).getObjectByName('rocks_LOD0')!.userData.lodDistances).toEqual([0, 63]);
  });
});

describe('sizes', () => {
  it('add up to the file', async () => {
    const data = await optimiseGlb(await write({ collision: 'mesh' }), { ...PLAIN, mode: 'compressed' });
    const { file, levels: sizes, collision, textures } = measureGlb(data);
    expect(file).toBe(data.length);
    const parts = [...sizes.values(), collision].reduce((sum, { bytes }) => sum + bytes, textures.bytes);
    expect(parts).toBeGreaterThan(file * 0.9);
    expect(parts).toBeLessThanOrEqual(file);
    expect(sizes.get(1)!.triangles).toBeLessThan(sizes.get(0)!.triangles);
  });
});

describe('the walkable surface', () => {
  const block = (width: number, height: number, x: number, y: number): THREE.BufferGeometry => new THREE.BoxGeometry(width, height, 4).translate(x, y, 0);
  const solid = (...parts: THREE.BufferGeometry[]): THREE.BufferGeometry => {
    const positions = parts.flatMap((part) => [...part.toNonIndexed().getAttribute('position').array]);
    return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(positions, 3)).setIndex(Array.from({ length: positions.length / 3 }, (_, at) => at));
  };

  it('is the top of a block, without its sides', () => {
    const found = walkableSurface(solid(block(4, 2, 0, 1)), 46)!;
    expect(found.area).toBeCloseTo(16, 5);
    expect([...found.geometry.getAttribute('position').array].filter((_, at) => at % 3 === 1).every((y) => Math.abs(y - 2) < 1e-6)).toBe(true);
  });

  it('needs room above, some size and a gentle slope', () => {
    expect(walkableSurface(solid(block(4, 1, 0, 0.5), block(6, 1, 0, 2.2)), 46)!.area).toBeCloseTo(24, 5);
    expect(walkableSurface(solid(block(0.2, 1, 0, 0.5)), 46)).toBeUndefined();
    expect(walkableSurface(solid(block(4, 0.1, 0, 0).rotateZ(1)), 46)).toBeUndefined();
  });
});
