import type * as THREE from 'three';
import type { ProjectState } from '../app/ProjectState';
import { INTERFACE_CONFIG } from '../config/interfaceConfig';
import { MATERIAL_CONFIG } from '../config/materialConfig';
import { DRESSING_CONFIG } from '../config/dressingConfig';
import { MINING_CONFIG } from '../config/miningConfig';
import type { LabRenderer } from '../engine/LabRenderer';
import { OUTLINE_NAME } from '../engine/OutlineMaterial';
import { GLB_TYPE } from '../export/exporters';
import { RockBuilder } from '../library/three/RockBuilder';
import { resolveSurfaceTexture } from '../stones/RockTextures';
import { LAB_TEXTURES } from '../stones/SurfaceMaps';
import { MinePanel } from '../ui/MinePanel';
import { downloadBlob } from '../utils/download';
import type { StoneMaterial } from '../world/stones/StoneGrowthShader';
import { MineMode } from './MineMode';
import { guessMaterial, normalizeMineSettings, type MineSettings } from './MineSettings';
import { MineSound } from './MineSound';

export interface MineHost {
  readonly renderer: LabRenderer;
  readonly viewport: HTMLElement;
  project(): ProjectState;
  /** The rocks on stage. */
  stones(): readonly THREE.Mesh[];
  radius(): number;
  createMaterial(): StoneMaterial;
  say(message: string): void;
  complain(message: string): void;
}

/** Mining as a way to look at the stage: its panel, its settings and what goes on for as long as it is open. */
export class MineSession {
  private open = false;
  private settings: MineSettings = normalizeMineSettings({});
  /** Texture the material was guessed from, so that a new rock gets a new guess. */
  private guessed: string | null = null;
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
    const { textureKey, surface } = state;
    if (this.guessed !== textureKey) {
      this.guessed = textureKey;
      this.settings = { ...this.settings, material: guessMaterial(textureKey) };
    }
    this.settings = { ...this.settings, explode: 0 };
    this.panel?.show(this.settings);
    this.builder ??= new RockBuilder(() => new Worker(new URL('../library/worker.ts', import.meta.url), { type: 'module' }));
    renderer.setTurntable(false);
    const tier = renderer.qualityTier(surface.quality);
    const level = (['low', 'medium', 'high'] as const).find((key) => DRESSING_CONFIG.quality[key] === tier) ?? 'high';
    const mode = new MineMode(
      {
        scene: renderer.scene,
        renderer: renderer.renderer,
        camera: renderer.camera,
        controls: renderer.controls,
        canvas: renderer.canvas,
        stones: this.host.stones(),
        shadowsOf: ({ geometry }) =>
          renderer.stoneGroup.children.filter((child) => child.name === OUTLINE_NAME && (child as THREE.Mesh).geometry === geometry),
        growth: renderer.growth,
        heightAt: (x, z) => renderer.floor.landAt(x, z),
        radius: this.host.radius(),
        budget: MINING_CONFIG.budget[level],
        createMaterial: () => {
          const material = this.host.createMaterial();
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
    if (mode.scene.cliffs) {
      this.panel?.say(mode.scene.stones > 0 ? 'Cliffs come next. The loose stones here can be mined.' : 'Cliffs come next. Choose a single rock or a cluster to mine.');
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
    this.settings = { ...this.settings, explode: 0 };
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
