import type RAPIER from '@dimforge/rapier3d-compat';
import { MATERIAL_CONFIG } from '../../config/materialConfig';
import { RUBBLE_CONFIG } from '../../config/rubbleConfig';
import type { Blow, BreakAnimator, BreakContact, BreakStart, Obstacle, Pose, Rotation, RunningBreak } from '../BreakAnimator';
import { DEFAULT_PHASES, type BreakPhases } from '../BreakPhases';
import type { Point, RockShard } from '../MiningTypes';
import { covers, fieldHeight, regionAround, sized, trianglesWithin, type Region } from '../nearby';
import { hullCorners } from '../hullCorners';
import { between, inward, outward, STILL, turned } from '../poses';

export type Rapier = typeof RAPIER;

export interface RapierOptions {
  /** An engine that is already running; else it is fetched. */
  readonly rapier?: Rapier;
  /** A world to share. The host steps it; `step` then only tells what happened. */
  readonly world?: RAPIER.World;
  /** Steps of the break to replace. */
  readonly phases?: Partial<BreakPhases>;
  /** Metres per second squared, downwards. */
  readonly gravity?: number;
}

/** Contacts of overlapping hulls are cut away at most this often. */
const CUTS = 8;
const TOUCH = 0.001;
/** Metres below its start at which a piece counts as lost. */
const LOST = 60;
/** Metres per second at which a piece is brought up out of the ground, and the depth from which that takes too long. */
const RAISE = 0.6;
const SUNK = 0.3;

interface Item {
  readonly id: string;
  readonly body: RAPIER.RigidBody;
  colliders: readonly RAPIER.Collider[];
  /** From the hull that lets it lie among its neighbours to its whole one, and how far it has got. */
  growth?: { readonly from: Float32Array; readonly whole: Float32Array; share: number; wait: number };
  readonly material?: string;
  /** Pieces are listed; obstacles are not. */
  readonly shard?: RockShard;
  /** The space of the solid it came from, for blows on the whole. */
  readonly home: Pose;
  readonly name?: string;
  held: boolean;
  /** Seconds since it was let go. */
  age: number;
  velocity: RAPIER.Vector;
  /** Seconds for which it has hardly moved. */
  slow: number;
  /** A step ago, to give poses between two steps. */
  before: Pose;
}

interface Placed {
  readonly item: Item;
  readonly obstacle: Obstacle;
  /** Part of a mesh that is solid; absent when all of it is. */
  readonly region?: Region;
  /** Where the host wants a moving one to be. */
  goal?: Pose;
}

const vector = ([x, y, z]: Point): RAPIER.Vector => ({ x, y, z });
const quaternion = ([x, y, z, w]: Rotation): RAPIER.Rotation => ({ x, y, z, w });

function poseOf(body: RAPIER.RigidBody): Pose {
  const [{ x, y, z }, turn] = [body.translation(), body.rotation()];
  return { position: [x, y, z], rotation: [turn.x, turn.y, turn.z, turn.w] };
}

function breadthOf(shards: readonly RockShard[]): number {
  return Math.cbrt(shards.reduce((sum, { volume }) => sum + volume, 0));
}

/** A hull that has made room for what stands around it; pieces that would lose too much stay where they are. */
interface Fit {
  readonly corners: Float32Array;
  readonly stuck: boolean;
}

/** Bring the corners of a hull behind a plane; false when they all are. */
function cutBack(corners: Float32Array, [x, y, z]: Point, limit: number): boolean {
  let moved = false;
  for (let at = 0; at < corners.length; at += 3) {
    const over = corners[at] * x + corners[at + 1] * y + corners[at + 2] * z - limit;
    if (over > 0) {
      moved = true;
      corners[at] -= x * over;
      corners[at + 1] -= y * over;
      corners[at + 2] -= z * over;
    }
  }
  return moved;
}

