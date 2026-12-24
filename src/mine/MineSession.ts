import * as THREE from 'three';
import type { ProjectState } from '../app/ProjectState';
import { INTERFACE_CONFIG } from '../config/interfaceConfig';
import { MATERIAL_CONFIG } from '../config/materialConfig';
import { DRESSING_CONFIG } from '../config/dressingConfig';
import { MINING_CONFIG } from '../config/miningConfig';
import type { LabRenderer } from '../engine/LabRenderer';
import { OUTLINE_NAME } from '../engine/OutlineMaterial';
import { GLB_TYPE } from '../export/exporters';
import { obstaclesNear } from '../library/three/obstacles';
import { RockBuilder } from '../library/three/RockBuilder';
import type { Obstacle } from '../mining/BreakAnimator';
import type { FormationDamage, FormationSource } from '../mining/cliffs/MinedFormation';
import { normalizeMaterial, type MaterialSettings } from '../mining/MaterialSettings';
import { defineMaterial } from '../mining/OwnMaterials';
import { yieldOf } from '../mining/strikeRock';
import { oreVolume } from '../mining/VeinField';
import { meshInPlace } from '../mining/ShardMesh';
import { resolveSurfaceTexture } from '../stones/RockTextures';
import { LAB_TEXTURES } from '../stones/SurfaceMaps';
import { MinePanel } from '../ui/MinePanel';
import { downloadBlob } from '../utils/download';
import type { StoneMaterial } from '../world/stones/StoneGrowthShader';
import type { Worth } from './MineLedger';
import { MineMode } from './MineMode';
import { guessMaterial, normalizeMineSettings, type MineSettings } from './MineSettings';
import { MineSound } from './MineSound';

export interface MineHost {
  readonly renderer: LabRenderer;
  readonly viewport: HTMLElement;
  /** What the formation on stage was planned from; absent for anything else. */
  formation?(): FormationSource | undefined;
  /** What the cliff on stage has been through, and a place to keep it. */
  damage?(): FormationDamage | null;
  keepDamage?(damage: FormationDamage | null): void;
  project(): ProjectState;
  /** The rocks on stage. */
  stones(): readonly THREE.Mesh[];
  /** Homes and trails, which broken rock falls against. */
  standing(): readonly THREE.Mesh[];
  radius(): number;
  /** The material of the stage for rock of this kind. */
  createMaterial(material: MaterialSettings | null): StoneMaterial;
  say(message: string): void;
  complain(message: string): void;
}

/** What stands about, besides the rocks: homes, trails and the trunks of trees. */
function surroundingsOf(renderer: LabRenderer, standing: readonly THREE.Mesh[], radius: number): Obstacle[] {
  const { ground, trunks } = MINING_CONFIG;
  const reach = Math.max(ground.least, radius * ground.reach);
  const near = obstaclesNear(standing, { center: new THREE.Vector3(), radius: reach });
  const root = new THREE.Vector4();
  for (const child of renderer.cover.children) {
    const roots = (child as THREE.Mesh).geometry?.getAttribute('sprigRoot') as THREE.BufferAttribute | undefined;
    if (roots === undefined || !String(child.userData.shape).toLowerCase().endsWith('fir')) {
      continue;
    }
    for (let index = 0; index < roots.count; index += 1) {
      root.fromBufferAttribute(roots, index);
      if (Math.hypot(root.x, root.z) < reach) {
        const half = trunks.height / 2;
        near.push({ id: `tree:${child.id}:${index}`, shape: { kind: 'capsule', half, radius: Math.max(0.05, root.w * trunks.radius) }, pose: { position: [root.x, root.y + half, root.z], rotation: [0, 0, 0, 1] } });
      }
    }
  }
  return near;
}

/** Plain rock of a cliff inside: its material in the hue of the skin, as red cliffs are red all through. */
function kinOf(kind: MaterialSettings, skin: readonly [number, number, number]): MaterialSettings {
  const { look } = MATERIAL_CONFIG.materials[kind.key];
  const own = new THREE.Color().setRGB(...skin);
  const light = (color: THREE.Color): number => color.r * 0.2126 + color.g * 0.7152 + color.b * 0.0722;
  const fresh = look.fresh.map((hex) => {
    const color = new THREE.Color(hex);
    return `#${color.lerp(own.clone().multiplyScalar(light(color) / Math.max(light(own), 1e-3)), MINING_CONFIG.cliff.kin).multiplyScalar(MINING_CONFIG.cliff.shade).getHexString()}`;
  }) as unknown as typeof look.fresh;
  return normalizeMaterial({ ...kind, own: defineMaterial(`${kind.key}Cliff`, { from: kind.key, look: { fresh } }) }) ?? kind;
}

