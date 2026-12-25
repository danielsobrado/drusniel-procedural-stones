import * as THREE from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { ConvexGeometry } from 'three/examples/jsm/geometries/ConvexGeometry.js';
import { MATERIAL_CONFIG } from '../config/materialConfig';
import { MINING_CONFIG, miningLook, type MiningBudget } from '../config/miningConfig';
import type { RockBuilder } from '../library/three/RockBuilder';
import { createBallisticAnimator } from '../mining/BallisticAnimator';
import type { Blow, BreakAnimator, BreakContact, Impact, Obstacle, Pose, RunningBreak } from '../mining/BreakAnimator';
import { DEFAULT_PHASES } from '../mining/BreakPhases';
import type { CrackField } from '../mining/crackField';
import type { FormationBiteResult, FormationChunk, FormationDamage } from '../mining/cliffs/MinedFormation';
import type { RockShard, Strike } from '../mining/MiningTypes';
import { meshVolume, strikeRock } from '../mining/strikeRock';
import { withoutPiece } from '../mining/withoutPiece';
import type { StoneMaterial } from '../world/stones/StoneGrowthShader';
import { CliffFace, CUT, type CliffStage } from './CliffFace';
import { CrackLines } from './CrackLines';
import type { BrokenRock } from './MineExport';
import { counted, MineLedger, pieceKey, type Worth } from './MineLedger';
import { MineMaterial } from './MineMaterial';
import { MineParticles, type Spray } from './MineParticles';
import type { MineSettings } from './MineSettings';
import type { MineSound } from './MineSound';
import { MineTool } from './MineTool';
import { PieceFeed } from './PieceFeed';
import type { SkinCarrier } from './SkinCarrier';
import { rimCracks, sharedCrystals, solidFromStage, stageGeometry, type RockLook } from './StageSolid';
import { ToolSwing } from './ToolSwing';

const MOST_ELAPSED = 0.05;
const ORIGIN = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const TOOL_STAYS = 0.7;
const KICK_FADE = 14;
const HINT_EVERY = 1.6;
/** Seconds in which moss lets go of a rock that breaks. */
const WITHER = 0.35;
/** Contacts shown in one frame, the hardest first. */
const MOST_CONTACTS = 10;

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
  /** The formation on stage, if its rock can be mined. */
  readonly formation?: CliffStage;
  /** Whatever is drawn over the rocks' own skin. */
  readonly carrier?: SkinCarrier;
  /** Other meshes that go wherever a stone goes, such as its outline. */
  shadowsOf(stone: THREE.Mesh): readonly THREE.Object3D[];
  /** Moss that grows on the stones, placed in the stage's own space. */
  readonly growth: THREE.Group;
  heightAt(x: number, z: number): number;
  /** Radius of the scene in metres. */
  readonly radius: number;
  /** Homes, trees and whatever else stands about. */
  readonly surroundings: readonly Obstacle[];
  readonly budget: MiningBudget;
  /** Given the look of a cliff, broken faces take after its skin. */
  createMaterial(cliff?: RockLook): StoneMaterial;
  /** What the rocks are made of, and what their pieces are worth if they bear ore. */
  readonly material: string;
  worthOf(stone: THREE.Mesh): Worth | undefined;
  /** Ore that stands on a stone, as a mesh of its own. */
  crystalsOf(stone: THREE.Mesh): THREE.Mesh | undefined;
  /** Pixels a tap may wander. */
  readonly travel: number;
  readonly calm: boolean;
}

export interface MineReports {
  onView(view: MineView): void;
  onSay(message: string): void;
  /** Whether anything moves, so that the stage has to be drawn all the time. */
  onBusy(busy: boolean): void;
  /** The cliff has been read and weighed. */
  onReady?(): void;
  /** Something was mined out of the cliff. */
  onCliff?(damage: FormationDamage): void;
}

interface Rock extends BrokenRock {
  readonly key: string;
  readonly source: THREE.Mesh;
  readonly crystals?: THREE.Mesh;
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
  /** Follows the physics. */
  loose: boolean;
  reach: number;
  /** A blow that has landed on rock whose pieces are still being worked out. */
  waiting: Blow | null;
  /** The cracks as they came, and the pieces that have dropped off since. */
  field: CrackField | null;
  /** The same with the holes that they left. */
  holed: CrackField | null;
  readonly gone: RockShard[];
  /** Solid as its pieces rather than as a whole. */
  held: boolean;
  /** A blow that may yet shake a small piece loose. */
  shaken: Strike | null;
  readonly extra?: THREE.Mesh;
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

/** A blow on a cliff, on its way from the hand to the rock. */
interface CliffBlow {
  readonly hit: Hit;
  readonly tool: string;
  readonly strike: Strike;
  impact: Impact | null;
  result: FormationBiteResult | null;
  /** Seconds since it landed. */
  since: number;
}

/** Pieces that come loose a moment after what held them. */
interface Coming {
  readonly chunk: FormationChunk;
  readonly blow?: Blow;
  readonly fall: boolean;
  wait: number;
}

interface Press {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly at: number;
}

interface Flight {
  readonly chunk: Chunk;
  readonly speed: THREE.Vector3;
  wait: number;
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
  /** Tufts that are withering, by attribute and place in it. */
  private withering: { readonly attribute: THREE.BufferAttribute; readonly tufts: readonly number[]; left: number }[] = [];
  private ledger = new MineLedger();
  private animator: BreakAnimator | null = null;
  private rubble: RunningBreak | null = null;
  private placing: Obstacle[] = [];
  private flights: Flight[] = [];
  private press: Press | null = null;
  private holding = false;
  private pointer = new THREE.Vector2();
  private swing: ToolSwing | null = null;
  /** What a swung tool is about to land on. */
  private aimed: Hit | null = null;
  private windup = 0;
  private next: Hit | null = null;
  private toolLeft = 0;
  private biting = 0;
  private steadyTime = 0;
  private stop = 0;
  private readonly kick = new THREE.Vector3();
  private readonly kicked = new THREE.Vector3();
  private exploded = 0;
  /** Materials of rocks that have come apart, whose drawn cracks go. */
  private readonly fading = new Set<MineMaterial>();
  private clock = 0;
  private lastHint = -HINT_EVERY;
  private lastTarget: string | null = null;
  private row = 0;
  private busy = true;
  private warm = 2;
  private disposed = false;
  private cliff: CliffFace | null = null;
  private cliffBlows: CliffBlow[] = [];
  private coming: Coming[] = [];
  private readonly cracks: CrackLines;
  /** Seconds until the walls of a new hole are solid. */
  private walls: number | null = null;
  /** Work of a steady tool on a cliff since the last blow that was sent. */
  private ground = 0;

  public constructor(
    private readonly stage: MineStage,
    private settings: MineSettings,
    private readonly builder: RockBuilder,
    private readonly sound: MineSound,
    private readonly reports: MineReports
  ) {
    this.cracks = new CrackLines(stage.formation?.clear);
    this.group.name = 'mining';
    this.group.matrixAutoUpdate = false;
    stage.stones.forEach((source, index) => this.survey(source, String(index)));
    this.particles = new MineParticles(stage.budget, (x, z) => stage.heightAt(x, z));
    this.particles.light(stage.scene);
    this.tool.choose(settings.tool);
    stage.scene.add(this.group, this.particles.group, this.tool.group);
    this.openCliff();
    this.bindPointer();
    this.prepare();
    this.report();
  }

