import type RAPIER from '@dimforge/rapier3d-compat';
import type * as THREE from 'three';
import { MINING_CONFIG } from '../config/miningConfig';

type Rapier = typeof RAPIER;

let loading: Promise<Rapier> | undefined;

/** The physics engine, fetched the first time somebody mines. */
export function loadPhysics(): Promise<Rapier> {
  loading ??= import('@dimforge/rapier3d-compat').then(async ({ default: rapier }) => {
    await rapier.init();
    return rapier;
  });
  return loading;
}

export interface BodyShape {
  /** Corners of a convex hull round the body's own centre. */
  readonly hull: Float32Array;
  readonly mass: number;
  readonly position: THREE.Vector3;
  readonly quaternion: THREE.Quaternion;
  readonly velocity: THREE.Vector3;
  readonly spin: THREE.Vector3;
  readonly stuck: boolean;
}

export interface Knock {
  readonly key: string;
  /** Speed lost, in metres per second. */
  readonly speed: number;
}

interface Body {
  readonly body: RAPIER.RigidBody;
  age: number;
  speed: number;
}

export interface Ground {
  heightAt(x: number, z: number): number;
  /** Half width of the square that is solid. */
  readonly reach: number;
}

/** Loose pieces on the ground of the stage. Nothing that is saved or counted depends on it. */
export class MinePhysics {
  private readonly world: RAPIER.World;
  private readonly bodies = new Map<string, Body>();
  private readonly fixed = new Map<string, RAPIER.Collider>();
  private left = 0;
  private knocks: Knock[] = [];

  public constructor(private readonly rapier: Rapier, private readonly ground: Ground) {
    const { gravity, step, cells } = MINING_CONFIG.physics;
    this.world = new rapier.World({ x: 0, y: -gravity, z: 0 });
    this.world.timestep = step;
    const side = cells + 1;
    const heights = new Float32Array(side * side);
    for (let column = 0; column < side; column += 1) {
      for (let row = 0; row < side; row += 1) {
        const [x, z] = [column, row].map((cell) => (cell / cells - 0.5) * 2 * ground.reach);
        heights[column * side + row] = ground.heightAt(x, z);
      }
    }
    this.world.createCollider(
      this.surface(rapier.ColliderDesc.heightfield(cells, cells, heights, { x: ground.reach * 2, y: 1, z: ground.reach * 2 }))
    );
  }

  private surface(shape: RAPIER.ColliderDesc): RAPIER.ColliderDesc {
    const { friction, restitution } = MINING_CONFIG.physics;
    return shape.setFriction(friction).setRestitution(restitution);
  }

  /** A rock that stands where it is, by its triangles in the world. */
  public addFixed(key: string, positions: Float32Array, indices: Uint32Array): void {
    this.fixed.set(key, this.world.createCollider(this.surface(this.rapier.ColliderDesc.trimesh(positions, indices))));
  }

  public add(key: string, { hull, mass, position, quaternion, velocity, spin, stuck }: BodyShape): boolean {
    const { shrink, linearDamping, angularDamping } = MINING_CONFIG.physics;
    const shape = this.rapier.ColliderDesc.convexHull(hull.map((value) => value * shrink));
    if (shape === null) {
      return false;
    }
    const kind = stuck ? this.rapier.RigidBodyDesc.fixed() : this.rapier.RigidBodyDesc.dynamic();
    const body = this.world.createRigidBody(
      kind
        .setTranslation(position.x, position.y, position.z)
        .setRotation(quaternion)
        .setLinvel(velocity.x, velocity.y, velocity.z)
        .setAngvel(spin)
        .setLinearDamping(linearDamping)
        .setAngularDamping(angularDamping)
    );
    this.world.createCollider(this.surface(shape).setMass(mass), body);
    this.bodies.set(key, { body, age: 0, speed: velocity.length() });
    return true;
  }

  public remove(key: string): void {
    const fixed = this.fixed.get(key);
    if (fixed !== undefined) {
      this.fixed.delete(key);
      this.world.removeCollider(fixed, true);
    }
    const found = this.bodies.get(key);
    if (found !== undefined) {
      this.bodies.delete(key);
      this.world.removeRigidBody(found.body);
    }
  }

  /** Knock a piece at a point; one that was stuck comes loose. */
  public push(key: string, velocity: THREE.Vector3, at: THREE.Vector3): void {
    const found = this.bodies.get(key);
    if (found === undefined) {
      return;
    }
    const { body } = found;
    if (body.isFixed()) {
      body.setBodyType(this.rapier.RigidBodyType.Dynamic, true);
      found.age = 0;
    }
    const mass = body.mass();
    body.applyImpulseAtPoint({ x: velocity.x * mass, y: velocity.y * mass, z: velocity.z * mass }, at, true);
  }

  public velocityOf(key: string, target: THREE.Vector3): THREE.Vector3 {
    const velocity = this.bodies.get(key)?.body.linvel();
    return velocity === undefined ? target.set(0, 0, 0) : target.set(velocity.x, velocity.y, velocity.z);
  }

  public pose(key: string, position: THREE.Vector3, quaternion: THREE.Quaternion): void {
    const body = this.bodies.get(key)?.body;
    if (body !== undefined) {
      const { x, y, z } = body.translation();
      position.set(x, y, z);
      quaternion.copy(body.rotation() as THREE.Quaternion);
    }
  }

  /** Wake what lay on something that has just gone. */
  public wakeAll(): void {
    this.bodies.forEach(({ body }) => body.wakeUp());
  }

  public get moving(): boolean {
    return [...this.bodies.values()].some(({ body }) => !body.isSleeping() && !body.isFixed());
  }

  /** Move on by some seconds; gives the knocks that pieces took on the way. */
  public advance(elapsed: number): readonly Knock[] {
    const { step, mostSteps } = MINING_CONFIG.physics;
    this.knocks = [];
    this.left = Math.min(this.left + elapsed, step * mostSteps);
    while (this.left >= step) {
      this.left -= step;
      this.world.step();
      this.settle(step);
    }
    return this.knocks;
  }

  private settle(step: number): void {
    const { calm, calmSpeed, knock } = MINING_CONFIG.physics;
    this.bodies.forEach((entry, key) => {
      const { body } = entry;
      if (body.isSleeping() || body.isFixed()) {
        return;
      }
      entry.age += step;
      const { x, y, z } = body.linvel();
      let speed = Math.hypot(x, y, z);
      if (entry.age < calm && speed > calmSpeed) {
        const slower = calmSpeed / speed;
        body.setLinvel({ x: x * slower, y: y * slower, z: z * slower }, true);
        speed = calmSpeed;
      }
      if (entry.age > 0.08 && entry.speed - speed > knock) {
        this.knocks.push({ key, speed: entry.speed - speed });
      }
      entry.speed = speed;
      this.keepOnGround(body);
    });
  }

  /** Put back what slipped through or left the solid ground. */
  private keepOnGround(body: RAPIER.RigidBody): void {
    const { x, y, z } = body.translation();
    const limit = this.ground.reach * 0.97;
    const [inX, inZ] = [Math.min(limit, Math.max(-limit, x)), Math.min(limit, Math.max(-limit, z))];
    const floor = this.ground.heightAt(inX, inZ);
    if (y < floor - 1.2 || inX !== x || inZ !== z) {
      body.setTranslation({ x: inX, y: Math.max(y, floor + 0.1), z: inZ }, true);
      body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    }
  }

  public dispose(): void {
    this.bodies.clear();
    this.fixed.clear();
    this.world.free();
  }
}