/** Inertia about the axes of its space, as of an egg that fills the same box. */
function inertiaOf({ mass, mesh }: RockShard): RAPIER.Vector {
  const [x, y, z] = [0, 1, 2].map((axis) => {
    let [least, most] = [Infinity, -Infinity];
    for (let at = axis; at < mesh.positions.length; at += 3) {
      least = Math.min(least, mesh.positions[at]);
      most = Math.max(most, mesh.positions[at]);
    }
    return ((most - least) / 2) ** 2;
  });
  return { x: (mass / 5) * (y + z), y: (mass / 5) * (x + z), z: (mass / 5) * (x + y) };
}

/** Metres that a point lies below a height field; less than zero above it. */
function depthUnder({ shape, pose = STILL, scale = [1, 1, 1] }: Obstacle, point: Point): number {
  const [x, y, z] = inward(point, pose);
  return shape.kind === 'field' ? fieldHeight(shape, scale, x, z) - y : -Infinity;
}

const shrunk = (corners: Float32Array, share: number): Float32Array => corners.map((value) => value * share);

function join(a: Float32Array, b: Float32Array): Float32Array {
  const both = new Float32Array(a.length + b.length);
  both.set(a);
  both.set(b, a.length);
  return both;
}

class RapierBreak implements RunningBreak {
  private readonly items = new Map<string, Item>();
  private readonly placed = new Map<string, Placed>();
  private readonly byCollider = new Map<number, Item>();
  private readonly events: RAPIER.EventQueue;
  private left = 0;

  public constructor(
    private readonly rapier: Rapier,
    private readonly world: RAPIER.World,
    private readonly shared: boolean,
    private readonly phases: BreakPhases
  ) {
    this.events = new rapier.EventQueue(true);
  }

  public get pieces(): readonly string[] {
    return [...this.items.values()].filter(({ shard }) => shard !== undefined).map(({ id }) => id);
  }

  public get settled(): boolean {
    return [...this.items.values()].every(({ body }) => body.isFixed() || body.isKinematic() || body.isSleeping());
  }

  public add({ shards, pose = STILL, blow, name = '', held = false, surroundings = [] }: BreakStart): void {
    const { near, least } = RUBBLE_CONFIG.physics;
    if (shards.length > 0) {
      const centres = shards.flatMap(({ center }) => center);
      const region = regionAround(centres, pose, breadthOf(shards) / 2 + Math.max(least, near * breadthOf(shards)));
      surroundings.forEach((obstacle) => this.place(obstacle, region));
      // Meshes placed for an earlier break may end short of this one.
      for (const { obstacle, region: known } of [...this.placed.values()]) {
        if (known !== undefined && !covers(known, region)) {
          this.place(obstacle, region);
        }
      }
    } else {
      surroundings.forEach((obstacle) => this.place(obstacle));
    }
    // Surroundings first, as making room for them may push a corner into a neighbour.
    const fits = shards.map(({ mesh, center }) => this.fitted(hullCorners(mesh.positions), { position: outward(center, pose), rotation: pose.rotation }));
    this.apart(shards, fits.map(({ corners }) => corners));
    const added = shards.map((shard, index) => this.addPiece(shard, fits[index], pose, name));
    if (!held) {
      this.release(added, blow, pose);
    }
  }

  /**
   * Pieces fit each other, but their faces are rough, so plain hulls overlap and physics would throw
   * them apart. Cut each back to its own side.
   */
  private apart(shards: readonly RockShard[], hulls: readonly Float32Array[]): void {
    const { margin } = RUBBLE_CONFIG.physics;
    const still = quaternion(STILL.rotation);
    const shapes = hulls.map((hull) => new this.rapier.ConvexPolyhedron(hull));
    const boxes = shards.map(({ center }, index) => regionAround(hulls[index], { position: center, rotation: STILL.rotation }, 0));
    for (let first = 0; first < shards.length; first += 1) {
      for (let second = first + 1; second < shards.length; second += 1) {
        const [near, far] = [boxes[first], boxes[second]];
        if ([0, 1, 2].some((axis) => near.least[axis] >= far.most[axis] || near.most[axis] <= far.least[axis])) {
          continue;
        }
        const [a, b] = [shards[first].center, shards[second].center].map(vector);
        for (let cut = 0; cut < CUTS; cut += 1) {
          const contact = shapes[first].contactShape(a, still, shapes[second], b, still, 0);
          if (contact === null || contact.distance > -TOUCH) {
            break;
          }
          const { normal1, point1, point2 } = contact;
          const normal: Point = [normal1.x, normal1.y, normal1.z];
          const middle = [(point1.x + point2.x) / 2, (point1.y + point2.y) / 2, (point1.z + point2.z) / 2];
          const seam = middle.reduce((sum, value, axis) => sum + value * normal[axis], 0);
          const room = (center: RAPIER.Vector): number => seam - (center.x * normal[0] + center.y * normal[1] + center.z * normal[2]);
          cutBack(hulls[first], normal, room(a) - margin);
          cutBack(hulls[second], [-normal[0], -normal[1], -normal[2]], -room(b) - margin);
          shapes[first] = new this.rapier.ConvexPolyhedron(hulls[first]);
          shapes[second] = new this.rapier.ConvexPolyhedron(hulls[second]);
        }
      }
    }
  }