  /** Whether the cliff on stage can be mined, and whether it is ready. */
  public get cliffState(): 'none' | 'opening' | 'ready' {
    return this.cliff === null ? 'none' : this.cliffReady ? 'ready' : 'opening';
  }

  public get mined(): CliffFace | null {
    return this.cliff;
  }

  private cliffReady = false;

  private openCliff(): void {
    const { formation, material } = this.stage;
    if (formation === undefined) {
      return;
    }
    const [any] = this.rocks.values();
    const cliff = new CliffFace(formation, material, this.builder, (look) => {
      const rock = { ...any, look };
      return this.newMaterial(rock, true);
    });
    this.cliff = cliff;
    this.cliffReady = false;
    this.stage.scene.add(cliff.group);
    cliff.group.add(this.cracks.mesh);
    this.cracks.clear();
    cliff.open(this.settings.damage ?? undefined).then(
      () => {
        if (this.cliff === cliff) {
          this.cliffReady = true;
          this.reports.onReady?.();
          this.wake();
        }
      },
      (error: unknown) => {
        console.error(error);
        if (this.cliff === cliff) {
          this.cliff = null;
          this.reports.onSay('This formation cannot be mined.');
        }
      }
    );
  }

  /** Compile what the first blow needs, and fetch the physics. */
  private prepare(): void {
    const { scene, camera, renderer } = this.stage;
    const [first] = this.rocks.values();
    if (first !== undefined) {
      const { solid, look } = solidFromStage(first.source, this.stage.material, 0);
      const crumb = { ...solid, mesh: { ...solid.mesh, indices: solid.mesh.indices.slice(0, 3) } };
      first.look = look;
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
    if (this.animator !== null) {
      this.begin();
      return;
    }
    void import('../mining/physics')
      .then(({ createRapierAnimator }) => createRapierAnimator())
      .catch((error: unknown) => {
        console.error('The physics could not be loaded; pieces fly without it.', error);
        return createBallisticAnimator();
      })
      .then((animator) => {
        this.animator = animator;
        this.begin();
      });
  }

  /** Lay the ground, then what stands on it a little at a time, so that no frame has to wait for all. */
  private begin(): void {
    if (this.disposed || this.animator === null || this.rubble !== null) {
      return;
    }
    const { reach, least, cells } = MINING_CONFIG.ground;
    const half = Math.max(least, this.stage.radius * reach);
    const heights = new Float32Array((cells + 1) ** 2);
    for (let column = 0; column <= cells; column += 1) {
      for (let row = 0; row <= cells; row += 1) {
        heights[column * (cells + 1) + row] = this.stage.heightAt((column / cells - 0.5) * 2 * half, (row / cells - 0.5) * 2 * half);
      }
    }
    this.rubble = this.animator.begin({
      shards: [],
      surroundings: [{ id: 'ground', shape: { kind: 'field', columns: cells, rows: cells, size: [half * 2, half * 2], heights } }]
    });
    this.placing = [...[...this.rocks.values()].filter(({ cliff, source }) => !cliff && source.visible).map((rock) => this.obstacleOf(rock)), ...this.stage.surroundings];
    this.wake();
  }

  /** A whole rock as something to fall against. */
  private obstacleOf({ key, source, position, quaternion }: Rock): Obstacle {
    const { x, y, z, w } = quaternion;
    const geometry = source.geometry as THREE.BufferGeometry;
    return {
      id: rockId(key),
      shape: { kind: 'mesh', positions: geometry.getAttribute('position').array, indices: geometry.getIndex()?.array },
      pose: { position: position.toArray(), rotation: [x, y, z, w] },
      scale: source.scale.toArray(),
      material: this.stage.material
    };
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
      key, source, crystals: this.stage.crystalsOf(source), position, quaternion, box, breadth,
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
      ready: this.rubble !== null && this.placing.length === 0,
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
      this.swing = null;
      this.aimed = null;
      this.next = null;
      this.tool.choose(settings.tool);
    }
    if (before.seed !== settings.seed) {
      this.reset();
    }
    if (before.hulls !== settings.hulls) {
      this.chunks.forEach((chunk) => this.showHull(chunk));
    }
    this.wake();
  }

