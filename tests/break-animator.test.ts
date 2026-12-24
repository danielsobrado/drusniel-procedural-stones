import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { RUBBLE_CONFIG } from '../src/config/rubbleConfig';
import { generateRockScene } from '../src/library/index';
import { obstaclesNear } from '../src/library/three/obstacles';
import {
  breakSolid,
  createBallisticAnimator,
  DEFAULT_PHASES,
  type BreakAnimator,
  type BreakContact,
  type BreakStart,
  type Obstacle,
  type ObstacleShape,
  type Pose,
  type RockShard,
  type RunningBreak,
  type Solid
} from '../src/mining';
import { createRapierAnimator } from '../src/mining/physics';
import { inward, outward } from '../src/mining/poses';

const FRAME = 1 / 60;
const DEEP = 0.03;

const [part] = generateRockScene({ archetype: 'alpine-granite-block', seed: 3 }).parts;
const solidOf = (material: string): Solid => ({ mesh: part.mesh, material, seed: 3, generation: 0 });
const strike = { point: [0, part.mesh.metrics.height * 0.7, part.mesh.metrics.footprintRadius * 0.7], direction: [0, -0.4472, -0.8944], tool: 'pickaxe' } as const;
const broken = Object.fromEntries(['granite', 'sandstone', 'basalt'].map((material) => [material, breakSolid(solidOf(material), { strike })]));

function ground(heightAt: (x: number, z: number) => number = () => 0, half = 12, cells = 48): Obstacle {
  const heights = new Float32Array((cells + 1) ** 2);
  for (let column = 0; column <= cells; column += 1) {
    for (let row = 0; row <= cells; row += 1) {
      heights[column * (cells + 1) + row] = heightAt((column / cells - 0.5) * 2 * half, (row / cells - 0.5) * 2 * half);
    }
  }
  return { id: 'ground', shape: { kind: 'field', columns: cells, rows: cells, size: [half * 2, half * 2], heights } };
}

/** Run until all is at rest; gives the seconds that took and the contacts. */
function rest(running: RunningBreak, most = 9, each?: (time: number) => void): { readonly time: number; readonly contacts: BreakContact[] } {
  const contacts: BreakContact[] = [];
  let time = 0;
  while (time < most && !(running.settled && time > 0.2)) {
    each?.(time);
    contacts.push(...running.step(FRAME));
    time += FRAME;
  }
  return { time, contacts };
}

const start = (material = 'granite', more: Partial<BreakStart> = {}): BreakStart => ({ shards: broken[material], blow: { strike }, surroundings: [ground()], ...more });

/** Corners of the pieces as they lie, by piece. */
function corners(running: RunningBreak, shards: readonly RockShard[], name = ''): { readonly id: string; readonly points: (readonly [number, number, number])[] }[] {
  return shards.map((shard) => {
    const pose = running.pose(`${name}${shard.id}`)!;
    const { hull } = shard;
    return { id: shard.id, points: Array.from({ length: hull.length / 3 }, (_, at) => outward([hull[at * 3], hull[at * 3 + 1], hull[at * 3 + 2]], pose) as [number, number, number]) };
  });
}

const centres = (running: RunningBreak, shards: readonly RockShard[]) => shards.map(({ id }) => running.pose(id)!.position);

let rapier: BreakAnimator;
beforeAll(async () => {
  rapier = await createRapierAnimator();
});

