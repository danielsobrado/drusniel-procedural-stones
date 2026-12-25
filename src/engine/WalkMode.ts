import * as THREE from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { WALK_CONFIG } from '../config/walkConfig';
import { CollisionWorld } from '../walk/CollisionWorld';
import type { WalkableCourse } from '../walk/CourseBuilder';
import { CoursePilot, type LegResult } from '../walk/CoursePilot';
import { WalkerBody, type WalkerInput, type WalkerSettings } from '../walk/WalkerBody';

const FRAME = 1 / 60;
const MAX_FRAME = 1 / 20;
const RUNNING_SPEED = 3.2;
const FADE = 0.16;
const TURN_RATE = 12;
const SINK_RATE = 9;
const EYE_HEIGHT = 1.1;
const MARKER_HEIGHT = 2.1;
const MARKER_RADIUS = 0.11;
const PASSED = '#2fbf71';
const FAILED = '#e5484d';
const COURSE_VIEW = new THREE.Vector3(-3.6, 3.4, -4.6);
const SCENE_VIEW = new THREE.Vector3(1.2, 3, 5.2);
/** Extra distance for tall, narrow windows. */
const NARROW_VIEW = 0.8;
const AIRBORNE_GRACE = 0.12;

export type WalkDriver = 'pilot' | 'player';

export interface WalkState {
  readonly driver: WalkDriver;
  readonly speed: number;
  readonly slope: number;
  readonly grounded: boolean;
  readonly height: number;
  readonly results: readonly LegResult[];
  readonly total: number;
  /** False while walking freely in a scene without platforms. */
  readonly hasCourse: boolean;
}

type ClipName = 'Idle' | 'Walking_A' | 'Running_A' | 'Jump_Idle';

/** A walker on the platform course, driven by a person or by the pilot. */
export class WalkMode {
  public readonly group = new THREE.Group();

  private readonly world: CollisionWorld;
  private readonly markers: readonly THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>[];
  private readonly markerGeometry = new THREE.SphereGeometry(MARKER_RADIUS, 16, 12);
  private readonly figure = new THREE.Group();
  private readonly held = { x: 0, z: 0, run: false };
  private readonly actions = new Map<ClipName, THREE.AnimationAction>();
  private readonly followed = new THREE.Vector3();
  /** Below this the walker has fallen out of the scene. */
  private readonly abyss: number;
  private body: WalkerBody;
  private pilot: CoursePilot | null = null;
  private results: readonly LegResult[] = [];
  private mixer: THREE.AnimationMixer | null = null;
  private clip: ClipName | null = null;
  private jumpQueued = false;
  private airborne = 0;
  /** How far the walker stands in the snow, in metres, now and in the end. */
  private sunk = 0;
  private sinking = 0;
  private disposed = false;
  /** Metres between the eye and the walker as drawn. */
  private reach = Infinity;

  public constructor(
    private readonly course: WalkableCourse,
    private readonly settings: WalkerSettings,
    private readonly camera: THREE.PerspectiveCamera,
    private readonly controls: OrbitControls,
    private readonly onChange: (state: WalkState) => void
  ) {
    this.world = new CollisionWorld(course.collision);
    course.collision.computeBoundingBox();
    this.abyss = Math.min(0, course.collision.boundingBox!.min.y) + WALK_CONFIG.walker.killDepth;
    this.body = new WalkerBody(this.world, settings);
    this.markers = course.platforms.map((built) => this.createMarker(built));
    this.group.add(this.figure);
    void this.loadFigure();
    this.restart();
    this.camera.position.copy(this.body.feet).add(
      (course.view ?? (course.platforms.length > 0 ? COURSE_VIEW : SCENE_VIEW))
        .clone()
        .multiplyScalar(1 + Math.max(0, 1 - camera.aspect) * NARROW_VIEW)
    );
    this.controls.target.copy(this.body.feet).setY(this.body.feet.y + EYE_HEIGHT);
    this.followed.copy(this.body.feet);
    this.turnToRoom();
  }

