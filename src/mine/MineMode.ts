import * as THREE from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { ConvexGeometry } from 'three/examples/jsm/geometries/ConvexGeometry.js';
import { MATERIAL_CONFIG } from '../config/materialConfig';
import { MINING_CONFIG, miningLook, type MiningBudget } from '../config/miningConfig';
import type { RockBuilder } from '../library/three/RockBuilder';
import type { CrackField } from '../mining/crackField';
import type { RockShard, Strike } from '../mining/MiningTypes';
import { meshVolume, strikeRock } from '../mining/strikeRock';
import type { StoneMaterial } from '../world/stones/StoneGrowthShader';
import type { BrokenRock } from './MineExport';
import { counted, MineLedger, pieceKey, rockOf } from './MineLedger';
import { MineMaterial } from './MineMaterial';
import { MineParticles, type Spray } from './MineParticles';
import { loadPhysics, MinePhysics } from './MinePhysics';
import type { MineSettings } from './MineSettings';
import type { MineSound } from './MineSound';
import { MineTool } from './MineTool';
import { PieceFeed } from './PieceFeed';
import { hullCorners, solidFromStage, stageGeometry, type RockLook } from './StageSolid';

const MOST_ELAPSED = 0.05;
const ORIGIN = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
/** Knocks heard in one frame. */
const MOST_KNOCKS = 3;
const TOOL_STAYS = 0.7;
const KICK_FADE = 14;
const HINT_EVERY = 1.6;

/** What the panel shows. */
export interface MineView {
  readonly tally: ReturnType<typeof counted>;
  /** Name of what was hit last, and how far gone it is. */
  readonly target: string;
  readonly progress: number;
  readonly pieces: number;
  readonly pickups: number;
}

export interface MineStage {
  readonly scene: THREE.Scene;
  readonly renderer: THREE.WebGLRenderer;
  readonly camera: THREE.PerspectiveCamera;
  readonly controls: OrbitControls;
  readonly canvas: HTMLCanvasElement;
  readonly stones: readonly THREE.Mesh[];
  /** Other meshes that go wherever a stone goes, such as its outline. */
  shadowsOf(stone: THREE.Mesh): readonly THREE.Object3D[];
  /** Moss that grows on the stones, placed in the stage's own space. */
  readonly growth: THREE.Group;
  heightAt(x: number, z: number): number;
  readonly radius: number;
  readonly budget: MiningBudget;
  createMaterial(): StoneMaterial;
  /** Pixels a tap may wander. */
  readonly travel: number;
  readonly calm: boolean;
}

export interface MineReports {
  onView(view: MineView): void;
  onSay(message: string): void;
  /** Whether anything moves, so that the stage has to be drawn all the time. */
  onBusy(busy: boolean): void;
}

interface Rock extends BrokenRock {
  readonly key: string;
  readonly source: THREE.Mesh;
  readonly home: THREE.Matrix4;
  look: RockLook;
  readonly box: THREE.Box3;
  readonly breadth: number;
  readonly cliff: boolean;
}

/** A rock or a piece that has been touched. */
interface Chunk {
  readonly key: string;
  readonly rock: Rock;
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  /** Centre of mass in the rock's space, and in the world with the way it has turned. */
  readonly origin: THREE.Vector3;
  readonly position: THREE.Vector3;
  readonly quaternion: THREE.Quaternion;
  material: MineMaterial;
  readonly ownsMaterial: boolean;
  readonly volume: number;
  readonly pickup: boolean;
  /** Pieces and cracks on their way from the worker. */
  feed: PieceFeed | null;
  loose: boolean;
  reach: number;
  waiting: Strike | null;
  hull: THREE.LineSegments | null;
  readonly shard?: RockShard;
  readonly born: number;
}

interface Hit {
  readonly key: string;
  /** In the space of the solid, around its own centre. */
  readonly point: THREE.Vector3;
  readonly normal: THREE.Vector3;
  readonly way: THREE.Vector3;
}

interface Press {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly at: number;
}

interface Flight {
  readonly chunk: Chunk;
  readonly from: THREE.Vector3;
  readonly wait: number;
  age: number;
}

/** Mining on the stage: blows, cracks, pieces that fall, and pickups. The project is left as it is. */
export class MineMode {
  public readonly group = new THREE.Group();
  private readonly rocks = new Map<string, Rock>();
  private readonly chunks = new Map<string, Chunk>();
  private readonly particles: MineParticles;
  private readonly tool = new MineTool();
  private readonly raycaster = new THREE.Raycaster();
  private readonly listeners = new AbortController();
  private readonly hullLine = new THREE.LineBasicMaterial({ color: 0x7fdcff, transparent: true, opacity: 0.85, depthTest: false });
  private readonly materials = new Set<MineMaterial>();
  private readonly shorn: { readonly attribute: THREE.BufferAttribute; readonly kept: Float32Array }[] = [];
  private ledger = new MineLedger();
  private physics: MinePhysics | null = null;
  private solidQueue: Rock[] = [];
  private flights: Flight[] = [];
  private press: Press | null = null;
  private holding = false;
  private pointer = new THREE.Vector2();
  private blow: { hit: Hit; time: number; landed: boolean; readonly tool: string } | null = null;
  private next: Hit | null = null;
  private toolLeft = 0;
  private biting = 0;
  private steadyTime = 0;
  private stop = 0;
  private readonly kick = new THREE.Vector3();
  private readonly kicked = new THREE.Vector3();
  private exploded = 0;
  private clock = 0;
  private lastHint = -HINT_EVERY;
  private lastTarget: string | null = null;
  private row = 0;
  private busy = true;
  private warm = 2;
  private disposed = false;

