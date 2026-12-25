import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { generateStone, type StoneFormId } from '../src/library/index';
import { LAB_CONFIG } from '../src/config/labConfig';
import { WALK_CONFIG } from '../src/config/walkConfig';
import { CollisionWorld } from '../src/walk/CollisionWorld';
import { buildCourse } from '../src/walk/CourseBuilder';
import { CoursePilot } from '../src/walk/CoursePilot';
import { WalkerBody, type WalkerSettings } from '../src/walk/WalkerBody';

const FRAME = 1 / 60;
const defaults = Object.fromEntries(
  Object.entries(LAB_CONFIG.walk).map(([key, range]) => [key, range.default])
);
const settings: WalkerSettings = {
  ...WALK_CONFIG.walker,
  gravity: defaults.gravity,
  jumpHeight: defaults.jumpHeight,
  stepHeight: defaults.stepHeight,
  maxSlope: defaults.maxSlope
};
const idle = { x: 0, z: 0, run: false, jump: false };

function boxWorld(...boxes: readonly [number, number, number, number, number, number][]): CollisionWorld {
  const positions: number[] = [];
  for (const [width, height, depth, x, y, z] of boxes) {
    const box = new THREE.BoxGeometry(width, height, depth).toNonIndexed().translate(x, y, z);
    positions.push(...box.getAttribute('position').array);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  return new CollisionWorld(geometry);
}

function rampWorld(degrees: number): CollisionWorld {
  const geometry = new THREE.PlaneGeometry(40, 40).toNonIndexed().rotateX(-Math.PI / 2);
  geometry.rotateX(-THREE.MathUtils.degToRad(degrees));
  return new CollisionWorld(geometry);
}

function simulate(body: WalkerBody, seconds: number, input = idle): void {
  for (let time = 0; time < seconds; time += FRAME) {
    body.update(FRAME, input);
  }
}

describe('the view behind a walker', () => {
  it('ends in front of what stands in the way', () => {
    const world = boxWorld([1, 4, 1, 0, 0, 3]);
    const way = new THREE.Vector3(0, 0, 1);
    expect(world.sight(new THREE.Vector3(0, 0, 0), way, 5, 0.2)).toBeCloseTo(2.3, 5);
    expect(world.sight(new THREE.Vector3(0.6, 0, 0), way, 5, 0.2)).toBeCloseTo(2.3, 5);
    expect(world.sight(new THREE.Vector3(2, 0, 0), way, 5, 0.2)).toBe(5);
  });
});

describe('walker', () => {
  it('falls and rests on the floor', () => {
    const body = new WalkerBody(boxWorld([20, 1, 20, 0, -0.5, 0]), settings);
    body.teleport(0, 2, 0);
    simulate(body, 1.5);
    expect(body.grounded).toBe(true);
    expect(body.feet.y).toBeCloseTo(0, 2);
  });

  it('climbs a step below the limit and stops at one above it', () => {
    const heightAfterWalking = (step: number): number => {
      const body = new WalkerBody(
        boxWorld([20, 1, 20, 0, -0.5, 0], [6, step, 6, 0, step / 2, 5]),
        settings
      );
      body.teleport(0, 0.1, 0);
      simulate(body, 2, { ...idle, z: 1 });
      return body.feet.y;
    };
    expect(heightAfterWalking(0.3)).toBeCloseTo(0.3, 1);
    expect(heightAfterWalking(0.5)).toBeCloseTo(0, 1);
  });

  it('jumps to the configured height', () => {
    const body = new WalkerBody(boxWorld([20, 1, 20, 0, -0.5, 0]), settings);
    body.teleport(0, 0.05, 0);
    simulate(body, 0.3);
    let peak = 0;
    body.update(FRAME, { ...idle, jump: true });
    for (let time = 0; time < 1; time += FRAME) {
      body.update(FRAME, idle);
      peak = Math.max(peak, body.feet.y);
    }
    expect(peak).toBeGreaterThan(settings.jumpHeight * 0.93);
    expect(peak).toBeLessThan(settings.jumpHeight * 1.05);
  });

  it('walks up gentle slopes and not up steep ones', () => {
    const climb = (degrees: number): number => {
      const body = new WalkerBody(rampWorld(degrees), settings);
      body.teleport(0, 0.2, 0);
      simulate(body, 0.4);
      const start = body.feet.y;
      simulate(body, 1, { ...idle, z: 1 });
      return Math.abs(body.feet.y - start) * Math.sign(body.feet.y - start || 1);
    };
    const uphill = (degrees: number): number => Math.max(climb(degrees), climb(-degrees));
    expect(uphill(30)).toBeGreaterThan(0.8);
    expect(uphill(60)).toBeLessThan(0.3);
  });
});

describe('course', () => {
  const run = (archetype: StoneFormId, jumpHeight = settings.jumpHeight) => {
    const course = buildCourse((index) => generateStone({ archetype, seed: 5 + index }).mesh, {
      platformScale: 1,
      gapScale: 1,
      riseScale: 1,
      roughness: defaults.roughness,
      levels: 3,
      levelRise: 0.85
    });
    const world = new CollisionWorld(course.collision);
    const pilot = new CoursePilot(
      new WalkerBody(world, { ...settings, jumpHeight }),
      world,
      course.platforms.map(({ platform }) => platform)
    );
    for (let frame = 0; frame < 60 * 400 && !pilot.finished; frame += 1) {
      pilot.update(FRAME);
    }
    return pilot;
  };

  it.each(['boulder', 'slab', 'carved-boulder', 'carved-pile', 'alpine-granite-block', 'sandstone-strata-block'] as const)(
    'lets the pilot finish on %s platforms',
    (archetype) => {
      const pilot = run(archetype);
      expect(pilot.finished).toBe(true);
      const failed = pilot.results.filter((leg) => !leg.passed).map((leg) => leg.platform.label);
expect(failed.length).toBeLessThanOrEqual(3);
    }
  );

  it('fails the high step without a jump that reaches it', () => {
    const failed = run('slab', 0.2).results.filter((leg) => !leg.passed);
    expect(failed.some((leg) => leg.platform.section === 'steps')).toBe(true);
  });
});