describe('break under physics', () => {
  it.each(['granite', 'sandstone', 'basalt'])('starts in place, gains no energy and comes to rest: %s', (material) => {
    const running = rapier.begin(start(material)) as RunningBreak & { readonly energy: number };
    broken[material].forEach(({ id, center }) => {
      running.pose(id)!.position.forEach((value, axis) => expect(value).toBeCloseTo(center[axis], 4));
    });
    let least = running.energy;
    const first = Math.abs(least);
    const { time } = rest(running, 9, () => {
      expect(running.energy).toBeLessThan(least + Math.max(6, first * 0.006));
      least = Math.min(least, running.energy);
    });
    expect(time).toBeLessThan(8);
    for (const { points } of corners(running, broken[material])) {
      // Flying off, or sinking further than the foot of the rock was.
      const low = Math.min(...points.map(([, y]) => y));
      expect(low).toBeGreaterThan(-0.12);
      expect(low).toBeLessThan(part.mesh.metrics.height);
      expect(Math.hypot(points[0][0], points[0][2])).toBeLessThan(6);
    }
    const lie = centres(running, broken[material]);
    for (let frame = 0; frame < 120; frame += 1) {
      running.step(FRAME);
    }
    centres(running, broken[material]).flat().forEach((value, at) => expect(value).toBeCloseTo(lie.flat()[at], 2));
    running.dispose();
  });

  it('ends the same whenever it is done again, however long the frames are', () => {
    const ends = [FRAME, FRAME, 1 / 20].map((frame) => {
      const running = rapier.begin(start());
      for (let time = 0; time < 6 - 1e-9; time += frame) {
        running.step(frame);
      }
      const lie = centres(running, broken.granite);
      running.dispose();
      return lie;
    });
    expect(ends[1]).toEqual(ends[0]);
    ends[2].flat().forEach((value, at) => expect(value).toBeCloseTo(ends[0].flat()[at], 2));
  });

  it('moves small pieces and hardly stirs heavy ones', () => {
    const speeds = DEFAULT_PHASES.part(broken.granite, strike, DEFAULT_PHASES.contact('pickaxe', 'granite')).map((speed) => Math.hypot(...speed));
    const heaviest = broken.granite.reduce((best, { mass }, at) => (mass > broken.granite[best].mass ? at : best), 0);
    expect(speeds[heaviest]).toBeLessThan(1);
    expect(Math.max(...speeds)).toBeLessThanOrEqual(RUBBLE_CONFIG.break.fastest);
    expect(Math.max(...speeds)).toBeGreaterThan(speeds[heaviest] * 1.5);
  });

  it('holds pieces until they are loosened', () => {
    const running = rapier.begin(start('granite', { held: true, name: 'a:' }));
    rest(running, 0.5);
    expect(running.pose('a:0')!.position).toEqual([...broken.granite[0].center].map((value) => expect.closeTo(value, 5)));
    running.loosen({ name: 'a:' });
    running.step(0.1);
    expect(running.settled).toBe(false);
    running.dispose();
  });
});

describe('uneven ground', () => {
  const uneven = (x: number, z: number): number => 0.12 * Math.exp(-(((Math.hypot(x, z) - part.mesh.metrics.footprintRadius) / 0.6) ** 2)) + 0.06 * Math.sin(x * 3) * Math.cos(z * 2.3);

  it.each([
    ['sandstone-strata-block', 0, 'granite'],
    ['sandstone-strata-block', 0, 'sandstone'],
    ['alpine-scree-block', 5, 'granite'],
    ['alpine-granite-block', 3, 'limestone']
  ] as const)('keeps calm where a rock sits deep in a bank: %s %i as %s', (archetype, seed, material) => {
    const [{ mesh }] = generateRockScene({ archetype, seed }).parts;
    const { height, footprintRadius } = mesh.metrics;
    const own = { ...strike, point: [0.2, height * 0.7, footprintRadius * 0.7] as const };
    const shards = breakSolid({ mesh, material, seed: 3, generation: 0 }, { strike: own });
    const pose: Pose = { position: [0, -0.22, 0], rotation: [0, 0, 0, 1] };
    const running = rapier.begin({ shards, pose, held: true, name: 'a:', surroundings: [ground(uneven, 9, 96)] });
    // One comes loose early, as when a rock crumbles.
    running.loosen([`a:${shards[1].id}`]);
    rest(running, 1.5);
    running.loosen({ name: 'a:' }, { strike: own }, pose);
    let heights = shards.map(({ id }) => running.pose(`a:${id}`)!.position[1]);
    const { time } = rest(running, 9, () => {
      const next = shards.map(({ id }) => running.pose(`a:${id}`)!.position[1]);
      // Nothing is thrown up; a small piece may hop.
      next.forEach((y, at) => expect((y - heights[at]) / FRAME).toBeLessThan(shards[at].volume > 0.05 ? 2 : 4));
      heights = next;
    });
    expect(time).toBeLessThan(8.5);
    shards.forEach(({ id }) => {
      const [x, y, z] = running.pose(`a:${id}`)!.position;
      expect(y).toBeGreaterThan(uneven(x, z) - 0.25);
    });
    running.dispose();
  });
});

const height = part.mesh.metrics.height;
const reach = part.mesh.metrics.footprintRadius;