  public constructor(
    private readonly stage: MineStage,
    private settings: MineSettings,
    private readonly builder: RockBuilder,
    private readonly sound: MineSound,
    private readonly reports: MineReports
  ) {
    this.group.name = 'mining';
    this.group.matrixAutoUpdate = false;
    stage.stones.forEach((source, index) => this.survey(source, String(index)));
    this.particles = new MineParticles(stage.budget, (x, z) => stage.heightAt(x, z));
    this.particles.light(stage.scene);
    this.tool.choose(settings.tool);
    stage.scene.add(this.group, this.particles.group, this.tool.group);
    this.bindPointer();
    this.prepare();
    this.report();
  }

  /** Compile what the first blow needs, and fetch the physics. */
  private prepare(): void {
    const { scene, camera, renderer } = this.stage;
    const [first] = this.rocks.values();
    if (first !== undefined) {
      const { solid, look } = solidFromStage(first.source, this.settings.material, 0);
      const crumb = { ...solid, mesh: { ...solid.mesh, indices: solid.mesh.indices.slice(0, 3) } };
      const material = this.newMaterial(first);
      const probe = new THREE.Mesh(stageGeometry(crumb, look), material.material);
      const group = new THREE.Group();
      group.add(probe);
      void renderer
        .compileAsync(group, camera, scene)
        .catch((error: unknown) => console.error('Mining could not be compiled ahead of time.', error))
        .finally(() => probe.geometry.dispose());
    }
    this.startPhysics();
  }

  private startPhysics(): void {
    const { reach, leastReach } = MINING_CONFIG.physics;
    void loadPhysics()
      .then((rapier) => {
        if (this.disposed || this.physics !== null) {
          return;
        }
        this.physics = new MinePhysics(rapier, {
          heightAt: (x, z) => this.stage.heightAt(x, z),
          reach: Math.max(leastReach, this.stage.radius * reach)
        });
        this.solidQueue = [...this.rocks.values()];
        this.wake();
      })
      .catch((error: unknown) => {
        console.error(error);
        this.reports.onSay('The physics could not be loaded, so rocks will crack but not fall apart.');
      });
  }

  private survey(source: THREE.Mesh, key: string): void {
    source.updateWorldMatrix(true, false);
    const [position, quaternion, scale] = [new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3()];
    source.matrixWorld.decompose(position, quaternion, scale);
    const box = new THREE.Box3().setFromObject(source);
    const size = box.getSize(new THREE.Vector3());
    const breadth = Math.max(size.x, size.y, size.z);
    const triangles = (source.geometry.getIndex()?.count ?? source.geometry.getAttribute('position').count) / 3;
    const { largest } = MINING_CONFIG;
    this.rocks.set(key, {
      key, source, position, quaternion, box, breadth,
      home: new THREE.Matrix4().compose(position, quaternion, new THREE.Vector3(1, 1, 1)),
      look: { constants: {}, skin: [0.5, 0.5, 0.5] },
      cliff: breadth > largest.size || triangles > largest.triangles
    });
  }

  /** Whether the stage is a cliff, and whether loose stones lie at its foot. */
  public get scene(): { readonly cliffs: boolean; readonly stones: number } {
    const rocks = [...this.rocks.values()];
    return { cliffs: rocks.some(({ cliff }) => cliff), stones: rocks.filter(({ cliff }) => !cliff).length };
  }

  /** Tried out by the scripted run. */
  public get counts(): { readonly chunks: number; readonly pieces: number; readonly pickups: number; readonly ready: boolean; readonly waiting: boolean } {
    const chunks = [...this.chunks.values()];
    return {
      chunks: chunks.length,
      pieces: chunks.filter(({ shard }) => shard !== undefined).length,
      pickups: chunks.filter(({ pickup }) => pickup).length,
      ready: this.physics !== null && this.solidQueue.length === 0,
      waiting: chunks.some(({ waiting }) => waiting !== null)
    };
  }

  public get log(): MineLedger {
    return this.ledger;
  }

  public get broken(): ReadonlyMap<string, BrokenRock> {
    return this.rocks;
  }

  public apply(settings: MineSettings): void {
    const before = this.settings;
    this.settings = settings;
    if (before.tool !== settings.tool) {
      this.finishBlow();
      this.tool.choose(settings.tool);
    }
    if (before.material !== settings.material || before.seed !== settings.seed) {
      this.reset();
    }
    if (before.hulls !== settings.hulls) {
      this.chunks.forEach((chunk) => this.showHull(chunk));
    }
    this.wake();
  }

  private newMaterial(rock: Rock): MineMaterial {
    const material = new MineMaterial(this.stage.createMaterial(), rock.home, this.settings.material);
    this.materials.add(material);
    return material;
  }

  // Aiming and hitting

  private bindPointer(): void {
    const { canvas, controls, travel } = this.stage;
    const { signal } = this.listeners;
    canvas.addEventListener('pointerdown', (event) => {
      this.sound.wake();
      this.aimAt(event);
      const single = event.isPrimary && event.button === 0;
      if (!single) {
        this.release();
      }
      this.press = single ? { id: event.pointerId, x: event.clientX, y: event.clientY, at: this.clock } : null;
      this.wake();
    }, { signal });
    canvas.addEventListener('pointermove', (event) => {
      const { press } = this;
      if (press === null || press.id === event.pointerId) {
        this.aimAt(event);
      }
      if (press !== null && !this.holding && press.id === event.pointerId && Math.hypot(event.clientX - press.x, event.clientY - press.y) > travel) {
        this.press = null;
      }
    }, { signal });
    canvas.addEventListener('pointerup', (event) => {
      if (this.press?.id === event.pointerId && !this.holding) {
        this.aimAt(event);
        this.strikeAtPointer();
      }
      this.release();
    }, { signal });
    canvas.addEventListener('pointercancel', () => this.release(), { signal });
    window.addEventListener('blur', () => this.release(), { signal });
    signal.addEventListener('abort', () => {
      controls.enabled = true;
    });
  }