  private addPiece(shard: RockShard, { corners, stuck }: Fit, home: Pose, name: string): Item {
    const id = `${name}${shard.id}`;
    this.remove(id);
    const pose: Pose = { position: outward(shard.center, home), rotation: home.rotation };
    const { linearDamping, angularDamping } = this.phases.settle(shard.material);
    const { volume } = shard;
    const body = this.world.createRigidBody(
      // Held until it is let go; one that is stuck stays so until it is hit itself.
      this.rapier.RigidBodyDesc.fixed()
        .setTranslation(...pose.position)
        .setRotation(quaternion(pose.rotation))
        .setLinearDamping(linearDamping)
        .setAngularDamping(angularDamping)
        // Of the piece itself, whatever its hull is just now.
        .setAdditionalMassProperties(shard.mass, { x: 0, y: 0, z: 0 }, inertiaOf(shard), quaternion(STILL.rotation))
        .setCcdEnabled(volume < RUBBLE_CONFIG.physics.swift)
    );
    const shape =
      this.rapier.ColliderDesc.convexHull(corners) ??
      // Too thin for a hull.
      this.rapier.ColliderDesc.ball(Math.max(0.005, Math.cbrt(volume) * 0.4));
    const collider = this.world.createCollider(this.surfaced(shape, shard), body);
    body.recomputeMassPropertiesFromColliders();
    return this.know({ id, body, colliders: [collider], material: shard.material, shard, home, name, growth: stuck ? undefined : { from: corners, whole: hullCorners(shard.mesh.positions), share: 0, wait: 0 }, held: !stuck, age: 0, slow: 0, velocity: { x: 0, y: 0, z: 0 }, before: pose });
  }

  private surfaced(shape: RAPIER.ColliderDesc, { material, mass }: RockShard): RAPIER.ColliderDesc {
    const { friction, bounce } = this.phases.settle(material);
    return this.told(shape, mass).setDensity(0).setFriction(friction)
      // The smoother side decides, so that flour under a piece lets it slide on any ground.
      .setFrictionCombineRule(this.rapier.CoefficientCombineRule.Min).setRestitution(bounce);
  }