/** What the pieces of a stone are worth when ore runs through it. */
function oreWorth(stone: THREE.Mesh, kind: MaterialSettings): Worth | undefined {
  const { host, yield: worth } = MATERIAL_CONFIG.materials[kind.key];
  const vein = stone.geometry.getAttribute('vein') as THREE.BufferAttribute | undefined;
  if (host === undefined || vein === undefined) {
    return undefined;
  }
  const origin = [vein.getX(0), vein.getY(0), vein.getZ(0)] as const;
  return (piece) => {
    const { volume, ore } = oreVolume(meshInPlace(piece), kind, origin);
    const share = volume > 0 ? Math.min(1, ore / volume) : 0;
    return { [host]: yieldOf(piece)[host] * (1 - share), [kind.key]: piece.volume * share * worth };
  };
}

/** Mining as a way to look at the stage: its panel, its settings and what goes on for as long as it is open. */
export class MineSession {
  private open = false;
  private settings: MineSettings = normalizeMineSettings({});
  private panel: MinePanel | null = null;
  private mode: MineMode | null = null;
  private builder: RockBuilder | null = null;
  private readonly sound = new MineSound();

  public constructor(private readonly host: MineHost) {}

  public get wanted(): boolean {
    return this.open;
  }

  /** What goes on, for scripted runs. */
  public get running(): MineMode | null {
    return this.mode;
  }

  public enter(): void {
    this.open = true;
    this.panel = new MinePanel(this.host.viewport, this.settings, {
      onChange: (change) => this.change(change),
      onCollect: () => this.mode?.collectAll(),
      onReset: () => this.reset(),
      onExport: () => void this.export()
    });
  }

  /** Start on the rocks that stand on stage now. */
  public resume(): void {
    if (!this.open || this.mode !== null) {
      return;
    }
    const { renderer, viewport } = this.host;
    const state = this.host.project();
    const { archetype, textureKey, surface } = state;
    // Plain rock has fresh faces too, so it is taken for the material it looks like.
    const kind = state.material ?? normalizeMaterial(guessMaterial(archetype, textureKey))!;
    const { host = kind.key } = MATERIAL_CONFIG.materials[kind.key];
    this.settings = { ...this.settings, explode: 0, damage: this.host.damage?.() ?? null };
    this.panel?.show(this.settings);
    this.panel?.describe(host, kind.key);
    this.builder ??= new RockBuilder(() => new Worker(new URL('../library/worker.ts', import.meta.url), { type: 'module' }));
    renderer.setTurntable(false);
    this.stepCloser();
    const tier = renderer.qualityTier(surface.quality);
    const level = (['low', 'medium', 'high'] as const).find((key) => DRESSING_CONFIG.quality[key] === tier) ?? 'high';
    const stones = this.host.stones();
    const isOre = (stone: THREE.Mesh): boolean => (stone.geometry.getAttribute('vein') as THREE.BufferAttribute | undefined)?.getW(0) === 3;
    const source = this.host.formation?.();
    const all = [...stones, ...this.host.standing()];
    const mode = new MineMode(
      {
        scene: renderer.scene,
        renderer: renderer.renderer,
        camera: renderer.camera,
        controls: renderer.controls,
        canvas: renderer.canvas,
        stones: stones.filter((stone) => !isOre(stone)),
        formation: source !== undefined && stones.some(({ userData }) => userData.grid !== undefined) ? { source, stones: all } : undefined,
        shadowsOf: ({ geometry }) =>
          renderer.stoneGroup.children.filter((child) => child.name === OUTLINE_NAME && (child as THREE.Mesh).geometry === geometry),
        growth: renderer.growth,
        heightAt: (x, z) => renderer.floor.landAt(x, z),
        radius: this.host.radius(),
        surroundings: surroundingsOf(renderer, this.host.standing(), this.host.radius()),
        material: host,
        worthOf: (stone) => oreWorth(stone, kind),
        crystalsOf: ({ position }) => stones.find((other) => isOre(other) && other.position.equals(position)),
        budget: MINING_CONFIG.budget[level],
        createMaterial: (cliff) => {
          const material = this.host.createMaterial(cliff === undefined || state.material !== null ? kind : kinOf(kind, cliff.skin));
          material.wireframe = this.host.project().wireframe;
          return material;
        },
        travel: INTERFACE_CONFIG.limits.tapTravel,
        calm: window.matchMedia('(prefers-reduced-motion: reduce)').matches
      },
      this.settings,
      this.builder,
      this.sound,
      {
        onView: (view) => this.panel?.view(view),
        onSay: (message) => {
          this.panel?.say(message);
        },
        onCliff: (damage) => {
          this.settings = { ...this.settings, damage };
          this.host.keepDamage?.(damage);
        },
        onReady: () => this.panel?.say('Tap the cliff to mine it.'),
        onBusy: (busy) => {
          renderer.onUpdate(busy ? (elapsed) => this.mode?.update(elapsed) : null);
          renderer.wake();
        }
      }
    );
    this.mode = mode;
    viewport.classList.add('is-mining');
    this.sound.set(this.settings.volume, this.settings.sound);
    renderer.onUpdate((elapsed) => mode.update(elapsed));
    renderer.wake();
    if (mode.cliffState === 'opening') {
      this.panel?.say('Weighing the cliff.');
    } else if (mode.scene.cliffs && state.mode === 'single') {
      this.panel?.say('This is one part of a cliff. Show the whole scene to mine it.');
    } else if (mode.scene.cliffs) {
      this.panel?.say(mode.scene.stones > 0 ? 'This rock is laid from scanned pieces. The loose stones here can be mined.' : 'This rock is laid from scanned pieces. Generated ones can be mined.');
    }
  }