  private aimAt({ clientX, clientY }: PointerEvent): void {
    const bounds = this.stage.canvas.getBoundingClientRect();
    this.pointer.set(((clientX - bounds.left) / bounds.width) * 2 - 1, 1 - ((clientY - bounds.top) / bounds.height) * 2);
  }

  private release(): void {
    this.press = null;
    this.next = null;
    if (this.holding) {
      this.holding = false;
      this.stage.controls.enabled = true;
      this.sound.stop();
    }
  }

  /** What lies under the pointer, or under a point of the screen from -1 to 1. */
  private look(at: THREE.Vector2 = this.pointer): Hit | null {
    this.raycaster.setFromCamera(at, this.stage.camera);
    const whole = [...this.rocks.values()].filter(({ source }) => source.visible).map(({ source }) => source);
    const loose = [...this.chunks.values()].filter(({ mesh }) => mesh.visible);
    const [found] = this.raycaster.intersectObjects([...whole, ...loose.map(({ mesh }) => mesh)], false);
    if (found === undefined || found.face == null) {
      return null;
    }
    const chunk = loose.find(({ mesh }) => mesh === found.object);
    const rock = chunk?.rock ?? [...this.rocks.values()].find(({ source }) => source === found.object)!;
    const { position, quaternion } = chunk ?? rock;
    const back = quaternion.clone().invert();
    return {
      key: chunk?.key ?? rock.key,
      point: found.point.clone().sub(position).applyQuaternion(back),
      normal: found.face.normal.clone().transformDirection(found.object.matrixWorld).applyQuaternion(back),
      way: this.raycaster.ray.direction.clone().applyQuaternion(back)
    };
  }

  private strikeAtPointer(): void {
    const hit = this.look();
    if (hit !== null) {
      this.hit(hit);
    }
  }

  /** Strike what is in the middle of the view, or nearest to it; for the keyboard. */
  public strikeAhead(): void {
    this.sound.wake();
    for (const reach of [0, 0.12, 0.25, 0.4, 0.6]) {
      for (let turn = 0; turn < (reach === 0 ? 1 : 8); turn += 1) {
        const hit = this.look(new THREE.Vector2(Math.cos(turn * 0.785) * reach, Math.sin(turn * 0.785) * reach));
        if (hit !== null && !this.chunks.get(hit.key)?.pickup) {
          this.hit(hit);
          return;
        }
      }
    }
    this.reports.onSay('Nothing to strike in the middle of the view.');
  }

  private hit(hit: Hit): void {
    this.wake();
    if (this.chunks.get(hit.key)?.pickup) {
      this.collect(hit.key);
      return;
    }
    if (this.rocks.get(hit.key)?.cliff) {
      this.hint('Cliffs come next. The loose stones at the foot can be mined.');
      return;
    }
    if (this.blow !== null && this.blow.tool === this.settings.tool) {
      this.next = hit;
      return;
    }
    this.begin(hit);
  }

  private begin(hit: Hit): void {
    const chunk = this.chunkAt(hit.key);
    if (chunk === null) {
      return;
    }
    const { tool } = this.settings;
    this.blow = { hit, time: -MINING_CONFIG.tools[tool].windup, landed: false, tool };
    this.toolLeft = TOOL_STAYS;
    this.next = null;
    // The pieces depend on the first blow alone, so there is time until it lands.
    this.foresee(chunk, this.strikeOf(hit));
  }

  private strikeOf({ point, way }: Hit): Strike {
    return { point: point.toArray(), direction: way.clone().normalize().toArray(), tool: this.settings.tool };
  }

  private foresee(chunk: Chunk, strike: Strike): void {
    const entry = this.ledger.entry(chunk.key);
    if (entry === undefined || chunk.feed !== null) {
      return;
    }
    const { damage, glanced } = strikeRock(entry.solid, entry.damage, strike, []);
    if (!glanced) {
      chunk.feed = new PieceFeed(this.builder, entry.solid, chunk.rock.look);
      chunk.feed.ask(damage);
    }
  }

  /** The chunk behind a key; a whole rock becomes one when it is first touched. */
  private chunkAt(key: string): Chunk | null {
    const known = this.chunks.get(key);
    if (known !== undefined) {
      return known;
    }
    const rock = this.rocks.get(key);
    if (rock === undefined || rock.cliff || !rock.source.visible) {
      return null;
    }
    const { solid, look } = solidFromStage(rock.source, this.settings.material, (this.settings.seed * 7919 + Number(key) * 104729 + 17) >>> 0);
    rock.look = look;
    this.ledger.add(key, solid);
    const chunk = this.place({
      key, rock,
      geometry: stageGeometry(solid, look),
      material: this.newMaterial(rock),
      ownsMaterial: true,
      origin: new THREE.Vector3(),
      position: rock.position.clone(),
      quaternion: rock.quaternion.clone(),
      volume: meshVolume(solid.mesh),
      pickup: false
    });
    this.hide(rock, true);
    return chunk;
  }

  private hide(rock: Rock, hidden: boolean): void {
    for (const object of [rock.source, ...this.stage.shadowsOf(rock.source)]) {
      object.visible = !hidden;
    }
  }