  /**
   * Let a piece that moves clear of its neighbours fill out, or its corners would sink in where it lands.
   * True when it did: what it can reach is only known again after a step, so one at a time.
   */
  private fillOut(item: Item): boolean {
    const { body, growth, shard } = item;
    const { grow, clear, crowd } = RUBBLE_CONFIG.physics;
    const { from, whole, share } = growth!;
    const [position, rotation] = [body.translation(), body.rotation()];
    for (const next of [1, Math.min(1, share + grow)]) {
      const corners = next === 1 ? whole : join(shrunk(whole, next), from);
      const shape = new this.rapier.ConvexPolyhedron(corners);
      let free = true;
      this.world.intersectionsWithShape(position, rotation, shape, (other) => {
        const obstacle = this.placed.get(this.byCollider.get(other.handle)?.id ?? '')?.obstacle;
        if (obstacle?.shape.kind === 'field') {
          const pose = poseOf(body);
          for (let at = 0; free && at < corners.length; at += 3) {
            free = depthUnder(obstacle, outward([corners[at], corners[at + 1], corners[at + 2]], pose)) < clear;
          }
        }
        const contact = other.contactShape(shape, position, rotation, 0);
        if (contact === null) {
          return (free &&= obstacle?.shape.kind === 'field');
        }
        // Only what stands still may be reached into; it eases the piece out, where pieces, held ones too,
        // would drive each other apart as soon as they are free.
        const loose = other.parent()?.isDynamic() === true || this.byCollider.get(other.handle)?.shard !== undefined;
        free &&= contact.distance > (loose ? -crowd : -clear);
        return free;
      }, undefined, undefined, undefined, body);
      const desc = free ? this.rapier.ColliderDesc.convexHull(corners) : null;
      if (desc !== null) {
        const collider = this.world.createCollider(this.surfaced(desc, shard!), body);
        item.colliders.forEach((old) => {
          this.byCollider.delete(old.handle);
          this.world.removeCollider(old, false);
        });
        body.recomputeMassPropertiesFromColliders();
        this.byCollider.set(collider.handle, item);
        item.colliders = [collider];
        growth!.share = next;
        item.growth = next === 1 ? undefined : growth;
        return true;
      }
    }
    return false;
  }

  private know(item: Item): Item {
    this.items.set(item.id, item);
    item.colliders.forEach(({ handle }) => this.byCollider.set(handle, item));
    return item;
  }

  /** Ask to be told of hard contacts. */
  private told(shape: RAPIER.ColliderDesc, mass: number): RAPIER.ColliderDesc {
    const { knock, step } = RUBBLE_CONFIG.physics;
    return shape.setActiveEvents(this.rapier.ActiveEvents.CONTACT_FORCE_EVENTS).setContactForceEventThreshold((mass * knock) / step);
  }

  /** Cut a hull back to where it touches what stands around it, or it would be thrown out. */
  private fitted(hull: Float32Array, pose: Pose): Fit {
    const corners = Float32Array.from(hull);
    const [position, rotation] = [vector(pose.position), quaternion(pose.rotation)];
    const heightOf = (points: Float32Array, axis: number): number => {
      let [least, most] = [Infinity, -Infinity];
      for (let at = axis; at < points.length; at += 3) {
        least = Math.min(least, points[at]);
        most = Math.max(most, points[at]);
      }
      return most - least;
    };
    for (const { item, obstacle } of this.placed.values()) {
      if (obstacle.motion === 'moving') {
        continue;
      }
      if (obstacle.shape.kind === 'field') {
        // Rooted in the ground.
        if (depthUnder(obstacle, pose.position) > 0) {
          return { corners: hull, stuck: true };
        }
        for (let at = 0; at < corners.length; at += 3) {
          const [x, y, z] = outward([corners[at], corners[at + 1], corners[at + 2]], pose);
          const under = depthUnder(obstacle, [x, y, z]) + TOUCH;
          if (under > 0) {
            corners.set(inward([x, y + under, z], pose), at);
          }
        }
      }
      for (const collider of item.colliders) {
        for (let cut = 0; cut < CUTS; cut += 1) {
          const shape = new this.rapier.ConvexPolyhedron(corners);
          const contact = collider.contactShape(shape, position, rotation, 0);
          if (contact === null || contact.distance > -TOUCH) {
            break;
          }
          // The outside of the obstacle, in the space of the piece.
          const { normal1, point1 } = contact;
          const normal = inward([normal1.x, normal1.y, normal1.z], { position: [0, 0, 0], rotation: pose.rotation });
          const limit = inward([point1.x, point1.y, point1.z], pose).reduce((sum, value, axis) => sum + value * normal[axis], 0) + TOUCH;
          if (!cutBack(corners, [-normal[0], -normal[1], -normal[2]], -limit)) {
            break;
          }
        }
      }
    }
    const left = Math.min(...[0, 1, 2].map((axis) => heightOf(corners, axis) / Math.max(heightOf(hull, axis), 1e-6)));
    return left < 1 - RUBBLE_CONFIG.physics.stuck ? { corners: hull, stuck: true } : { corners, stuck: false };
  }

