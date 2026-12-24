import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createDefaultProject, normalizeProject } from '../src/app/ProjectState';
import type { RockShard } from '../src/mining/MiningTypes';
import { colourSeen, createCloud, pickSplats, placeCloud, type SplatCloud } from '../src/splats';
import { MinedSplats } from '../src/splatting/MinedSplats';
import { surfaceOf } from '../src/splatting/makeSplats';
import type { SplatStage } from '../src/splatting/SplatStage';

const carried: SplatCloud[] = [];
vi.mock('../src/splatting/SplatStage', () => ({
  splatMesh: (cloud: SplatCloud) => {
    carried.push(cloud);
    return Object.assign(new THREE.Object3D(), { dispose: () => undefined });
  }
}));

describe('splats in a project', () => {
  it('starts with the shader and takes only sensible settings', () => {
    expect(createDefaultProject().splats).toMatchObject({ look: 'shader', count: 0, file: null });
    const { splats } = normalizeProject({ splats: { look: 'hybrid', count: 300000, inner: 9, fileSize: 'big', file: { name: '../secret', label: 'x' } } });
    expect(splats).toMatchObject({ look: 'hybrid', count: 300000, inner: 1, fileSize: 1, file: null });
    const file = { name: `splats-${'a'.repeat(20)}`, label: 'cave.ply' };
    expect(normalizeProject({ splats: { file, count: 7 } }).splats).toMatchObject({ file, count: 0 });
  });
});

describe('placing a file', () => {
  it('stands it on the ground, turns its shine along and crops it', () => {
    const cloud = createCloud(3, true);
    cloud.position.set([10, 5, 0, 12, 7, 0, 14, 5, 0]);
    cloud.scale.fill(0.1);
    cloud.rotation.set([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1]);
    cloud.sh1!.set([0.1, 0, 0, 0.2, 0, 0, 0.3, 0, 0]);
    const usual = { size: 2, turn: 90, tilt: 0, lift: 1, keep: [1, 1, 1] as const };
    const placed = placeCloud(cloud, usual);
    expect([...placed.position].map((value) => Math.round(value * 1e4) / 1e4 + 0)).toEqual([0, 1, 4, 0, 5, 0, 0, 1, -4]);
    expect(placed.scale[0]).toBeCloseTo(0.2);
    // Looking along x before the turn is looking along -z after it.
    expect(colourSeen(placed.color, placed.sh1!, [0, 0, -1])[0]).toBeCloseTo(colourSeen(cloud.color, cloud.sh1!, [1, 0, 0])[0], 5);
    expect(placeCloud(cloud, { ...usual, keep: [1, 0.5, 1] }).count).toBe(2);
  });
});

describe('mining takes splats along', () => {
  it('hides the skin that is cut off and gives it to the piece it lies on', () => {
    const material = new THREE.MeshBasicMaterial();
    const stones = [0, 5].map((x) => {
      const stone = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(new THREE.BoxGeometry(0.5, 0.5, 0.5), material);
      stone.position.x = x;
      return stone;
    });
    const group = new THREE.Group().add(...stones);
    group.updateMatrixWorld(true);
    const surface = surfaceOf(stones);
    expect(surface.index.length).toBe(72);
    const cloud = createCloud(24);
    for (let triangle = 0; triangle < 24; triangle += 1) {
      for (let axis = 0; axis < 3; axis += 1) {
        cloud.position[triangle * 3 + axis] = [0, 1, 2].reduce((sum, corner) => sum + surface.position[surface.index[triangle * 3 + corner] * 3 + axis], 0) / 3;
      }
      cloud.rotation[triangle * 4 + 3] = 1;
    }
    const hidden = new Set<number>();
    const stage = {
      isHidden: (splat: number) => hidden.has(splat),
      hideSplats: (splats: Iterable<number>, hide: boolean) => [...splats].forEach((splat) => (hide ? hidden.add(splat) : hidden.delete(splat)))
    } as unknown as SplatStage;
    const skin = new MinedSplats(stage, cloud, Uint32Array.from({ length: 24 }, (_, index) => index), stones);
    const [, far] = stones;
    const index = far.geometry.getIndex()!.array;
    skin.cut(far, index.slice(6));
    expect([...hidden]).toEqual([12, 13]);
    // The side that came off, as a piece whose own middle lies elsewhere.
    const position = far.geometry.getAttribute('position').array.slice(0, 12);
    const shard = { mesh: { positions: position.map((value, at) => value - (at % 3 === 0 ? 0.25 : 0)) }, fresh: new Float32Array(4), origin: [0.25, 0, 0] } as unknown as RockShard;
    skin.carry([{ shard, mesh: new THREE.Mesh() }], new THREE.Matrix4().makeTranslation(5, 0, 0));
    expect(carried.map(({ count }) => count)).toEqual([2]);
    expect(carried[0].position[0]).toBeCloseTo(0.25);
    skin.settle();
    skin.touch(stones[0], true);
    expect(hidden.size).toBe(14);
    skin.touch(far, false);
    expect(hidden.size).toBe(12);
    expect(pickSplats(cloud, [12]).position[0]).toBeCloseTo(5.25);
  });
});