  private place({ geometry, ...rest }: Omit<Chunk, 'mesh' | 'feed' | 'loose' | 'reach' | 'waiting' | 'hull' | 'born'> & { readonly geometry: THREE.BufferGeometry }): Chunk {
    const mesh = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(geometry, rest.material.material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    const chunk: Chunk = { ...rest, mesh, feed: null, loose: false, reach: 0, waiting: null, hull: null, born: this.clock };
    this.chunks.set(chunk.key, chunk);
    this.group.add(mesh);
    this.pose(chunk);
    this.showHull(chunk);
    return chunk;
  }

  private pose({ mesh, position, quaternion, origin, hull }: Chunk, scale = 1): void {
    mesh.matrix.makeRotationFromQuaternion(quaternion).scale(new THREE.Vector3(scale, scale, scale)).setPosition(position);
    if (hull !== null) {
      hull.matrix.copy(mesh.matrix);
      hull.matrixWorldNeedsUpdate = true;
    }
    mesh.matrix.multiply(new THREE.Matrix4().makeTranslation(-origin.x, -origin.y, -origin.z));
    mesh.matrixWorldNeedsUpdate = true;
  }

  private land(hit: Hit, tool: string): void {
    const chunk = this.chunks.get(hit.key);
    const entry = this.ledger.entry(hit.key);
    if (chunk === undefined || entry === undefined || chunk.waiting !== null) {
      return;
    }
    const feel = MINING_CONFIG.tools[tool];
    const strike = this.strikeOf(hit);
    const point = this.toWorld(chunk, hit.point);
    const normal = hit.normal.clone().applyQuaternion(chunk.quaternion);
    const way = hit.way.clone().applyQuaternion(chunk.quaternion).normalize();
    const material = MATERIAL_CONFIG.materials[entry.solid.material];
    this.lastTarget = chunk.key;
    if (MATERIAL_CONFIG.tools[tool].tier < material.tier) {
      this.glance(point, normal, way);
      this.hint(`${MATERIAL_CONFIG.tools[tool].label} is too weak for ${material.label.toLowerCase()}.`);
      return;
    }
    this.foresee(chunk, strike);
    this.blowEffects(chunk, tool, point, normal, way);
    const inRock = hit.point.clone().add(chunk.origin);
    if (tool === 'beam') {
      chunk.material.heat(inRock, 1);
    }
    chunk.material.mark(inRock, tool === 'beam' ? -feel.mark : feel.mark);
    if (this.ledger.breaks(chunk.key, strike) && !(chunk.feed?.ready && this.physics !== null)) {
      // The blow has landed; the rock gives way as soon as its pieces are there.
      chunk.waiting = strike;
    } else {
      this.settle(chunk, strike);
    }
  }

  private settle(chunk: Chunk, strike: Strike): void {
    const before = this.ledger.progress(chunk.key);
    const result = this.ledger.strike(chunk.key, strike, chunk.feed?.shards);
    chunk.waiting = null;
    if (result === undefined) {
      return;
    }
    if (result.shards !== undefined) {
      this.shatter(chunk, result.shards, strike);
      return;
    }
    const share = this.ledger.progress(chunk.key);
    if (Math.floor(share * 6) > Math.floor(before * 6)) {
      this.sound.crack(this.settings.material, share, this.panOf(chunk.position));
      chunk.feed?.ask(result.damage);
    }
    chunk.reach = Math.min(1.05, 0.1 + share * MINING_CONFIG.cracks.lead);
    this.report();
  }

  private toWorld({ position, quaternion }: Chunk, point: THREE.Vector3): THREE.Vector3 {
    return point.clone().applyQuaternion(quaternion).add(position);
  }

  private panOf(point: THREE.Vector3): number {
    return point.clone().project(this.stage.camera).x * 0.7;
  }

  // Effects

  private blowEffects(chunk: Chunk, tool: string, point: THREE.Vector3, normal: THREE.Vector3, way: THREE.Vector3): void {
    const feel = MINING_CONFIG.tools[tool];
    const { push } = MATERIAL_CONFIG.tools[tool];
    const look = miningLook(this.settings.material);
    const share = this.ledger.progress(chunk.key);
    const spray: Spray = { at: point, out: normal, speed: 2.1, spread: 0.75 };
    this.particles.chip(feel.chips, spray, look.fresh, 0.009, 0.02);
    this.particles.dust(feel.dust * look.dust, { ...spray, speed: 0.9 }, look.dustColor, { size: 0.16, hang: 1.1, alpha: 0.34, scatter: 0.03 });
    this.particles.spark(feel.sparks * look.spark, { ...spray, speed: 4.2, spread: 0.9 });
    if (feel.kind === 'swing') {
      this.sound.blow(tool, this.settings.material, share, this.panOf(point));
    }
    this.knock(way, feel.kick, feel.stop);
    if (chunk.loose) {
      this.physics?.push(chunk.key, way.clone().multiplyScalar(push * (feel.kind === 'steady' ? 0.05 : 0.35) * Math.min(1, 0.1 / chunk.volume)), point);
    }
  }

  private glance(point: THREE.Vector3, normal: THREE.Vector3, way: THREE.Vector3): void {
    const off = way.clone().reflect(normal).normalize();
    this.particles.spark(22, { at: point, out: off, speed: 5.5, spread: 0.45 });
    this.particles.dust(1, { at: point, out: off, speed: 0.6, spread: 0.5 }, miningLook(this.settings.material).dustColor, { size: 0.09, hang: 0.6, alpha: 0.2, scatter: 0.01 });
    this.sound.glance(this.panOf(point));
    this.knock(off, 0.006, 0);
  }

  /** Throw the camera a little, and hold everything still for a moment. */
  private knock(way: THREE.Vector3, kick: number, stop: number): void {
    if (!this.stage.calm) {
      const distance = this.stage.camera.position.distanceTo(this.stage.controls.target);
      this.kick.addScaledVector(way, kick * Math.min(3, distance * 0.4));
      this.kick.y -= kick * 0.5;
      this.stop = Math.max(this.stop, stop);
    }
  }

  private hint(message: string): void {
    if (this.clock - this.lastHint > HINT_EVERY) {
      this.lastHint = this.clock;
      this.reports.onSay(message);
    }
  }

  // Breaking

  private shatter(chunk: Chunk, shards: readonly RockShard[], strike: Strike): void {
    const { rock } = chunk;
    const { material, tool } = this.settings;
    const look = miningLook(material);
    const cfg = MINING_CONFIG.break;
    const built = chunk.feed?.take() ?? [];
    const point = this.toWorld(chunk, new THREE.Vector3(...strike.point));
    const way = new THREE.Vector3(...strike.direction).applyQuaternion(chunk.quaternion).normalize();
    const drift = this.physics?.velocityOf(chunk.key, new THREE.Vector3()) ?? new THREE.Vector3();
    const breadth = Math.cbrt(chunk.volume);
    this.drop(chunk);
    this.physics?.remove(chunk.key);
    if (chunk.shard === undefined) {
      this.shear(rock);
    }
    chunk.material.setCracks(0, 1, false);
    const plain = chunk.material;
    const glowing = shards.some(({ pickup }) => pickup) ? this.newMaterial(rock).copyMarks(plain) : plain;
    const push = MATERIAL_CONFIG.tools[tool].push * cfg.burst;
    shards.forEach((shard, index) => {
      const center = new THREE.Vector3(...shard.center);
      const away = center.clone().sub(new THREE.Vector3(...strike.point));
      const reach = away.length();
      away.normalize().applyQuaternion(chunk.quaternion);
      const position = this.toWorld(chunk, center).addScaledVector(away, cfg.gap);
      const piece = this.place({
        key: pieceKey(rockOf(chunk.key), shard.id),
        rock,
        geometry: built[index] ?? stageGeometry(shard, rock.look),
        material: shard.pickup ? glowing : plain,
        ownsMaterial: false,
        origin: new THREE.Vector3(...shard.origin),
        position,
        quaternion: chunk.quaternion.clone(),
        volume: shard.volume,
        pickup: shard.pickup,
        shard
      });
      const speed = push * Math.exp((-reach * cfg.falloff) / Math.max(breadth, 0.2)) * Math.min(1.5, 0.75 * Math.cbrt((0.06 * chunk.volume + 0.02) / shard.volume));
      const velocity = away.multiplyScalar(1 - cfg.along).addScaledVector(way, cfg.along * 0.6).setY(Math.max(away.y * 0.5, -0.1) + cfg.lift).multiplyScalar(speed).add(drift);
      const spin = velocity.clone().cross(UP).multiplyScalar(-1.1 / Math.max(0.25, Math.cbrt(shard.volume) * 2));
      piece.loose = this.physics?.add(piece.key, {
        hull: shard.hull, mass: shard.mass, position, quaternion: piece.quaternion, velocity, spin,
        stuck: this.buried(shard, piece) > MINING_CONFIG.physics.stuck
      }) ?? false;
      this.particles.dust(cfg.dust * look.dust, { at: position, out: away, speed: 1.1, spread: 0.8 }, look.dustColor, { size: cfg.puff * Math.max(0.4, breadth), hang: cfg.hang, alpha: 0.4, scatter: Math.cbrt(shard.volume) * 0.6 });
      this.particles.chip((cfg.chips / shards.length) * Math.min(1.5, 0.5 + breadth), { at: position, out: away.normalize(), speed: 2.2, spread: 1 }, look.fresh, 0.016 * Math.max(0.6, breadth), Math.cbrt(shard.volume) * 0.6);
    });
    this.physics?.wakeAll();
    this.particles.chip(cfg.chips * 0.3, { at: point, out: way.clone().negate(), speed: 3, spread: 0.8 }, look.fresh, 0.014, 0.05);
    this.sound.shatter(material, chunk.volume, this.panOf(point));
    this.knock(way, cfg.kick * Math.min(1.2, breadth), cfg.stop);
    if (chunk.shard === undefined) {
      this.undermine(rock);
    }
    this.keepBudget();
    this.lastTarget = null;
    this.reports.onSay(shards.length === 0 ? 'Ground to dust.' : `Broke into ${shards.length} pieces.`);
    this.report();
  }

  /** Share of a piece's height that is below the ground. */
  private buried({ hull }: RockShard, chunk: Chunk): number {
    const corner = new THREE.Vector3();
    let [low, high] = [Infinity, -Infinity];
    for (let at = 0; at < hull.length; at += 3) {
      const { y } = this.toWorld(chunk, corner.set(hull[at], hull[at + 1], hull[at + 2]));
      low = Math.min(low, y);
      high = Math.max(high, y);
    }
    return (this.stage.heightAt(chunk.position.x, chunk.position.z) - low) / Math.max(high - low, 1e-3);
  }

  /** Let whole rocks fall that leaned on one that is gone. */
  private undermine(gone: Rock): void {
    for (const rock of this.rocks.values()) {
      const foot = rock.box.min.y;
      if (rock === gone || rock.cliff || this.chunks.get(rock.key)?.loose || !rock.box.intersectsBox(gone.box)) {
        continue;
      }
      const { x, z } = rock.position;
      const height = rock.box.max.y - foot;
      if (foot < this.stage.heightAt(x, z) + height * 0.12) {
        continue;
      }
      const chunk = this.chunkAt(rock.key);
      const entry = this.ledger.entry(rock.key);
      if (chunk === null || entry === undefined || this.physics === null) {
        continue;
      }
      this.solidQueue = this.solidQueue.filter((other) => other !== rock);
      this.physics.remove(rock.key);
      this.shear(rock);
      chunk.loose = this.physics.add(rock.key, {
        hull: hullCorners(entry.solid.mesh.positions),
        mass: chunk.volume * MATERIAL_CONFIG.materials[entry.solid.material].density,
        position: chunk.position, quaternion: chunk.quaternion, velocity: new THREE.Vector3(), spin: new THREE.Vector3(), stuck: false
      });
    }
  }

  /** Take the moss off a rock that is no longer where it grew. */
  private shear({ box }: Rock): void {
    const { growth } = this.stage;
    growth.updateWorldMatrix(true, false);
    const near = box.clone().expandByScalar(0.03);
    const root = new THREE.Vector3();
    for (const child of growth.children) {
      const attribute = (child as THREE.Mesh).geometry?.getAttribute('sprigRoot') as THREE.BufferAttribute | undefined;
      if (attribute === undefined) {
        continue;
      }
      if (!this.shorn.some((entry) => entry.attribute === attribute)) {
        this.shorn.push({ attribute, kept: Float32Array.from(attribute.array) });
      }
      for (let index = 0; index < attribute.count; index += 1) {
        if (near.containsPoint(root.fromBufferAttribute(attribute, index).applyMatrix4(growth.matrixWorld))) {
          attribute.setW(index, 0);
        }
      }
      attribute.needsUpdate = true;
    }
  }

  /** Pickups that lie about the longest are gathered when there are too many pieces. */
  private keepBudget(): void {
    const over = [...this.chunks.values()].filter(({ shard }) => shard !== undefined).length - this.stage.budget.pieces;
    [...this.chunks.values()]
      .filter(({ pickup }) => pickup)
      .sort((a, b) => a.born - b.born)
      .slice(0, Math.max(0, over))
      .forEach(({ key }) => this.collect(key));
  }

  private showHull(chunk: Chunk): void {
    const wanted = this.settings.hulls && chunk.shard !== undefined;
    if (wanted === (chunk.hull !== null)) {
      return;
    }
    if (chunk.hull !== null) {
      chunk.hull.removeFromParent();
      chunk.hull.geometry.dispose();
      chunk.hull = null;
      return;
    }
    const { hull } = chunk.shard!;
    const solid = new ConvexGeometry(Array.from({ length: hull.length / 3 }, (_, at) => new THREE.Vector3().fromArray(hull, at * 3)));
    chunk.hull = new THREE.LineSegments(new THREE.EdgesGeometry(solid, 1), this.hullLine);
    solid.dispose();
    chunk.hull.renderOrder = 7;
    chunk.hull.matrixAutoUpdate = false;
    chunk.hull.raycast = () => undefined;
    this.group.add(chunk.hull);
    this.pose(chunk);
  }

  // Pickups

  private collect(key: string, wait = 0): void {
    const chunk = this.chunks.get(key);
    if (chunk === undefined || this.ledger.collect(key) === undefined) {
      return;
    }
    this.chunks.delete(key);
    this.physics?.remove(key);
    this.flights.push({ chunk, from: chunk.position.clone(), wait, age: -wait });
    this.wake();
  }

  public collectAll(): void {
    this.sound.wake();
    const ready = [...this.chunks.values()].filter(({ pickup }) => pickup);
    if (ready.length === 0) {
      this.reports.onSay('No pickups yet. Break pieces until they glow.');
      return;
    }
    ready.forEach(({ key }, index) => this.collect(key, index * MINING_CONFIG.pickup.spread));
  }

  private fly(elapsed: number): void {
    const { camera } = this.stage;
    const { fly } = MINING_CONFIG.pickup;
    const goal = new THREE.Vector3(0, -0.42, -0.9).applyQuaternion(camera.quaternion).add(camera.position);
    this.flights = this.flights.filter((flight) => {
      const { chunk, from } = flight;
      const starts = flight.age <= 0;
      flight.age += elapsed;
      if (flight.age <= 0) {
        return true;
      }
      if (starts) {
        this.sound.pickup(this.row);
        this.row += 1;
      }
      const share = Math.min(1, flight.age / fly);
      const eased = share * share * (3 - 2 * share) * share;
      chunk.position.lerpVectors(from, goal, eased);
      chunk.position.y += Math.sin(Math.min(1, share * 1.3) * Math.PI) * 0.28 * (1 - eased);
      chunk.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(UP, elapsed * 7));
      this.pose(chunk, Math.max(0.02, 1 - eased * 0.93));
      if (share < 1) {
        return true;
      }
      this.drop(chunk);
      this.report();
      return false;
    });
    if (this.flights.length === 0) {
      this.row = 0;
    }
  }