  public loosen(ids: readonly string[] | { readonly name: string }, blow?: Blow, pose?: Pose): void {
    const chosen = 'name' in ids ? [...this.items.values()].filter(({ name }) => name === ids.name) : ids.flatMap((id) => this.items.get(id) ?? []);
    this.release(chosen.filter(({ held, shard }) => held && shard !== undefined), blow, pose ?? chosen[0]?.home ?? STILL);
  }

  private release(chosen: readonly Item[], blow: Blow | undefined, pose: Pose): void {
    const shards = chosen.map(({ shard }) => shard!);
    chosen.forEach(({ colliders, shard }) =>
      colliders.forEach((collider) => collider.setFriction(this.phases.settle(shard!.material).friction * RUBBLE_CONFIG.flour.friction))
    );
    const speeds = blow === undefined || shards.length === 0
      ? undefined
      : this.phases.part(shards, blow.strike, blow.impact ?? this.phases.contact(blow.strike.tool, shards[0].material));
    chosen.forEach((item, index) => {
      if (!item.held) {
        return;
      }
      item.held = false;
      item.body.setBodyType(this.rapier.RigidBodyType.Dynamic, true);
      const speed = speeds?.[index];
      if (speed !== undefined) {
        item.body.setLinvel(vector(turned(speed, pose.rotation)), true);
      }
      item.velocity = item.body.linvel();
    });
    // What lay on them has nothing below it any more.
    this.items.forEach(({ body }) => body.isDynamic() && body.wakeUp());
  }

  public strike(id: string, { strike, impact }: Blow): void {
    const item = this.items.get(id);
    if (item === undefined || item.body.isKinematic()) {
      return;
    }
    const { body, material } = item;
    if (body.isFixed()) {
      if (item.shard === undefined || item.held) {
        return;
      }
      body.setBodyType(this.rapier.RigidBodyType.Dynamic, true);
    }
    const pose = poseOf(body);
    const { momentum } = impact ?? this.phases.contact(strike.tool, material ?? Object.keys(MATERIAL_CONFIG.materials)[0]);
    const { fastest, momentum: weight } = RUBBLE_CONFIG.break;
    const push = Math.min(momentum * weight * 0.12, body.mass() * fastest);
    const way = turned(strike.direction, pose.rotation);
    body.applyImpulseAtPoint(vector([way[0] * push, way[1] * push, way[2] * push]), vector(outward(strike.point, pose)), true);
    item.velocity = body.linvel();
  }

  public place(obstacle: Obstacle, region?: Region): void {
    const known = this.placed.get(obstacle.id);
    const { shape, pose = STILL, motion = 'static', scale } = obstacle;
    const same =
      known !== undefined && known.obstacle.shape === shape && (known.obstacle.motion ?? 'static') === motion &&
      String(known.obstacle.scale) === String(scale) && (known.region === undefined || region === undefined || covers(known.region, region));
    if (same && motion !== 'static') {
      if (motion === 'moving') {
        known.goal = pose;
      }
      return;
    }
    if (same && known.obstacle.pose === obstacle.pose) {
      return;
    }
    this.remove(obstacle.id);
    const cut = shape.kind === 'mesh' && motion === 'static' && region !== undefined && (shape.indices ?? shape.positions).length / 3 > RUBBLE_CONFIG.physics.coarse;
    const colliders = this.shapesOf(obstacle, cut ? region : undefined);
    const { RigidBodyDesc } = this.rapier;
    const kind = motion === 'free' ? RigidBodyDesc.dynamic() : motion === 'moving' ? RigidBodyDesc.kinematicPositionBased() : RigidBodyDesc.fixed();
    const { linearDamping, angularDamping, friction, bounce } = this.settlingOf(obstacle.material);
    const body = this.world.createRigidBody(
      kind.setTranslation(...pose.position).setRotation(quaternion(pose.rotation)).setLinearDamping(linearDamping).setAngularDamping(angularDamping)
    );
    const mass = obstacle.mass ?? 100;
    const made = colliders.map((desc) => {
      const surfaced = desc.setFriction(friction).setRestitution(bounce);
      return this.world.createCollider(motion === 'free' ? this.told(surfaced, mass).setMass(mass / colliders.length) : surfaced, body);
    });
    const item = this.know({ id: obstacle.id, body, colliders: made, material: obstacle.material, home: pose, held: false, age: 0, slow: 0, velocity: { x: 0, y: 0, z: 0 }, before: pose });
    this.placed.set(obstacle.id, { item, obstacle, ...(cut && { region }) });
  }