  /** Return the walker to the start under the player's control. */
  public restart(): void {
    this.pilot = null;
    this.body = new WalkerBody(this.world, this.settings);
    const { spawn } = this.course;
    this.body.teleport(spawn.x, spawn.y, spawn.z);
    this.report();
  }

  /** Let the pilot walk the course in real time. */
  public watch(): void {
    if (this.course.platforms.length === 0) {
      return;
    }
    this.body = new WalkerBody(this.world, this.settings);
    this.pilot = this.createPilot(this.body);
    this.showResults([]);
  }

  /** Run the whole course at once and keep only the verdict. */
  public analyse(): readonly LegResult[] {
    if (this.course.platforms.length === 0) {
      return [];
    }
    const pilot = this.createPilot(new WalkerBody(this.world, this.settings));
    while (!pilot.finished) {
      pilot.update(FRAME);
    }
    this.showResults(pilot.results);
    return pilot.results;
  }

  /** Camera-relative input from keys or the touch stick. */
  public steer(x: number, z: number, run: boolean): void {
    this.held.x = x;
    this.held.z = z;
    this.held.run = run;
    if (x !== 0 || z !== 0) {
      this.pilot = null;
    }
  }

  public jump(): void {
    this.pilot = null;
    this.jumpQueued = true;
  }

  /** Where the walker stands and how it moves. */
  public get walker(): Pick<WalkerBody, 'feet' | 'velocity' | 'grounded'> {
    return this.body;
  }

  /** Let the figure sink into soft ground. */
  public sinkBy(depth: number): void {
    this.sinking = depth;
  }

  public update(elapsed: number): void {
    const delta = Math.min(elapsed, MAX_FRAME);
    if (this.pilot !== null && !this.pilot.finished) {
      const known = this.pilot.results.length;
      this.pilot.update(delta);
      if (this.pilot.results.length !== known) {
        this.showResults(this.pilot.results);
      }
    } else {
      this.body.update(delta, this.playerInput());
      if (this.body.feet.y < this.abyss) {
        this.restart();
      }
    }
    this.jumpQueued = false;
    this.pose(delta);
    this.follow();
    this.report();
  }