  // Time

  public wake(): void {
    if (!this.busy) {
      this.busy = true;
      this.reports.onBusy(true);
    }
  }

  public update(elapsed: number): void {
    const real = Math.min(elapsed, MOST_ELAPSED);
    this.clock += real;
    this.stop = Math.max(0, this.stop - real);
    const time = this.stop > 0 ? 0 : real * this.settings.slow;
    this.buildGround();
    this.work(real, time);
    this.feedChunks();
    this.simulate(real, time);
    this.fly(real);
    this.finish(real, time);
    this.particles.advance(time, this.stage.camera);
    this.sway(real);
    if (this.warm > 0) {
      this.warm -= 1;
    } else if (this.busy && this.idle) {
      this.busy = false;
      this.reports.onBusy(false);
    }
  }

  private get idle(): boolean {
    return (
      this.press === null && this.blow === null && this.flights.length === 0 && this.solidQueue.length === 0 &&
      !this.tool.busy && !this.particles.busy && this.physics?.moving !== true && this.kicked.lengthSq() < 1e-10 &&
      Math.abs(this.exploded - this.settings.explode) < 1e-3 &&
      ![...this.chunks.values()].some(({ feed, waiting, pickup, reach, material }) => pickup || waiting !== null || feed?.busy === true || Math.abs(reach - material.reach) > 1e-3)
    );
  }