  private settlingOf(material: string | undefined): ReturnType<BreakPhases['settle']> {
    const { friction, bounce } = RUBBLE_CONFIG.physics;
    const { linear, angular } = RUBBLE_CONFIG.damping;
    return material === undefined ? { friction, bounce, linearDamping: linear, angularDamping: angular } : this.phases.settle(material);
  }

  private shapesOf({ shape, scale = [1, 1, 1], motion, pose }: Obstacle, region?: Region): RAPIER.ColliderDesc[] {
    const { ColliderDesc, HeightFieldFlags, TriMeshFlags } = this.rapier;
    const [x, y, z] = scale.map(Math.abs);
    switch (shape.kind) {
      case 'box':
        return [ColliderDesc.cuboid(shape.half[0] * x, shape.half[1] * y, shape.half[2] * z)];
      case 'sphere':
        return [ColliderDesc.ball(shape.radius * Math.max(x, y, z))];
      case 'capsule':
        return [ColliderDesc.capsule(shape.half * y, shape.radius * Math.max(x, z))];
      case 'field':
        return [ColliderDesc.heightfield(shape.rows, shape.columns, shape.heights, { x: shape.size[0] * x, y, z: shape.size[1] * z }, HeightFieldFlags.FIX_INTERNAL_EDGES)];
      case 'hull':
      case 'mesh': {
        if (shape.kind === 'hull' || motion === 'free') {
          const hull = ColliderDesc.convexHull(hullCorners(sized(shape.kind === 'hull' ? shape.points : shape.positions, scale)));
          return hull === null ? [] : [hull];
        }
        const { positions, indices } = trianglesWithin(shape, { pose, scale }, region);
        return indices.length === 0 ? [] : [ColliderDesc.trimesh(positions, indices, TriMeshFlags.FIX_INTERNAL_EDGES)];
      }
    }
  }

  public remove(id: string): void {
    const item = this.items.get(id);
    if (item !== undefined) {
      item.colliders.forEach(({ handle }) => this.byCollider.delete(handle));
      this.world.removeRigidBody(item.body);
      this.items.delete(id);
      this.placed.delete(id);
      this.items.forEach(({ body }) => body.isDynamic() && body.wakeUp());
    }
  }

  public pose(id: string): Pose | undefined {
    const item = this.items.get(id);
    if (item === undefined) {
      return undefined;
    }
    return this.shared ? poseOf(item.body) : between(item.before, poseOf(item.body), this.left / RUBBLE_CONFIG.physics.step);
  }

  public step(seconds: number): readonly BreakContact[] {
    const { step, most } = RUBBLE_CONFIG.physics;
    const contacts: BreakContact[] = [];
    if (this.shared) {
      this.follow(contacts);
      return contacts;
    }
    this.left = Math.min(this.left + seconds, step * most);
    const count = Math.floor(this.left / step + 1e-6);
    const goals = [...this.placed.values()].flatMap(({ item, goal }) => (goal === undefined ? [] : [{ item, goal, from: poseOf(item.body) }]));
    for (let index = 1; index <= count; index += 1) {
      this.left = Math.max(0, this.left - step);
      for (const { item, goal, from } of goals) {
        const { position, rotation } = between(from, goal, index / count);
        item.body.setNextKinematicTranslation(vector(position));
        item.body.setNextKinematicRotation(quaternion(rotation));
      }
      this.items.forEach((item) => {
        item.before = item.body.isSleeping() ? item.before : poseOf(item.body);
      });
      this.world.step(this.events);
      this.follow(contacts);
    }
    return contacts;
  }