  private newMaterial(rock: Rock, cliff = rock.key === CLIFF_KEY): MineMaterial {
    const material = new MineMaterial(this.stage.createMaterial(cliff ? rock.look : undefined), rock.home, this.stage.material, rock.look);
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
        this.letGo();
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
      this.letGo();
    }, { signal });
    canvas.addEventListener('pointercancel', () => this.letGo(), { signal });
    window.addEventListener('blur', () => this.letGo(), { signal });
    signal.addEventListener('abort', () => {
      controls.enabled = true;
    });
  }

  private aimAt({ clientX, clientY }: PointerEvent): void {
    const bounds = this.stage.canvas.getBoundingClientRect();
    this.pointer.set(((clientX - bounds.left) / bounds.width) * 2 - 1, 1 - ((clientY - bounds.top) / bounds.height) * 2);
  }

  private letGo(): void {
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
    const whole = [...[...this.rocks.values()].filter(({ source }) => source.visible).flatMap(({ source, crystals }) => [source, ...(crystals ? [crystals] : [])]), ...(this.cliff?.meshes.filter((mesh) => !this.stage.stones.includes(mesh)) ?? [])];
    const loose = [...this.chunks.values()];
    const [found] = this.raycaster.intersectObjects([...whole, ...loose.flatMap(({ mesh, extra }) => [mesh, ...(extra ? [extra] : [])])], false);
    if (found === undefined || found.face == null) {
      return null;
    }
    const chunk = loose.find(({ mesh, extra }) => mesh === found.object || extra === found.object);
    const rock = chunk?.rock ?? [...this.rocks.values()].find(({ source, crystals }) => source === found.object || crystals === found.object) ?? this.cliffRock()!;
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
    if (this.isCliff(hit.key) && !this.cliffReady) {
      this.hint(this.cliff === null ? 'Scanned cliffs and packed columns cannot be mined yet.' : 'The cliff is being weighed. One moment.');
      return;
    }
    if (this.aimed !== null || this.swing?.ready === false) {
      this.next = hit;
      return;
    }
    this.start(hit);
  }

  private start(hit: Hit): void {
    const onCliff = this.isCliff(hit.key);
    const chunk = onCliff ? null : this.chunkAt(hit.key);
    if (chunk === null && !onCliff) {
      return;
    }
    const { tool } = this.settings;
    const feel = MINING_CONFIG.tools[tool];
    this.next = null;
    this.aimed = hit;
    this.toolLeft = TOOL_STAYS;
    if (feel.kind === 'swing') {
      this.swing ??= new ToolSwing(tool, this.stage.material);
      this.swing.begin();
    } else {
      this.windup = feel.windup;
    }
    // The pieces depend on the first blow alone, so there is time until it lands.
    if (chunk === null) {
      this.foreseeCliff(hit, tool);
    } else {
      this.foresee(chunk, this.strikeOf(hit));
    }
  }

  private strikeOf({ point, way }: Hit): Strike {
    return { point: point.toArray(), direction: way.clone().normalize().toArray(), tool: this.settings.tool, force: MINING_CONFIG.tools[this.settings.tool].work };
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
    const { solid, look } = solidFromStage(rock.source, this.stage.material, (this.settings.seed * 7919 + Number(key) * 104729 + 17) >>> 0);
    rock.look = look;
    this.ledger.add(key, solid, this.stage.worthOf(rock.source));
    const crystals = rock.crystals && sharedCrystals(rock.crystals, [solid])[0];
    const chunk = this.place({
      crystals,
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
    this.stage.carrier?.touch(rock.source, hidden);
    for (const object of [rock.source, ...(rock.crystals ? [rock.crystals] : []), ...this.stage.shadowsOf(rock.source)]) {
      object.visible = !hidden;
    }
  }

  private place({ geometry, crystals, ...rest }: Omit<Chunk, 'mesh' | 'extra' | 'feed' | 'field' | 'holed' | 'held' | 'shaken' | 'gone' | 'loose' | 'reach' | 'waiting' | 'hull' | 'born'> & { readonly geometry: THREE.BufferGeometry; readonly crystals?: THREE.BufferGeometry }): Chunk {
    const mesh = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(geometry, rest.material.material);
    const extra = crystals && new THREE.Mesh(crystals, rest.material.material);
    for (const part of extra === undefined ? [mesh] : [mesh, extra]) {
      part.castShadow = true;
      part.receiveShadow = true;
      part.matrixAutoUpdate = false;
      this.group.add(part);
    }
    const chunk: Chunk = { ...rest, mesh, extra, feed: null, field: null, holed: null, gone: [], held: false, shaken: null, loose: false, reach: 0, waiting: null, hull: null, born: this.clock };
    this.chunks.set(chunk.key, chunk);
    this.pose(chunk);
    this.showHull(chunk);
    return chunk;
  }

  private pose({ mesh, extra, position, quaternion, origin, hull }: Chunk, scale = 1): void {
    mesh.matrix.makeRotationFromQuaternion(quaternion).scale(new THREE.Vector3(scale, scale, scale)).setPosition(position);
    if (hull !== null) {
      hull.matrix.copy(mesh.matrix);
      hull.matrixWorldNeedsUpdate = true;
    }
    mesh.matrix.multiply(new THREE.Matrix4().makeTranslation(-origin.x, -origin.y, -origin.z));
    mesh.matrixWorldNeedsUpdate = true;
    if (extra !== undefined) {
      extra.matrix.copy(mesh.matrix);
      extra.matrixWorldNeedsUpdate = true;
    }
  }

  private land(hit: Hit, tool: string, impact: Impact): void {
    if (this.isCliff(hit.key)) {
      this.landOnCliff(hit, tool, impact);
      return;
    }
    const chunk = this.chunks.get(hit.key);
    const entry = this.ledger.entry(hit.key);
    if (chunk === undefined || entry === undefined || chunk.waiting !== null) {
      return;
    }
    const feel = MINING_CONFIG.tools[tool];
    const blow: Blow = { strike: this.strikeOf(hit), impact };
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
    this.foresee(chunk, blow.strike);
    this.blowEffects(chunk, tool, impact, point, normal, way);
    if (chunk.loose) {
      this.rubble?.strike(this.bodyOf(chunk), blow);
    }
    const inRock = hit.point.clone().add(chunk.origin);
    if (tool === 'beam') {
      chunk.material.heat(inRock);
    }
    chunk.material.mark(inRock, tool === 'beam' ? -feel.mark : feel.mark);
    if (this.ledger.breaks(chunk.key, blow.strike) && !(chunk.feed?.ready && this.rubble !== null)) {
      // The rock gives way as soon as its pieces are there.
      chunk.waiting = blow;
    } else {
      this.settle(chunk, blow);
    }
  }

  /** Name of a chunk in the physics. */
  private bodyOf({ key, shard }: Chunk): string {
    return shard === undefined ? rockId(key) : key;
  }

  private settle(chunk: Chunk, blow: Blow): void {
    const before = this.ledger.progress(chunk.key);
    const result = this.ledger.strike(chunk.key, blow.strike, chunk.feed?.shards);
    chunk.waiting = null;
    if (result === undefined) {
      return;
    }
    if (result.shards !== undefined) {
      this.shatter(chunk, result.shards, blow);
      return;
    }
    const share = this.ledger.progress(chunk.key);
    if (Math.floor(share * 6) > Math.floor(before * 6)) {
      this.sound.crack(this.stage.material, share, this.panOf(chunk.position));
      chunk.feed?.ask(result.damage);
      chunk.shaken = blow.strike;
    }
    chunk.reach = Math.min(1.05, 0.1 + share * MINING_CONFIG.cracks.lead);
    this.report();
  }

  /** Small pieces near the blows drop off a rock that still stands. */
  private spall(chunk: Chunk, share: number, { point }: Strike): void {
    const { from, most, share: small, near } = MINING_CONFIG.spalls;
    const { feed, rock } = chunk;
    if (share < from || chunk.shard !== undefined || chunk.loose || chunk.field === null || feed?.shards === undefined || this.rubble === null) {
      return;
    }
    if (chunk.gone.length >= Math.ceil(most * ((share - from) / (1 - from)))) {
      return;
    }
    const breadth = Math.cbrt(chunk.volume);
    const [piece] = feed.shards
      .filter((shard) => !chunk.gone.includes(shard) && shard.volume < chunk.volume * small && wayOut(shard) < 0.6)
      .map((shard) => ({ shard, far: Math.hypot(shard.center[0] - point[0], shard.center[1] - point[1], shard.center[2] - point[2]) }))
      .filter(({ far }) => far < near * breadth)
      .sort((a, b) => a.far - b.far);
    if (piece === undefined) {
      return;
    }
    const { shard } = piece;
    chunk.gone.push(shard);
    this.ledger.loosen(chunk.key, shard);
    this.crack(chunk, chunk.field);
    const plain = chunk.material;
    this.release(chunk, shard, shard.pickup ? this.newMaterial(rock).copyMarks(plain) : plain);
    this.rubble.loosen([pieceKey(rock.key, shard.id)]);
    this.powder(this.toWorld(chunk, new THREE.Vector3(...shard.center)), Math.cbrt(shard.volume), 2);
  }

  /** Make a rock solid as its pieces, so that one can come out from between the others. */
  private hold(chunk: Chunk, shards: readonly RockShard[]): void {
    const { rock } = chunk;
    chunk.held = true;
    this.rubble?.remove(rockId(rock.key));
    this.rubble?.add({ shards, held: true, name: pieceKey(rock.key, ''), pose: poseOfChunk(chunk), surroundings: this.near(rock) });
  }

  /** Cliffs are only made solid near a break, as they are too large to be so as a whole. */
  private near(rock: Rock): Obstacle[] {
    return this.cliff?.obstacles() ?? [...this.rocks.values()].filter((other) => other.cliff && other !== rock).map((other) => this.obstacleOf(other));
  }

  private toWorld({ position, quaternion }: Chunk, point: THREE.Vector3): THREE.Vector3 {
    return point.clone().applyQuaternion(quaternion).add(position);
  }

  private panOf(point: THREE.Vector3): number {
    return point.clone().project(this.stage.camera).x * 0.7;
  }

  // Effects

  private blowEffects(chunk: Chunk, tool: string, { speed, energy }: Impact, point: THREE.Vector3, normal: THREE.Vector3, way: THREE.Vector3): void {
    const feel = MINING_CONFIG.tools[tool];
    const { material } = this.stage;
    const look = miningLook(material);
    // Counted for a hundred joules, or for each small bite of a steady tool.
    const force = feel.kind === 'swing' ? energy / 100 : 1;
    const fast = Math.max(1.2, speed * MINING_CONFIG.swing.chipSpeed);
    const spray: Spray = { at: point, out: normal, speed: fast, spread: 0.7 };
    this.particles.chip(feel.chips * force, spray, look.fresh, 0.009, 0.02);
    for (let left = (feel.chips * force) / MINING_CONFIG.swing.stay; left > Math.random(); left -= 1) {
      this.particles.stone({ ...spray, speed: fast * 0.6 }, look.fresh, 0.006 + 0.016 * Math.random() ** 3);
    }
    this.particles.dust(feel.dust * force * look.dust, { ...spray, speed: fast * 0.3 }, look.dustColor, { size: 0.15, hang: 1.1, alpha: 0.32, scatter: 0.03 });
    this.particles.spark(feel.sparks * force * look.spark, { ...spray, speed: fast * 1.4, spread: 0.9 });
    if (feel.kind === 'swing') {
      this.sound.blow(tool, material, this.ledger.progress(chunk.key), this.panOf(point));
    }
    this.knock(way, feel.kick * force, feel.stop * Math.min(2, force));
  }

  private powder(at: THREE.Vector3, size: number, count: number): void {
    const look = miningLook(this.stage.material);
    this.particles.dust(count * look.dust, { at, out: UP, speed: 0.4, spread: 1 }, look.dustColor, { size: 0.1 + 0.35 * size, hang: 1.4, alpha: 0.26, scatter: size * 0.5 });
  }

  /** What a knock between pieces looks and sounds like, by the momentum behind it. */
  private clatter({ id, point, speed, impulse, material = this.stage.material }: BreakContact, heard: boolean): void {
    const { loudest, chips, dust } = MINING_CONFIG.knocks;
    const at = new THREE.Vector3(...point);
    const force = Math.min(4, (impulse / loudest) * 10);
    const look = miningLook(material);
    const volume = this.chunks.get(id)?.volume ?? 0.1;
    if (heard) {
      this.sound.knock(material, volume, Math.min(1, impulse / loudest) ** 0.6, this.panOf(at));
    }
    this.particles.dust(dust * force * look.dust, { at, out: UP, speed: 0.35 + speed * 0.15, spread: 1 }, look.dustColor, { size: 0.12 + 0.3 * Math.cbrt(volume), hang: 1.3, alpha: 0.24, scatter: 0.08 });
    if (speed > 1) {
      this.particles.chip(chips * force, { at, out: UP, speed: speed * 0.6, spread: 1 }, look.fresh, 0.013, 0.05);
    }
  }

  private glance(point: THREE.Vector3, normal: THREE.Vector3, way: THREE.Vector3): void {
    const off = way.clone().reflect(normal).normalize();
    this.particles.spark(22, { at: point, out: off, speed: 5.5, spread: 0.45 });
    this.particles.dust(1, { at: point, out: off, speed: 0.6, spread: 0.5 }, miningLook(this.stage.material).dustColor, { size: 0.09, hang: 0.6, alpha: 0.2, scatter: 0.01 });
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

  private shatter(chunk: Chunk, shards: readonly RockShard[], blow: Blow): void {
    const { rock, material } = chunk;
    const look = miningLook(this.stage.material);
    const cfg = MINING_CONFIG.break;
    const point = this.toWorld(chunk, new THREE.Vector3(...blow.strike.point));
    const way = new THREE.Vector3(...blow.strike.direction).applyQuaternion(chunk.quaternion).normalize();
    const breadth = Math.cbrt(chunk.volume);
    const pose = poseOfChunk(chunk);
    const name = pieceKey(rock.key, '');
    if (chunk.shard === undefined) {
      this.shear(rock);
    }
    const all = chunk.feed?.shards ?? shards;
    const middle = chunk.position.clone().addScaledVector(UP, chunk.shard === undefined ? breadth * 0.3 : 0);
    const built = chunk.feed?.take() ?? [];
    const crystals = chunk.extra === undefined ? [] : sharedCrystals(chunk.extra, shards);
    const glowing = shards.some(({ pickup }) => pickup) ? this.newMaterial(rock).copyMarks(material) : material;
    glowing.setCracks(material.reach, breadth);
    if (chunk.held) {
      this.rubble?.loosen({ name }, blow, pose);
    } else {
      this.rubble?.remove(this.bodyOf(chunk));
      this.rubble?.add({ shards, blow, name, pose, surroundings: this.near(rock) });
    }
    shards.forEach((shard, index) => {
      this.release(chunk, shard, shard.pickup ? glowing : material, built[all.indexOf(shard)], crystals[index]);
      const size = Math.cbrt(shard.volume);
      const at = this.toWorld(chunk, new THREE.Vector3(...shard.center));
      // Out of the gaps and up, or it would hang unseen inside the pile.
      const out = at.clone().sub(middle).normalize().addScaledVector(UP, 0.7).normalize();
      at.addScaledVector(out, size * 0.75);
      this.particles.dust(cfg.dust * look.dust, { at, out, speed: 1.1, spread: 0.7 }, look.dustColor, { size: cfg.puff * Math.max(0.4, breadth), hang: cfg.hang, alpha: 0.34, scatter: size * 0.7 });
      this.particles.chip((cfg.chips / shards.length) * Math.min(1.5, 0.5 + breadth), { at, out: UP, speed: 1.2, spread: 1 }, look.fresh, 0.014 * Math.max(0.6, breadth), size * 0.7);
    });
    built.forEach((geometry, index) => {
      if (!shards.includes(all[index])) {
        geometry.dispose();
      }
    });
    this.litter(chunk, shards);
    const skirt = cfg.skirt * breadth * look.dust;
    const foot = this.toWorld(chunk, new THREE.Vector3()).setY(this.stage.heightAt(middle.x, middle.z) + breadth * 0.12);
    for (let turn = 0; turn < 8; turn += 1) {
      const out = new THREE.Vector3(Math.cos(turn * 0.785), 0.08, Math.sin(turn * 0.785));
      this.particles.dust(skirt / 8, { at: foot.clone().addScaledVector(out, breadth * 0.55), out, speed: 1.5, spread: 0.35 }, look.dustColor, { size: cfg.puff * 1.5 * Math.max(0.4, breadth), hang: cfg.hang * 1.25, alpha: 0.26, scatter: breadth * 0.2 });
    }
    this.fading.add(material).add(glowing);
    this.drop(chunk);
    this.particles.chip(cfg.chips * 0.3, { at: point, out: way.clone().negate(), speed: 2.6, spread: 0.8 }, look.fresh, 0.014, 0.05);
    this.sound.shatter(this.stage.material, chunk.volume, this.panOf(point));
    this.knock(way, cfg.kick * Math.min(1.2, breadth), cfg.stop);
    if (chunk.shard === undefined) {
      this.undermine(rock);
    }
    this.keepBudget();
    this.lastTarget = null;
    this.reports.onSay(shards.length === 0 ? 'Ground to dust.' : `Broke into ${shards.length} pieces.`);
    this.report();
  }

  /** Small stones break out of the faces that part, as many as the material crumbles into, and stay where they fall. */
  private litter(chunk: Chunk, shards: readonly RockShard[]): void {
    const { count, least, largest, speed, budget } = MINING_CONFIG.break.stones;
    const { crumble } = MATERIAL_CONFIG.materials[this.stage.material];
    const { fresh } = miningLook(this.stage.material);
    const breadth = Math.cbrt(chunk.volume);
    const stones = Math.min(this.stage.budget.stones * budget, count * Math.sqrt(crumble * chunk.volume));
    const middle = this.toWorld(chunk, new THREE.Vector3());
    const whole = shards.reduce((sum, { volume }) => sum + volume ** (2 / 3), 0);
    const [at, out] = [new THREE.Vector3(), new THREE.Vector3()];
    for (const shard of shards) {
      const { mesh: { positions }, center, volume } = shard;
      const own = (stones * volume ** (2 / 3)) / whole;
      for (let left = own; left > Math.random(); left -= 1) {
        // Skin crumbles as well, so any corner will do.
        const vertex = Math.floor((Math.random() * positions.length) / 3) * 3;
        at.set(positions[vertex] + center[0], positions[vertex + 1] + center[1], positions[vertex + 2] + center[2]).applyQuaternion(chunk.quaternion).add(chunk.position);
        out.copy(at).sub(middle).setY(0).normalize().addScaledVector(UP, 0.35);
        // Many crumbs and few stones.
        const size = breadth * (least + (largest - least) * Math.random() ** 3.5);
        this.particles.stone({ at, out, speed, spread: 0.8 }, fresh, size, Math.random() ** 2 * 0.6);
      }
    }
  }

  /** Draw a piece where it was in the chunk that lets go of it; the physics moves it from there. */
  private release(chunk: Chunk, shard: RockShard, material: MineMaterial, geometry?: THREE.BufferGeometry, crystals?: THREE.BufferGeometry): void {
    const piece = this.place({
      key: pieceKey(chunk.rock.key, shard.id),
      rock: chunk.rock,
      geometry: geometry ?? stageGeometry(shard, chunk.rock.look, chunk.field === null ? undefined : rimCracks(shard, chunk.field)),
      crystals,
      material,
      ownsMaterial: false,
      origin: new THREE.Vector3(...shard.origin),
      position: this.toWorld(chunk, new THREE.Vector3(...shard.center)),
      quaternion: chunk.quaternion.clone(),
      volume: shard.volume,
      pickup: shard.pickup,
      shard
    });
    piece.loose = true;
  }

  private wither(time: number): void {
    this.withering = this.withering.filter((entry) => {
      const before = entry.left;
      entry.left = Math.max(0, before - time);
      for (const index of entry.tufts) {
        entry.attribute.setW(index, entry.attribute.getW(index) * (entry.left / before));
      }
      entry.attribute.needsUpdate = true;
      return entry.left > 0;
    });
  }

  /** Let whole rocks fall that leaned on one that is gone. */
  private undermine(gone: Rock): void {
    for (const rock of this.rocks.values()) {
      const foot = rock.box.min.y;
      if (rock === gone || rock.cliff || this.chunks.get(rock.key)?.loose || this.chunks.get(rock.key)?.held || !rock.box.intersectsBox(gone.box) || rock.source.visible === false) {
        continue;
      }
      const { x, z } = rock.position;
      if (foot < this.stage.heightAt(x, z) + (rock.box.max.y - foot) * 0.12) {
        continue;
      }
      const chunk = this.chunkAt(rock.key);
      if (chunk === null || this.rubble === null) {
        continue;
      }
      this.placing = this.placing.filter(({ id }) => id !== rockId(rock.key));
      this.shear(rock);
      this.rubble.place({ ...this.obstacleOf(rock), motion: 'free', mass: chunk.volume * MATERIAL_CONFIG.materials[this.stage.material].density });
      chunk.loose = true;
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
      const tufts = Array.from({ length: attribute.count }, (_, index) => index).filter((index) =>
        near.containsPoint(root.fromBufferAttribute(attribute, index).applyMatrix4(growth.matrixWorld))
      );
      this.withering.push({ attribute, tufts, left: WITHER });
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

  // Cliffs

  private isCliff(key: string): boolean {
    return this.rocks.get(key)?.cliff === true || (this.cliff !== null && this.rocks.get(key) !== undefined && this.cliff.has(this.rocks.get(key)!.source));
  }

  /** The rock that stands for the whole formation. */
  private cliffRock(): Rock | undefined {
    return this.cliff === null ? undefined : [...this.rocks.values()].find(({ source }) => this.cliff!.has(source));
  }

  private pointAtCliff(hit: Hit): void {
    const rock = this.rocks.get(hit.key)!;
    this.tool.point(hit.point.clone().applyQuaternion(rock.quaternion).add(rock.position), hit.normal.clone().applyQuaternion(rock.quaternion), this.stage.camera);
  }

  /** The chunk is worked out while the tool is still in the air. */
  private foreseeCliff(hit: Hit, tool: string, force = MINING_CONFIG.tools[tool].work): CliffBlow {
    const strike: Strike = { ...this.strikeOf(hit), tool, force };
    const blow: CliffBlow = { hit, tool, strike, impact: null, result: null, since: 0 };
    this.cliffBlows.push(blow);
    this.cliff!.strike(strike, this.settings.free).then(
      (result) => {
        blow.result = result;
      },
      (error: unknown) => {
        if (this.cliff !== null) {
          console.error(error);
          this.reports.onSay('The rock would not break here.');
        }
        this.cliffBlows = this.cliffBlows.filter((other) => other !== blow);
      }
    );
    return blow;
  }

  private landOnCliff(hit: Hit, tool: string, impact: Impact): void {
    const blow = this.cliffBlows.find((other) => other.hit === hit);
    if (blow !== undefined) {
      blow.impact = impact;
      this.lastTarget = null;
    }
    const rock = this.rocks.get(hit.key)!;
    const point = hit.point.clone().add(rock.position);
    const material = MATERIAL_CONFIG.materials[this.stage.material];
    if (MATERIAL_CONFIG.tools[tool].tier < material.tier) {
      this.glance(point, hit.normal, hit.way.clone().normalize());
      this.hint(`${MATERIAL_CONFIG.tools[tool].label} is too weak for ${material.label.toLowerCase()}.`);
      return;
    }
    const stands = { position: rock.position, volume: 1, key: hit.key } as unknown as Chunk;
    this.blowEffects(stands, tool, impact, point, hit.normal, hit.way.clone().normalize());
    if (tool === 'beam') {
      this.cliff!.skin.heat(hit.point);
    }
  }

  /** Steady tools work on a cliff in strokes long enough to free something. */
  private grindCliff(time: number, tool: string, hit: Hit): void {
    this.pointAtCliff(hit);
    this.sound.work(tool, this.stage.material, true);
    this.biting = 0.12;
    this.steadyTime += time * MATERIAL_CONFIG.tools[tool].rate;
    this.ground += time * MATERIAL_CONFIG.tools[tool].rate * MINING_CONFIG.tools[tool].work;
    if (this.steadyTime >= 1) {
      this.steadyTime %= 1;
      const impact = DEFAULT_PHASES.contact(tool, this.stage.material);
      if (this.ground * MATERIAL_CONFIG.tools[tool].power > CLIFF_STROKE && this.cliffBlows.length === 0) {
        this.foreseeCliff(hit, tool, this.ground);
        this.ground = 0;
      }
      this.landOnCliff(hit, tool, impact);
      this.cliffBlows.forEach((blow) => {
        blow.impact = impact;
      });
    }
  }

  private feedCliff(time: number): void {
    const [blow] = this.cliffBlows;
    if (blow !== undefined && blow.impact !== null && blow.result !== null && this.rubble !== null) {
      const { cracks, change } = blow.result;
      if (blow.since === 0 && cracks !== undefined) {
        this.cracks.show(cracks, blow.hit.point.toArray(), change === undefined ? blow.result.strain : 1.05);
      }
      blow.since += time;
      // Cracks run round the chunk before it lets go.
      if (change === undefined || blow.since >= MINING_CONFIG.cliff.crack.time) {
        this.cliffBlows.shift();
        this.openHole(blow);
      }
    }
    if (this.walls !== null && this.rubble !== null) {
      this.walls -= time;
      if (this.walls <= 0) {
        this.walls = null;
        this.cliff?.obstacles().filter(({ id }) => id.endsWith(CUT)).forEach((obstacle) => this.rubble!.place(obstacle));
      }
    }
    this.cracks.advance(time, 1.1 / MINING_CONFIG.cliff.crack.time);
    for (const entry of [...this.coming]) {
      entry.wait -= time;
      if (entry.wait <= 0) {
        this.coming = this.coming.filter((other) => other !== entry);
        this.letLoose(entry);
      }
    }
  }

  /** Show what a blow has done to the cliff, and let the chunk go. */
  private openHole({ hit, strike, impact, result }: CliffBlow): void {
    const rock = this.rocks.get(hit.key)!;
    const cliff = this.cliff!;
    const { refused, chunk, falls, change, damage, strain } = result!;
    const point = hit.point.clone().add(rock.position);
    if (refused === 'trail' || refused === 'home') {
      this.glance(point, hit.normal, hit.way.clone().normalize());
      this.hint(refused === 'home' ? 'A home stands here. Allow mining of trails to go on.' : 'This rock carries a trail. Allow mining of trails to go on.');
      return;
    }
    if (change === undefined) {
      cliff.skin.mark(hit.point, MINING_CONFIG.tools[strike.tool].mark);
      if (strain > 0) {
        this.sound.crack(this.stage.material, strain, this.panOf(point));
        this.hint('The rock is giving way.');
      }
      return;
    }
    this.cracks.clear();
    const grown = cliff.apply(change, damage);
    cliff.obstacles(change).forEach(({ id }) => this.rubble!.remove(id));
    this.reports.onCliff?.(damage);
    this.shearIn(change.min, change.max, rock);
    const blow: Blow = { strike: chunk?.strike ?? strike, impact: impact! };
    if (chunk !== undefined) {
      this.letLoose({ chunk, blow, fall: false, wait: 0 }, falls.length === 0 ? grown : []);
    }
    let wait = MINING_CONFIG.cliff.falls.wait;
    for (const fall of falls) {
      this.coming.push({ chunk: fall, fall: true, wait });
      wait += MINING_CONFIG.cliff.falls.next;
      // It stands on its last hold for a moment.
      this.placePieces(fall.shards, grown.splice(0));
    }
    this.stage.carrier?.settle();
    if (falls.length > 0) {
      this.sound.crack(this.stage.material, 1, 0);
      this.reports.onSay('The rock above is coming down.');
    } else {
      this.reports.onSay(chunk === undefined || chunk.shards.length === 0 ? 'Ground to dust.' : `${chunk.volume.toFixed(chunk.volume < 1 ? 2 : 1)} m³ came out in ${chunk.shards.length} pieces.`);
    }
  }

  private rockLike(): Rock {
    const rock = this.cliffRock()!;
    return { ...rock, key: CLIFF_KEY, look: this.cliff!.look, home: rock.home };
  }

  /** Show pieces where they are in the cliff, with the crystals that stand on them. */
  private placePieces(shards: readonly RockShard[], grown: readonly THREE.BufferGeometry[]): void {
    const rock = this.rockLike();
    this.rocks.set(CLIFF_KEY, { ...rock, source: this.nothing, cliff: false });
    this.ledger.takeOn(CLIFF_KEY, shards, this.stage.worthOf(this.cliffRock()!.source));
    const skin = this.cliff!.skin;
    const glowing = shards.some(({ pickup }) => pickup) ? this.newMaterial(rock) : skin;
    const crystals = grown.map((geometry) => sharedCrystals(new THREE.Mesh(geometry), shards));
    const placed = shards.map((shard, index) => {
      const { mesh } = this.place({
        crystals: crystals.map((own) => own[index]).find((own) => own !== undefined),
        key: pieceKey(CLIFF_KEY, shard.id),
        rock,
        geometry: stageGeometry(shard, rock.look, { distance: new Float32Array(shard.fresh.length).fill(1), arrival: new Float32Array(shard.fresh.length).fill(1) }),
        material: shard.pickup ? glowing : skin,
        ownsMaterial: false,
        origin: new THREE.Vector3(...shard.origin),
        position: new THREE.Vector3(...shard.center).applyQuaternion(rock.quaternion).add(rock.position),
        quaternion: rock.quaternion.clone(),
        volume: shard.volume,
        pickup: shard.pickup,
        shard
      });
      return { shard, mesh };
    });
    this.stage.carrier?.carry(placed, rock.home);
  }

  /** Stands for the formation among rocks; it is never drawn. */
  private readonly nothing = Object.assign(new THREE.Mesh(), { visible: false });

  private letLoose({ chunk: { shards, volume }, blow, fall }: Coming, grown: readonly THREE.BufferGeometry[] = []): void {
    const cfg = MINING_CONFIG.break;
    const { falls } = MINING_CONFIG.cliff;
    const look = miningLook(this.stage.material);
    const breadth = Math.cbrt(volume);
    if (!fall) {
      this.placePieces(shards, grown);
    }
    const { x, y, z, w } = this.cliffRock()!.quaternion;
    const pose: Pose = { position: this.cliffRock()!.position.toArray(), rotation: [x, y, z, w] };
    // Hulls are rounder than the pieces they stand for and would wedge in the hole they came from,
    // so its walls turn solid once the chunk is under way.
    const all = this.cliff!.obstacles();
    const surroundings = fall ? all : all.filter(({ id }) => !id.endsWith(CUT));
    this.walls = fall ? null : MINING_CONFIG.cliff.crack.free;
    this.rubble!.add({ shards, blow, name: pieceKey(CLIFF_KEY, ''), pose, surroundings });
    const out = blow === undefined ? UP.clone() : new THREE.Vector3(...(blow.strike.facing ?? blow.strike.direction));
    for (const shard of shards) {
      const chunk = this.chunks.get(pieceKey(CLIFF_KEY, shard.id));
      if (chunk !== undefined) {
        chunk.loose = true;
      }
      const size = Math.cbrt(shard.volume);
      const at = new THREE.Vector3(...shard.center).add(this.cliffRock()!.position).addScaledVector(out, size * 0.6);
      this.particles.dust((fall ? falls.dust : cfg.dust) * look.dust, { at, out: out.clone().addScaledVector(UP, 0.4).normalize(), speed: fall ? 1.8 : 1.1, spread: 0.9 }, look.dustColor, { size: cfg.puff * Math.max(0.4, Math.min(falls.largest, breadth * (fall ? 0.8 : 1))), hang: cfg.hang * (fall ? falls.hang : 1), alpha: 0.34, scatter: size * 0.9 });
      this.particles.chip((cfg.chips / shards.length) * Math.min(1.5, 0.5 + breadth), { at, out, speed: 1.6, spread: 1 }, look.fresh, 0.014 * Math.max(0.6, Math.min(2, breadth)), size * 0.7);
    }
    this.sound.shatter(this.stage.material, volume, 0);
    this.knock(out.clone().negate(), cfg.kick * Math.min(fall ? 2.5 : 1.2, breadth), fall ? 0 : cfg.stop);
    this.keepBudget();
    this.report();
  }

  /** Take the moss off rock that has gone. */
  private shearIn(min: readonly number[], max: readonly number[], rock: Rock): void {
    this.shear({ ...rock, box: new THREE.Box3(new THREE.Vector3().fromArray(min), new THREE.Vector3().fromArray(max)).translate(rock.position).expandByScalar(-0.15) });
  }

  // Pickups

  private collect(key: string, wait = 0): void {
    const chunk = this.chunks.get(key);
    if (chunk === undefined || this.ledger.collect(key) === undefined) {
      return;
    }
    this.chunks.delete(key);
    this.rubble?.remove(key);
    this.flights.push({ chunk, speed: new THREE.Vector3(), wait });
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

  /** Pickups are pulled to the player, faster and faster. */
  private fly(elapsed: number): void {
    const { camera } = this.stage;
    const { pull, drag } = MINING_CONFIG.pickup;
    const goal = new THREE.Vector3(0, -0.42, -0.9).applyQuaternion(camera.quaternion).add(camera.position);
    this.flights = this.flights.filter((flight) => {
      const { chunk, speed } = flight;
      const starts = flight.wait >= 0;
      flight.wait -= elapsed;
      if (flight.wait > 0) {
        return true;
      }
      if (starts) {
        speed.set(0, 2.2, 0);
        this.sound.pickup(this.row);
        this.row += 1;
      }
      const way = goal.clone().sub(chunk.position);
      const far = way.length();
      speed.addScaledVector(way.normalize(), pull * elapsed).multiplyScalar(Math.exp(-drag * elapsed));
      chunk.position.addScaledVector(speed, elapsed);
      chunk.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(UP, elapsed * 7));
      this.pose(chunk, Math.min(1, Math.max(0.05, far / 2.2)));
      if (far > Math.max(0.12, speed.length() * elapsed)) {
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
    this.placeNext();
    this.work(real, time);
    this.feedChunks();
    this.feedCliff(time);
    this.simulate(real, time);
    this.wither(time);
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
      !this.cracks.running && this.cliffBlows.length === 0 && this.walls === null && this.coming.length === 0 && this.cliff?.busy !== true && this.press === null && this.aimed === null && this.flights.length === 0 && this.placing.length === 0 && this.fading.size === 0 && this.withering.length === 0 &&
      !this.tool.busy && !this.particles.busy && this.rubble?.settled !== false && this.kicked.lengthSq() < 1e-10 &&
      Math.abs(this.exploded - this.settings.explode) < 1e-3 &&
      ![...this.chunks.values()].some(({ feed, waiting, pickup, reach, material }) => pickup || waiting !== null || feed?.busy === true || (!pickup && reach > material.reach + 1e-3))
    );
  }

  private placeNext(): void {
    const obstacle = this.placing.shift();
    if (obstacle !== undefined && this.rubble?.pose(obstacle.id) === undefined) {
      this.rubble?.place(obstacle);
    }
  }

  private work(real: number, time: number): void {
    const { tool } = this.settings;
    const steady = MINING_CONFIG.tools[tool].kind === 'steady';
    if (this.press !== null && !this.holding && this.clock - this.press.at > MINING_CONFIG.hold && this.look() !== null) {
      this.holding = true;
      this.stage.controls.enabled = false;
    }
    if (this.holding && this.press !== null) {
      if (steady) {
        this.grind(time, tool);
      } else if (this.aimed === null && this.next === null) {
        this.strikeAtPointer();
      }
    }
    this.advanceSwing(time, tool);
    this.biting = Math.max(0, this.biting - real);
    this.toolLeft = this.aimed !== null || (this.holding && steady) ? TOOL_STAYS : this.toolLeft - real;
    if (this.toolLeft <= 0) {
      this.tool.putAway();
    }
    this.tool.advance(Math.max(time, real * 0.15), this.swing?.angle ?? null, steady && this.biting > 0, this.swing?.ringing);
  }

  /** Drill and beam: many small blows for as long as they are held to the rock. */
  private grind(time: number, tool: string): void {
    const hit = this.look();
    if (hit !== null && this.isCliff(hit.key) && this.cliffReady) {
      this.grindCliff(time, tool, hit);
      return;
    }
    if (hit === null || this.isCliff(hit.key) || this.chunks.get(hit.key)?.pickup) {
      if (hit !== null) {
        this.hit(hit);
      }
      this.sound.work(tool, this.stage.material, false);
      return;
    }
    const chunk = this.chunkAt(hit.key);
    if (chunk === null) {
      return;
    }
    this.point(chunk, hit);
    this.sound.work(tool, this.stage.material, true);
    this.biting = 0.12;
    this.foresee(chunk, this.strikeOf(hit));
    this.steadyTime += time * MATERIAL_CONFIG.tools[tool].rate;
    // Blows missed in a long frame are made up for, within reason.
    for (let blows = Math.min(3, Math.floor(this.steadyTime)); blows > 0 && this.chunks.has(hit.key); blows -= 1) {
      this.land(hit, tool, DEFAULT_PHASES.contact(tool, this.stage.material));
    }
    this.steadyTime %= 1;
  }

  private point(chunk: Chunk, hit: Hit): void {
    this.tool.point(this.toWorld(chunk, hit.point), hit.normal.clone().applyQuaternion(chunk.quaternion), this.stage.camera);
  }

  /** The tool moves by its own weight and drive; where it lands is where the blow is. */
  private advanceSwing(time: number, tool: string): void {
    const { aimed, swing } = this;
    const chunk = aimed === null ? undefined : this.chunks.get(aimed.key);
    if (aimed !== null && chunk !== undefined) {
      this.point(chunk, aimed);
    } else if (aimed !== null && this.isCliff(aimed.key)) {
      this.pointAtCliff(aimed);
    }
    if (swing !== null) {
      const impact = swing.advance(time);
      if (impact !== null && aimed !== null) {
        this.aimed = null;
        this.land(aimed, tool, impact);
      }
    } else if (aimed !== null) {
      this.windup -= time;
      if (this.windup <= 0) {
        this.aimed = null;
        this.biting = 0.12;
        this.land(aimed, tool, DEFAULT_PHASES.contact(tool, this.stage.material));
      }
    }
    const { next } = this;
    if (next !== null && this.aimed === null && swing?.ready !== false) {
      this.next = null;
      if (this.chunks.has(next.key) || this.rocks.get(next.key)?.source.visible) {
        this.start(next);
      }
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
      } else if (chunk.waiting !== null && feed.ready && this.rubble !== null) {
        this.settle(chunk, chunk.waiting);
      } else if (feed.shards !== undefined && !feed.busy && chunk.shard === undefined && !chunk.loose && this.rubble !== null) {
        // In frames of their own, one after the other, as the blow itself has enough to do.
        if (!chunk.held && this.placing.length === 0) {
          this.hold(chunk, feed.shards);
        } else if (chunk.held && chunk.shaken !== null) {
          const { shaken } = chunk;
          chunk.shaken = null;
          this.spall(chunk, this.ledger.progress(chunk.key), shaken);
        }
      }
    }
  }

  private crack(chunk: Chunk, field: CrackField): void {
    const entry = this.ledger.entry(chunk.key);
    if (entry === undefined) {
      return;
    }
    if (!chunk.ownsMaterial && chunk.field === null) {
      // Pieces share a material until one of them cracks.
      chunk.material = this.newMaterial(chunk.rock).copyMarks(chunk.material);
      for (const mesh of chunk.extra === undefined ? [chunk.mesh] : [chunk.mesh, chunk.extra]) {
        mesh.material = chunk.material.material;
      }
    }
    // Only the newest hole has to be cut while the cracks stay the same.
    const newest = chunk.gone[chunk.gone.length - 1];
    chunk.holed = chunk.field === field && chunk.holed !== null && newest !== undefined ? withoutPiece(chunk.holed, newest) : chunk.gone.reduce(withoutPiece, field);
    chunk.field = field;
    const { mesh, fresh, occlusion, distance, arrival } = chunk.holed;
    chunk.mesh.geometry.dispose();
    chunk.mesh.geometry = stageGeometry({ mesh, fresh, occlusion, origin: entry.solid.origin, material: entry.solid.material }, chunk.rock.look, { distance, arrival });
    chunk.material.setCracks(chunk.material.reach, Math.cbrt(chunk.volume));
  }

  private simulate(real: number, time: number): void {
    const away = this.settings.explode - this.exploded;
    this.exploded = Math.abs(away) < 1e-3 ? this.settings.explode : this.exploded + away * Math.min(1, real * 11);
    if (this.rubble !== null && this.exploded === 0) {
      const contacts = [...this.rubble.step(time)].sort((a, b) => b.impulse - a.impulse).slice(0, MOST_CONTACTS);
      contacts.forEach((contact, index) => this.clatter(contact, index < MINING_CONFIG.knocks.heard));
    }
    this.chunks.forEach((chunk) => {
      const pose = chunk.loose ? this.rubble?.pose(this.bodyOf(chunk)) : undefined;
      if (pose !== undefined) {
        chunk.position.set(...pose.position);
        chunk.quaternion.set(...pose.rotation);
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
    const { pulse } = MINING_CONFIG.pickup;
    const glow = 0.55 + 0.45 * Math.sin(this.clock * pulse * Math.PI);
    const glowing = new Set<MineMaterial>();
    this.chunks.forEach((chunk) => {
      const { material, reach, field, pickup } = chunk;
      if (pickup) {
        glowing.add(material);
      } else if (field !== null && material.reach < reach) {
        const breadth = Math.cbrt(chunk.volume);
        material.setCracks(DEFAULT_PHASES.crack(material.reach, reach, time, breadth), breadth);
      }
    });
    glowing.forEach((material) => material.glow(glow));
    this.fading.forEach((material) => {
      material.fadeCracks(Math.exp(-time * 4), MINING_CONFIG.cracks.left);
      if (material.open(Math.exp(-time * 5)) && material.cracks <= MINING_CONFIG.cracks.left) {
        this.fading.delete(material);
      }
    });
    this.materials.forEach((material) => material.cool(Math.exp(-real * 1.6)));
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
    chunk.extra?.removeFromParent();
    chunk.extra?.geometry.dispose();
    chunk.hull?.removeFromParent();
    chunk.hull?.geometry.dispose();
    chunk.hull = null;
    chunk.feed?.dispose();
    chunk.feed = null;
    this.chunks.delete(chunk.key);
  }

  private clear(): void {
    this.letGo();
    this.aimed = null;
    this.swing = null;
    this.fading.clear();
    this.chunks.forEach((chunk) => this.drop(chunk));
    this.flights.forEach(({ chunk }) => this.drop(chunk));
    this.flights = [];
    this.cliff?.dispose();
    this.cliff = null;
    this.cliffBlows = [];
    this.coming = [];
    this.walls = null;
    this.materials.forEach((material) => material.dispose());
    this.materials.clear();
    this.withering = [];
    this.shorn.splice(0).forEach(({ attribute, kept }) => {
      attribute.copyArray(kept);
      attribute.needsUpdate = true;
    });
    this.particles.clear();
    this.rocks.forEach((rock) => this.hide(rock, false));
    // Stood for the formation while pieces of it lay about.
    this.rocks.delete(CLIFF_KEY);
    this.rubble?.dispose();
    this.rubble = null;
    this.placing = [];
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
    this.openCliff();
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
    this.cracks.dispose();
    this.group.removeFromParent();
  }
}

/** Name of the formation among the rocks. */
const CLIFF_KEY = 'cliff';
/** Work that a steady tool gathers before a cliff is asked to give way. */
const CLIFF_STROKE = 0.5;
const rockId = (key: string): string => `rock:${key}`;

function poseOfChunk({ position, quaternion: { x, y, z, w } }: Chunk): Pose {
  return { position: position.toArray(), rotation: [x, y, z, w] };
}

/** How steeply a piece lies on the rock behind it: 1 rests on top, -1 hangs below. */
function wayOut({ mesh: { normals }, fresh }: RockShard): number {
  const sum = new THREE.Vector3();
  fresh.forEach((value, vertex) => {
    if (value > 0.5) {
      sum.x -= normals[vertex * 3];
      sum.y -= normals[vertex * 3 + 1];
      sum.z -= normals[vertex * 3 + 2];
    }
  });
  return sum.normalize().y;
}