  /** Rocks that stand become solid one at a time, so that no frame has to wait for all. */
  private buildGround(): void {
    const rock = this.solidQueue.shift();
    if (rock === undefined || this.physics === null) {
      return;
    }
    const chunk = this.chunks.get(rock.key);
    if (!rock.source.visible && (chunk === undefined || chunk.loose)) {
      return;
    }
    const { geometry, matrixWorld } = rock.source;
    const position = geometry.getAttribute('position');
    const placed = new Float32Array(position.count * 3);
    const point = new THREE.Vector3();
    for (let index = 0; index < position.count; index += 1) {
      point.fromBufferAttribute(position, index).applyMatrix4(matrixWorld).toArray(placed, index * 3);
    }
    this.physics.addFixed(rock.key, placed, Uint32Array.from(geometry.getIndex()?.array ?? Array.from({ length: position.count }, (_, at) => at)));
  }

  private work(real: number, time: number): void {
    const { tool } = this.settings;
    const feel = MINING_CONFIG.tools[tool];
    const steady = feel.kind === 'steady';
    if (this.press !== null && !this.holding && this.clock - this.press.at > MINING_CONFIG.hold && this.look() !== null) {
      this.holding = true;
      this.stage.controls.enabled = false;
    }
    if (this.holding && this.press !== null) {
      if (steady) {
        this.grind(time, tool);
      } else if (this.blow === null) {
        this.strikeAtPointer();
      }
    }
    this.swing(time, feel.recoil, steady);
    this.biting = Math.max(0, this.biting - real);
    this.toolLeft = this.blow !== null || (this.holding && steady) ? TOOL_STAYS : this.toolLeft - real;
    if (this.toolLeft <= 0) {
      this.tool.putAway();
    }
    const at = this.blow === null ? null : this.blow.time < 0 ? this.blow.time / feel.windup : this.blow.time / feel.recoil;
    this.tool.advance(Math.max(time, real * 0.15), at, steady && this.biting > 0);
  }