/** Depth of a point in a shape, by an engine-free measure. */
function depthIn(shape: ObstacleShape, pose: Pose, point: readonly [number, number, number]): number {
  const [x, y, z] = inward(point, pose);
  switch (shape.kind) {
    case 'box':
      return Math.min(shape.half[0] - Math.abs(x), shape.half[1] - Math.abs(y), shape.half[2] - Math.abs(z));
    case 'capsule':
      return shape.radius - Math.hypot(x, y - Math.min(shape.half, Math.max(-shape.half, y)), z);
    default:
      return 0;
  }
}

describe('surroundings', () => {
  const pushed = { strike: { ...strike, direction: [0, 0, -1] as const } };

  it('stops pieces at a wall', () => {
    const wall: Obstacle = { id: 'wall', shape: { kind: 'box', half: [4, 2, 0.1] }, pose: { position: [0, 2, -reach - 0.25], rotation: [0, 0, 0, 1] }, material: 'limestone' };
    const running = rapier.begin(start('granite', { blow: pushed, surroundings: [ground(), wall] }));
    const { contacts } = rest(running);
    expect(contacts.some(({ other, otherMaterial }) => other === 'wall' && otherMaterial === 'limestone')).toBe(true);
    for (const { points } of corners(running, broken.granite)) {
      expect(Math.max(...points.map((point) => depthIn(wall.shape, wall.pose!, point)))).toBeLessThan(DEEP);
      expect(points[0][2]).toBeGreaterThan(-reach - 0.25);
    }
    running.dispose();
  });

  it('lets pieces slide and roll down a slope, but not through it', () => {
    // Level at the foot, or some would roll on for good.
    const slope = (x: number): number => -Math.min(x, 3) * 0.55;
    const pose: Pose = { position: [0, 0.35, 0], rotation: [0, 0, 0, 1] };
    const running = rapier.begin(start('sandstone', { pose, surroundings: [ground((x) => slope(x))] }));
    rest(running);
    const moved = broken.sandstone.map(({ id, center }) => running.pose(id)!.position[0] - center[0]);
    expect(moved.reduce((sum, value) => sum + value, 0) / moved.length).toBeGreaterThan(0.25);
    for (const { points } of corners(running, broken.sandstone)) {
      expect(Math.min(...points.map(([x, y]) => (y - slope(x)) * 0.82))).toBeGreaterThan(-0.2);
    }
    running.dispose();
  });

  it('piles up against a neighbouring rock that already touches', () => {
    const shape: ObstacleShape = { kind: 'mesh', positions: part.mesh.positions, indices: part.mesh.indices };
    const pose: Pose = { position: [0, 0, -reach * 1.55], rotation: [0, 0, 0, 1] };
    const running = rapier.begin(start('granite', { blow: pushed, surroundings: [ground(), { id: 'neighbour', shape, pose }] })) as RunningBreak & { readonly energy: number };
    const { time } = rest(running, 9, (at) => {
      if (at < 0.3) {
        broken.granite.forEach(({ id }) => expect(running.pose(id)!.position[1]).toBeLessThan(height * 1.2));
      }
    });
    expect(time).toBeLessThan(8.5);
    const solid = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(part.mesh.positions, 3)), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
    solid.geometry.setIndex(new THREE.BufferAttribute(part.mesh.indices, 1));
    solid.position.set(...pose.position);
    solid.updateMatrixWorld();
    const ray = new THREE.Raycaster();
    // From a centre inside the rock, a ray up leaves it an odd number of times.
    for (const { id, center } of broken.granite) {
      const { position } = running.pose(id)!;
      ray.set(new THREE.Vector3(...position), new THREE.Vector3(0.01, 1, 0.02).normalize());
      const began = new THREE.Raycaster(new THREE.Vector3(...center), ray.ray.direction).intersectObject(solid).length % 2;
      expect(ray.intersectObject(solid).length % 2).toBeLessThanOrEqual(began);
    }
    running.dispose();
  });

  it('is pushed aside by a moving capsule', () => {
    const shape: ObstacleShape = { kind: 'capsule', half: 0.55, radius: 0.35 };
    const at = (time: number): Pose => ({ position: [-3 + Math.min(time, 3) * 2, 0.95, 0], rotation: [0, 0, 0, 1] });
    const running = rapier.begin(start('granite', { surroundings: [ground(), { id: 'player', shape, pose: at(0), motion: 'moving' }] }));
    let met = false;
    rest(running, 5, (time) => {
      running.place({ id: 'player', shape, pose: at(time), motion: 'moving' });
      met ||= time > 1.5;
    });
    expect(met).toBe(true);
    expect(running.pose('player')!.position[0]).toBeGreaterThan(2.5);
    for (const { points } of corners(running, broken.granite)) {
      expect(Math.max(...points.map((point) => depthIn(shape, at(5), point)))).toBeLessThan(DEEP * 2);
    }
    running.dispose();
  });

  it('pushes free things and tells where they are', () => {
    // On the side of the blow, which is where the joints dip and the blocks slide out.
    const barrel: Obstacle = { id: 'barrel', shape: { kind: 'box', half: [0.2, 0.3, 0.2] }, pose: { position: [0, 0.3, reach + 0.22], rotation: [0, 0, 0, 1] }, motion: 'free', mass: 12 };
    const running = rapier.begin(start('granite', { blow: pushed, surroundings: [ground(), barrel] }));
    rest(running);
    expect(running.pose('barrel')!.position[1]).toBeGreaterThan(0);
    const [x, , z] = running.pose('barrel')!.position;
    expect(Math.hypot(x, z - reach - 0.22)).toBeGreaterThan(0.01);
    running.dispose();
  });

  it('finds meshes and instances in a three.js scene, and shares their shapes', () => {
    const scene = new THREE.Group();
    const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.3, 2, 0.3), new THREE.MeshBasicMaterial(), 12);
    for (let index = 0; index < posts.count; index += 1) {
      posts.setMatrixAt(index, new THREE.Matrix4().makeTranslation(-3.3 + index * 0.6, 1, -reach - 0.3));
    }
    const far = new THREE.Mesh(new THREE.SphereGeometry(1));
    far.position.set(80, 0, 0);
    scene.add(posts, far);
    const near = obstaclesNear([scene], { center: new THREE.Vector3(), radius: 3 });
    expect(near.length).toBeGreaterThan(7);
    expect(near.length).toBeLessThan(13);
    expect(new Set(near.map(({ shape }) => shape)).size).toBe(1);
    const running = rapier.begin(start('granite', { blow: pushed, surroundings: [ground(), ...near] }));
    const { contacts } = rest(running);
    expect(contacts.some(({ other }) => other?.startsWith(posts.uuid))).toBe(true);
    const post: ObstacleShape = { kind: 'box', half: [0.15, 1, 0.15] };
    for (const { points } of corners(running, broken.granite)) {
      for (const { pose } of near) {
        expect(Math.max(...points.map((point) => depthIn(post, pose!, point)))).toBeLessThan(DEEP);
      }
    }
    running.dispose();
  });
});