  /** Tell of the knocks of a step, and look after what has gone astray. */
  private follow(contacts: BreakContact[]): void {
    const { step, knock } = RUBBLE_CONFIG.physics;
    const seconds = this.shared ? this.world.timestep : step;
    this.events.drainContactForceEvents((event) => {
      const [first, second] = [event.collider1(), event.collider2()].map((handle) => ({ handle, item: this.byCollider.get(handle) }));
      const own = first.item?.body.isDynamic() ? first : second;
      const other = own === first ? second : first;
      if (own.item === undefined) {
        return;
      }
      const [a, b] = [own.item.velocity, other.item?.velocity ?? { x: 0, y: 0, z: 0 }];
      const speed = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
      // Something that merely lies under a weight is pressed as hard, but not hit.
      if (speed < knock) {
        return;
      }
      let point: Point | undefined;
      const [one, two] = [own, other].map(({ handle }) => this.world.getCollider(handle));
      if (one !== null && two !== null) {
        this.world.contactPair(one, two, (manifold) => {
          const spot = manifold.numSolverContacts() > 0 ? manifold.solverContactPoint(0) : null;
          point ??= spot === null ? undefined : [spot.x, spot.y, spot.z];
        });
      }
      contacts.push({
        id: own.item.id,
        other: other.item?.id,
        point: point ?? poseOf(own.item.body).position,
        speed,
        impulse: event.totalForceMagnitude() * seconds,
        material: own.item.material,
        otherMaterial: other.item?.material
      });
    });
    let grown = false;
    this.items.forEach((item) => {
      const { body } = item;
      if (body.isFixed()) {
        return;
      }
      if (item.shard !== undefined) {
        this.hold(item, seconds);
      }
      item.velocity = body.linvel();
      if (body.isSleeping()) {
        item.before = poseOf(body);
      } else if (body.translation().y < item.home.position[1] - LOST) {
        body.setBodyType(this.rapier.RigidBodyType.Fixed, false);
      } else if (item.shard !== undefined) {
        this.raise(item, seconds);
        this.slip(item, seconds);
        this.grind(item, seconds);
        if (!grown && item.growth !== undefined && item.age < RUBBLE_CONFIG.physics.settling && item.slow < RUBBLE_CONFIG.physics.grind.wait && (item.growth.wait -= 1) <= 0) {
          item.growth.wait = 5;
          grown = this.fillOut(item);
        }
      }
    });
    // Only all at once, as a sleeping body is no support for one that moves.
    const awake = [...this.items.values()].filter(({ body }) => body.isDynamic() && !body.isSleeping());
    if (awake.length > 0 && awake.every(({ slow }) => slow > RUBBLE_CONFIG.physics.grind.sleep)) {
      awake.forEach(({ body }) => body.sleep());
    }
  }

  /** Ground is a thin sheet to the engine: bring back what was pressed through it. */
  private raise({ body }: Item, seconds: number): void {
    const { x, y, z } = body.translation();
    for (const { obstacle } of this.placed.values()) {
      const under = obstacle.shape.kind === 'field' ? depthUnder(obstacle, [x, y, z]) : 0;
      if (under > TOUCH * 20) {
        // Eased out, as a jump would throw up whatever lies on it; only what has sunk away for good is fetched.
        const { x: along, y: down, z: across } = body.linvel();
        body.setTranslation({ x, y: y + (under > SUNK ? under : Math.min(under, RAISE * seconds)), z }, true);
        body.setLinvel({ x: along * 0.9, y: Math.max(0, down), z: across * 0.9 }, true);
      }
    }
  }

  /** Hulls that press into each other must not toss up more weight than a falling neighbour could. */
  private hold({ body, shard, before }: Item, seconds: number): void {
    const { x, y, z } = body.linvel();
    const most = RUBBLE_CONFIG.physics.hop / Math.cbrt(shard!.volume);
    if (y > most) {
      body.setLinvel({ x, y: most, z }, false);
    }
    const place = body.translation();
    const highest = before.position[1] + most * seconds;
    if (!this.shared && place.y > highest) {
      body.setTranslation({ x: place.x, y: highest, z: place.z }, false);
    }
  }