  /** Come as near to a single rock as one stands to strike it; the project's own view stays what it was. */
  private stepCloser(): void {
    const { camera, controls } = this.host.renderer;
    const box = this.host.stones().reduce((whole, stone) => whole.expandByObject(stone), new THREE.Box3());
    const size = box.getSize(new THREE.Vector3());
    const wanted = (Math.max(size.x, size.y, size.z) * MINING_CONFIG.closeness) / Math.min(1, camera.aspect * 0.9);
    const way = camera.position.clone().sub(controls.target);
    if (this.host.project().mode === 'single' && wanted < way.length()) {
      camera.position.copy(controls.target).add(way.setLength(wanted));
    }
  }

  /** The stage is about to change; what was broken goes with it. */
  public pause(): void {
    if (this.mode !== null) {
      this.host.renderer.onUpdate(null);
      this.mode.dispose();
      this.mode = null;
      this.host.viewport.classList.remove('is-mining');
    }
  }

  public leave(): void {
    if (this.open) {
      this.pause();
      this.open = false;
      this.panel?.dispose();
      this.panel = null;
      this.host.renderer.wake();
    }
  }

  private change(change: Partial<MineSettings>): void {
    this.settings = normalizeMineSettings({ ...this.settings, ...change });
    this.panel?.show(this.settings);
    this.mode?.apply(this.settings);
    this.sound.set(this.settings.volume, this.settings.sound);
    if (this.settings.sound) {
      this.sound.wake();
    }
  }

  private reset(): void {
    this.settings = { ...this.settings, explode: 0, damage: null };
    this.host.keepDamage?.(null);
    this.panel?.show(this.settings);
    this.mode?.apply(this.settings);
    this.mode?.reset();
    this.panel?.say('Every rock is whole again.');
  }

  /** Keys of the mining mode; false for those it leaves to the Lab. */
  public key({ key, target, repeat }: KeyboardEvent): boolean {
    const tools = Object.keys(MATERIAL_CONFIG.tools);
    const tool = tools[Number(key) - 1];
    if (tool !== undefined) {
      this.change({ tool });
      return true;
    }
    if (key === ' ' && !(target instanceof HTMLButtonElement)) {
      if (!repeat || this.settings.tool !== 'pickaxe') {
        this.mode?.strikeAhead();
      }
      return true;
    }
    if (key.toLowerCase() === 'c') {
      this.mode?.collectAll();
      return true;
    }
    return false;
  }

  private async export(): Promise<void> {
    const { mode } = this;
    if (mode === null) {
      return;
    }
    try {
      const { exportBroken } = await import('./MineExport');
      const { stages, textureKey, archetype, seed } = this.host.project();
      const data = await exportBroken(mode.log.pieces(), mode.broken, resolveSurfaceTexture(stages, textureKey, LAB_TEXTURES));
      downloadBlob(new Blob([data], { type: GLB_TYPE }), `${archetype}-${seed}-broken.glb`);
      this.host.say('Pieces exported, each with its mass and yield.');
    } catch (error) {
      console.error(error);
      this.host.complain(error instanceof Error ? error.message : 'The pieces could not be exported.');
    }
  }
}