describe('other animators', () => {
  it('takes single phases from the host', async () => {
    const still = await createRapierAnimator({ phases: { part: (shards) => shards.map(() => [0, 3, 0]) } });
    const running = still.begin(start());
    const before = centres(running, broken.granite);
    running.step(0.05);
    centres(running, broken.granite).forEach(([, y], at) => expect(y).toBeGreaterThan(before[at][1] - 0.001));
    running.dispose();
  });

  it('shares a world that the host steps', async () => {
    const { loadRapier } = await import('../src/mining/physics');
    const engine = await loadRapier();
    const world = new engine.World({ x: 0, y: -9.81, z: 0 });
    const animator = await createRapierAnimator({ rapier: engine, world });
    const running = animator.begin(start());
    const before = running.pose('0')!.position[1];
    running.step(1);
    expect(running.pose('0')!.position[1]).toBe(before);
    for (let index = 0; index < 60; index += 1) {
      world.step();
      running.step(world.timestep);
    }
    expect(running.pieces.some((id, at) => running.pose(id)!.position[1] < broken.granite[at].center[1] - 0.05)).toBe(true);
    running.dispose();
    expect(world.bodies.len()).toBe(0);
    world.free();
  });

  it('works without an engine', () => {
    const wall: Obstacle = { id: 'wall', shape: { kind: 'box', half: [4, 2, 0.1] }, pose: { position: [0, 2, -reach - 0.6], rotation: [0, 0, 0, 1] } };
    const running = createBallisticAnimator().begin(start('granite', { surroundings: [ground(), wall] }));
    const { time, contacts } = rest(running, 12);
    expect(time).toBeLessThan(11);
    expect(contacts.length).toBeGreaterThan(0);
    centres(running, broken.granite).forEach(([, y, z]) => {
      expect(y).toBeGreaterThan(0);
      expect(z).toBeGreaterThan(-reach - 0.6);
    });
    running.dispose();
  });
});