  /** Friction comes back as the flour between the pieces is spent. */
  private slip(item: Item, seconds: number): void {
    const { friction, time } = RUBBLE_CONFIG.flour;
    const before = item.age;
    item.age += seconds;
    if (before < time) {
      const share = friction + (1 - friction) * Math.min(1, item.age / time) ** 2;
      item.colliders.forEach((collider) => collider.setFriction(this.phases.settle(item.shard!.material).friction * share));
    }
  }

  /** Bring a piece to rest that only creeps and trembles among the others. */
  private grind(item: Item, seconds: number): void {
    const { speed: usual, wait, damping, tire } = RUBBLE_CONFIG.physics.grind;
    // The longer it goes on, the less it takes.
    const tired = Math.max(1, item.age / tire);
    const speed = usual * tired;
    const { body, shard, velocity: { x, y, z } } = item;
    const spin = body.angvel();
    const pace = Math.hypot(x, y, z) + Math.hypot(spin.x, spin.y, spin.z) * Math.cbrt(shard!.volume) * 0.5;
    const before = item.slow;
    // A tremble does not start the wait again, a real fall does.
    item.slow = pace < speed ? before + seconds : pace < speed * 3 ? Math.max(0, before - seconds) : 0;
    if (item.slow > wait || before > wait) {
      const { linearDamping, angularDamping } = this.phases.settle(shard!.material);
      const share = Math.min(1, Math.max(0, item.slow - wait));
      body.setLinearDamping(linearDamping + damping * share * tired);
      body.setAngularDamping(angularDamping + damping * share * tired);
    }
  }

  /** Energy of all pieces, in joules above zero height. */
  public get energy(): number {
    const { gravity } = this.world;
    return [...this.items.values()].reduce((sum, { body, shard }) => {
      if (shard === undefined || !body.isDynamic()) {
        return sum;
      }
      const [{ x, y, z }, spin, inertia] = [body.linvel(), body.angvel(), body.principalInertia()];
      const local = inward(inward([spin.x, spin.y, spin.z], { position: [0, 0, 0], rotation: poseOf(body).rotation }), {
        position: [0, 0, 0],
        rotation: (({ x: a, y: b, z: c, w }) => [a, b, c, w] as Rotation)(body.principalInertiaLocalFrame())
      });
      const turning = inertia.x * local[0] ** 2 + inertia.y * local[1] ** 2 + inertia.z * local[2] ** 2;
      return sum + 0.5 * body.mass() * (x * x + y * y + z * z) + 0.5 * turning - body.mass() * gravity.y * body.worldCom().y;
    }, 0);
  }

  public dispose(): void {
    if (this.shared) {
      this.items.forEach(({ body }) => this.world.removeRigidBody(body));
    } else {
      this.world.free();
    }
    this.items.clear();
    this.placed.clear();
    this.byCollider.clear();
    this.events.free();
  }
}

let loading: Promise<Rapier> | undefined;

/** The engine, fetched and started once. */
export function loadRapier(): Promise<Rapier> {
  loading ??= import('@dimforge/rapier3d-compat').then(async (module) => {
    await module.default.init();
    return module.default;
  });
  loading.catch(() => {
    loading = undefined;
  });
  return loading;
}

/** Rigid bodies under real physics: the default way for rock to fall apart. */
export async function createRapierAnimator({ rapier, world, phases, gravity = RUBBLE_CONFIG.physics.gravity }: RapierOptions = {}): Promise<BreakAnimator> {
  const engine = rapier ?? (await loadRapier());
  return {
    begin(start: BreakStart): RunningBreak {
      let own = world;
      if (own === undefined) {
        own = new engine.World({ x: 0, y: -gravity, z: 0 });
        own.timestep = RUBBLE_CONFIG.physics.step;
        own.numSolverIterations = RUBBLE_CONFIG.physics.solver;
        own.integrationParameters.contact_natural_frequency = RUBBLE_CONFIG.physics.stiffness;
      }
      const running = new RapierBreak(engine, own, world !== undefined, { ...DEFAULT_PHASES, ...phases });
      running.add(start);
      return running;
    }
  };
}