  /** Drill and beam: many small blows for as long as they are held to the rock. */
  private grind(time: number, tool: string): void {
    const hit = this.look();
    if (hit === null || this.rocks.get(hit.key)?.cliff || this.chunks.get(hit.key)?.pickup) {
      if (hit !== null) {
        this.hit(hit);
      }
      this.sound.work(tool, this.settings.material, false);
      return;
    }
    const chunk = this.chunkAt(hit.key);
    if (chunk === null) {
      return;
    }
    this.tool.point(this.toWorld(chunk, hit.point), hit.normal.clone().applyQuaternion(chunk.quaternion), this.stage.camera);
    this.sound.work(tool, this.settings.material, true);
    this.biting = 0.12;
    this.foresee(chunk, this.strikeOf(hit));
    this.steadyTime += time * MATERIAL_CONFIG.tools[tool].rate;
    // Blows missed in a long frame are made up for, within reason.
    for (let blows = Math.min(3, Math.floor(this.steadyTime)); blows > 0 && this.chunks.has(hit.key); blows -= 1) {
      this.land(hit, tool);
    }
    this.steadyTime %= 1;
  }

  private swing(time: number, recoil: number, steady: boolean): void {
    const { blow } = this;
    if (blow === null) {
      return;
    }
    const chunk = this.chunks.get(blow.hit.key);
    if (chunk !== undefined && !blow.landed) {
      this.tool.point(this.toWorld(chunk, blow.hit.point), blow.hit.normal.clone().applyQuaternion(chunk.quaternion), this.stage.camera);
    }
    blow.time += time;
    if (!blow.landed && blow.time >= 0) {
      blow.landed = true;
      blow.time = 0;
      if (steady) {
        this.biting = 0.12;
      }
      this.land(blow.hit, blow.tool);
    }
    // The next swing may begin a little before the last has quite come back.
    if (blow.landed && blow.time >= recoil * (this.next === null ? 1 : 0.7)) {
      this.finishBlow();
    }
  }

  private finishBlow(): void {
    this.blow = null;
    const { next } = this;
    this.next = null;
    if (next !== null && (this.chunks.has(next.key) || this.rocks.get(next.key)?.source.visible)) {
      this.begin(next);
    }
  }

  private feedChunks(): void {
    for (const chunk of [...this.chunks.values()]) {
      const { feed } = chunk;
      if (feed === null) {
        continue;
      }
      feed.advance();
      const cracks = feed.takeCracks();
      if (cracks !== undefined) {
        this.crack(chunk, cracks);
      }
      if (feed.failed !== null) {
        console.error(feed.failed);
        chunk.feed = null;
        chunk.waiting = null;
        chunk.reach = chunk.material.reach;
        this.reports.onSay('This rock would not break. Try another break seed.');
      } else if (chunk.waiting !== null && feed.ready && this.physics !== null) {
        this.settle(chunk, chunk.waiting);
      }
    }
  }

  private crack(chunk: Chunk, field: CrackField): void {
    const entry = this.ledger.entry(chunk.key);
    if (entry === undefined) {
      return;
    }
    if (!chunk.ownsMaterial && chunk.mesh.material === chunk.material.material) {
      // Pieces share a material until one of them cracks.
      chunk.material = this.newMaterial(chunk.rock).copyMarks(chunk.material);
      chunk.mesh.material = chunk.material.material;
    }
    chunk.mesh.geometry.dispose();
    chunk.mesh.geometry = stageGeometry({ mesh: field.mesh, fresh: field.fresh, occlusion: field.occlusion, origin: entry.solid.origin, material: entry.solid.material }, chunk.rock.look, field);
    chunk.material.setCracks(chunk.material.reach, Math.cbrt(chunk.volume), true);
  }