  public dispose(): void {
    this.disposed = true;
    this.mixer?.stopAllAction();
    this.group.removeFromParent();
    this.markerGeometry.dispose();
    for (const marker of this.markers) {
      marker.material.dispose();
    }
    this.figure.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        object.geometry.dispose();
        (object.material as THREE.Material).dispose();
      }
    });
    this.course.collision.dispose();
  }

  private createPilot(body: WalkerBody): CoursePilot {
    return new CoursePilot(
      body,
      this.world,
      this.course.platforms.map(({ platform }) => platform)
    );
  }

  private createMarker({
    platform
  }: WalkableCourse['platforms'][number]): THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial> {
    const marker = new THREE.Mesh(
      this.markerGeometry,
      new THREE.MeshBasicMaterial({ toneMapped: false })
    );
    marker.position.set(platform.x, platform.top + MARKER_HEIGHT, platform.z);
    marker.visible = false;
    this.group.add(marker);
    return marker;
  }

  private showResults(results: readonly LegResult[]): void {
    this.results = [...results];
    for (const marker of this.markers) {
      marker.visible = false;
    }
    for (const { platform, passed } of results) {
      const marker = this.markers[platform.index];
      marker.visible = true;
      marker.material.color.set(passed ? PASSED : FAILED);
    }
    this.report();
  }

  private playerInput(): WalkerInput {
    const forward = this.camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize();
    const x = forward.x * this.held.z - forward.z * this.held.x;
    const z = forward.z * this.held.z + forward.x * this.held.x;
    const length = Math.max(1, Math.hypot(x, z));
    return { x: x / length, z: z / length, run: this.held.run, jump: this.jumpQueued };
  }

  private async loadFigure(): Promise<void> {
    try {
      const { scene, animations } = await new GLTFLoader().loadAsync(WALK_CONFIG.walker.model);
      if (this.disposed) {
        return;
      }
      scene.scale.setScalar(WALK_CONFIG.walker.modelScale);
      scene.traverse((object) => {
        object.castShadow = true;
        object.receiveShadow = true;
        object.frustumCulled = false;
      });
      this.figure.add(scene);
      this.mixer = new THREE.AnimationMixer(scene);
      for (const animation of animations) {
        this.actions.set(animation.name as ClipName, this.mixer.clipAction(animation));
      }
    } catch (error) {
      console.error('The walker model could not be loaded.', error);
    }
  }

  private pose(delta: number): void {
    const { feet, velocity, grounded } = this.body;
    this.sunk += (this.sinking - this.sunk) * Math.min(1, SINK_RATE * delta);
    this.figure.position.copy(feet);
    this.figure.position.y -= this.sunk;
    const speed = Math.hypot(velocity.x, velocity.z);
    if (speed > 0.2) {
      const wanted = Math.atan2(velocity.x, velocity.z);
      const turn = Math.atan2(
        Math.sin(wanted - this.figure.rotation.y),
        Math.cos(wanted - this.figure.rotation.y)
      );
      this.figure.rotation.y += turn * Math.min(1, TURN_RATE * delta);
    }
    this.airborne = grounded ? 0 : this.airborne + delta;
    const next: ClipName =
      this.airborne > AIRBORNE_GRACE
        ? 'Jump_Idle'
        : speed > RUNNING_SPEED
          ? 'Running_A'
          : speed > 0.2
            ? 'Walking_A'
            : 'Idle';
    if (next !== this.clip && this.actions.size > 0) {
      const previous = this.clip === null ? undefined : this.actions.get(this.clip);
      previous?.fadeOut(FADE);
      this.actions.get(next)?.reset().fadeIn(FADE).play();
      this.clip = next;
    }
    this.mixer?.update(delta);
  }

  /** Start where nothing stands between the camera and the walker, or as little as can be. */
  private turnToRoom(): void {
    const { target } = this.controls;
    const usual = this.camera.position.clone().sub(target);
    const far = usual.length();
    const { turns, clearance } = WALK_CONFIG.view;
    const tried = turns.map((degrees) => {
      const offset = usual.clone().applyAxisAngle(this.camera.up, THREE.MathUtils.degToRad(degrees));
      return { offset, room: this.world.sight(target, offset.clone().normalize(), far, clearance) };
    });
    const best = tried.find(({ room }) => room >= far * 0.95) ?? tried.reduce((most, one) => (one.room > most.room ? one : most));
    this.camera.position.copy(target).add(best.offset);
  }

  /** Bring an eye in front of whatever hides the walker from it: at once on the way in, gently on the way back. */
  public readonly keepInSight = (eye: THREE.Vector3, elapsed: number): void => {
    const { target } = this.controls;
    const way = eye.clone().sub(target);
    const far = way.length();
    if (far < 1e-4) {
      return;
    }
    way.divideScalar(far);
    const { clearance, release, hide } = WALK_CONFIG.view;
    const room = Math.max(clearance, this.world.sight(target, way, far, clearance));
    this.reach = room < this.reach ? room : this.reach + (room - this.reach) * Math.min(1, release * elapsed);
    eye.copy(target).addScaledVector(way, this.reach);
    this.figure.visible = this.reach > hide;
  };

  private follow(): void {
    const { feet } = this.body;
    const travel = feet.clone().sub(this.followed);
    this.followed.copy(feet);
    this.camera.position.add(travel);
    this.controls.target.add(travel);
  }

  private report(): void {
    const { velocity, slope, grounded, feet } = this.body;
    this.onChange({
      driver: this.pilot !== null && !this.pilot.finished ? 'pilot' : 'player',
      speed: Math.hypot(velocity.x, velocity.z),
      slope,
      grounded,
      height: feet.y,
      results: this.results,
      total: Math.max(0, this.course.platforms.length - 1),
      hasCourse: this.course.platforms.length > 0
    });
  }
}