  private simulate(real: number, time: number): void {
    const away = this.settings.explode - this.exploded;
    this.exploded = Math.abs(away) < 1e-3 ? this.settings.explode : this.exploded + away * Math.min(1, real * 11);
    if (this.physics !== null && this.exploded === 0) {
      const knocks = [...this.physics.advance(time)].sort((a, b) => b.speed - a.speed).slice(0, MOST_KNOCKS);
      const look = miningLook(this.settings.material);
      for (const { key, speed } of knocks) {
        const chunk = this.chunks.get(key);
        if (chunk !== undefined) {
          this.sound.knock(this.settings.material, chunk.volume, speed, this.panOf(chunk.position));
          const foot = chunk.position.clone().setY(this.stage.heightAt(chunk.position.x, chunk.position.z) + 0.03);
          this.particles.dust(Math.min(3, speed) * look.dust, { at: foot, out: UP, speed: 0.5, spread: 1 }, look.dustColor, { size: 0.12 + 0.3 * Math.cbrt(chunk.volume), hang: 1.3, alpha: 0.22, scatter: Math.cbrt(chunk.volume) * 0.6 });
        }
      }
    }
    this.chunks.forEach((chunk) => {
      if (chunk.loose) {
        this.physics?.pose(chunk.key, chunk.position, chunk.quaternion);
      }
      if (chunk.shard !== undefined && this.exploded > 0) {
        this.poseApart(chunk);
      } else {
        this.pose(chunk);
      }
    });
  }

  /** Show a piece by where it was in the rock, moved out from its middle. */
  private poseApart(chunk: Chunk): void {
    const { rock, origin, position, quaternion } = chunk;
    const blend = THREE.MathUtils.smoothstep(this.exploded, 0, 0.14);
    const middle = rock.box.getCenter(new THREE.Vector3());
    const home = origin.clone().applyQuaternion(rock.quaternion).add(rock.position);
    const goal = home.clone().add(home.clone().sub(middle).multiplyScalar(this.exploded * 1.15));
    goal.y += this.exploded * (rock.box.max.y - rock.box.min.y) * 0.65;
    this.pose({ ...chunk, position: position.clone().lerp(goal, blend), quaternion: quaternion.clone().slerp(rock.quaternion, blend) });
  }

  private finish(real: number, time: number): void {
    const { run } = MINING_CONFIG.cracks;
    const { pulse } = MINING_CONFIG.pickup;
    const glow = 0.55 + 0.45 * Math.sin(this.clock * pulse * Math.PI);
    const glowing = new Set<MineMaterial>();
    this.chunks.forEach((chunk) => {
      const { material, reach, feed, pickup } = chunk;
      if (pickup) {
        glowing.add(material);
      } else if (feed !== null && feed.cracked && material.reach !== reach) {
        const step = (time / run) * Math.max(0.35, reach - material.reach);
        material.setCracks(Math.min(reach, material.reach + step), Math.cbrt(chunk.volume), true);
      }
    });
    glowing.forEach((material) => material.glow(glow));
    if (this.biting <= 0) {
      this.materials.forEach((material) => material.heat(null, Math.exp(-real * 2.2)));
    }
  }

  /** Move camera and target together, so that the orbit stays what it was. */
  private sway(real: number): void {
    const { camera, controls } = this.stage;
    this.kick.multiplyScalar(Math.exp(-real * KICK_FADE));
    const goal = this.kick.lengthSq() < 1e-9 ? ORIGIN : this.kick;
    const step = goal.clone().sub(this.kicked).multiplyScalar(goal === ORIGIN ? 1 : Math.min(1, real * 60));
    this.kicked.add(step);
    camera.position.add(step);
    controls.target.add(step);
  }

  // Ending

  private report(): void {
    const { lastTarget } = this;
    const entry = lastTarget === null ? undefined : this.ledger.entry(lastTarget);
    const { pieces, pickups } = this.counts;
    this.reports.onView({
      tally: counted(this.ledger.tally),
      target: entry === undefined ? '' : entry.shard === undefined ? 'Rock' : 'Piece',
      progress: entry === undefined ? 0 : this.ledger.progress(lastTarget!),
      pieces: pieces - pickups,
      pickups
    });
  }

  private drop(chunk: Chunk): void {
    chunk.mesh.removeFromParent();
    chunk.mesh.geometry.dispose();
    chunk.hull?.removeFromParent();
    chunk.hull?.geometry.dispose();
    chunk.hull = null;
    chunk.feed?.dispose();
    chunk.feed = null;
    this.chunks.delete(chunk.key);
  }

  private clear(): void {
    this.release();
    this.blow = null;
    this.chunks.forEach((chunk) => this.drop(chunk));
    this.flights.forEach(({ chunk }) => this.drop(chunk));
    this.flights = [];
    this.materials.forEach((material) => material.dispose());
    this.materials.clear();
    this.shorn.splice(0).forEach(({ attribute, kept }) => {
      attribute.copyArray(kept);
      attribute.needsUpdate = true;
    });
    this.particles.clear();
    this.rocks.forEach((rock) => this.hide(rock, false));
    this.physics?.dispose();
    this.physics = null;
    this.solidQueue = [];
    this.steady();
  }

  private steady(): void {
    const { camera, controls } = this.stage;
    camera.position.sub(this.kicked);
    controls.target.sub(this.kicked);
    this.kicked.set(0, 0, 0);
    this.kick.set(0, 0, 0);
  }

  /** Put every rock back as it was. */
  public reset(): void {
    this.clear();
    this.ledger = new MineLedger();
    this.lastTarget = null;
    this.exploded = 0;
    this.startPhysics();
    this.report();
    this.wake();
  }

  public dispose(): void {
    this.disposed = true;
    this.listeners.abort();
    this.clear();
    this.sound.stop();
    this.particles.dispose();
    this.tool.dispose();
    this.hullLine.dispose();
    this.group.removeFromParent();
  }
}
