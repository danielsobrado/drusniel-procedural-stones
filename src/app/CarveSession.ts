import type * as THREE from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CARVE_KINDS, CARVING_CONFIG, type CarveKind, type CarveNumber } from '../config/carvingConfig';
import { isCaveId, isFormationId } from '../config/formationConfig';
import { CarveController } from '../engine/CarveController';
import { CarveBar } from '../ui/CarveBar';
import { carveAt, carvesAtSize, type Carve } from '../world/stones/carve/Carve';
import type { AppState } from './AppState';
import { stageSize, type ProjectState } from './ProjectState';

export interface CarveStage {
  readonly canvas: HTMLCanvasElement;
  readonly camera: THREE.Camera;
  readonly controls: OrbitControls;
  readonly scene: THREE.Scene;
  readonly viewport: HTMLElement;
  /** Rock on stage, without homes and trails. */
  rocks(): readonly THREE.Mesh[];
  extent(): { readonly radius: number; readonly height: number };
  say(message: string): void;
  /** Called when carving begins and ends. */
  onActive(active: boolean): void;
  wake(): void;
}

/** Whether a project shows rock that can be carved: a whole formation, as caves are carved by nature. */
export function canCarve({ mode, archetype }: ProjectState): boolean {
  return mode === 'cluster' && isFormationId(archetype) && !isCaveId(archetype);
}

/** Carving the formation on stage: what is picked, and how it gets into the project. */
export class CarveSession {
  private readonly controller: CarveController;
  private readonly bar: CarveBar;
  private kind: CarveKind | null = null;
  private lastKind: CarveKind = CARVE_KINDS[0];
  private selected: number | null = null;
  private tries = 0;

  public constructor(private readonly stage: CarveStage, private readonly state: AppState) {
    const { canvas, camera, controls, scene, viewport } = stage;
    this.controller = new CarveController(canvas, camera, controls, scene, {
      rocks: () => stage.rocks(),
      extent: () => stage.extent(),
      carves: () => this.carves,
      change: (carves, selected) => this.change(carves, selected),
      select: (index) => this.select(index)
    });
    this.bar = new CarveBar(viewport, {
      onKind: (kind) => {
        this.kind = this.lastKind = kind;
        this.select(null);
      },
      onSuggest: () => this.suggest(),
      onNumber: (key, value, done) => this.setNumber(key, value, done),
      onRemove: () => this.change(this.carves.filter((_, index) => index !== this.selected), null),
      onDone: () => this.leave()
    });
  }

  public get active(): boolean {
    return this.kind !== null;
  }

  public enter(): void {
    this.kind = this.lastKind;
    this.selected = null;
    this.stage.onActive(true);
    this.render();
  }

  public leave(): void {
    if (this.active) {
      this.kind = null;
      this.stage.onActive(false);
      this.render();
    }
  }

  /** Follow the project, which may have been undone or replaced. */
  public follow(): void {
    if (!this.active) {
      return;
    }
    if (!canCarve(this.state.state)) {
      this.leave();
      return;
    }
    if (this.selected !== null && this.selected >= this.carves.length) {
      this.selected = null;
    }
    this.render();
  }

  private get carves(): readonly Carve[] {
    const { state } = this.state;
    return carvesAtSize(state.formation.carves ?? [], stageSize(state));
  }

  private change(carves: readonly Carve[], selected: number | null): void {
    if (carves.length > CARVING_CONFIG.most) {
      this.stage.say(`A scene holds ${CARVING_CONFIG.most} carvings at most. Fill one in again first.`);
      return;
    }
    this.selected = selected;
    this.state.update('formation', (draft) => {
      draft.formation.carves = carvesAtSize(carves, 1 / stageSize(draft));
    });
  }

  private select(index: number | null): void {
    this.selected = index;
    this.render();
  }

  private setNumber(key: CarveNumber, value: number, done: boolean): void {
    const { selected } = this;
    const carve = selected === null ? undefined : this.carves[selected];
    if (carve === undefined) {
      return;
    }
    const changed = carveAt(carve.kind, carve.at, carve.yaw, { ...carve, [key]: value });
    if (done) {
      this.change(this.carves.map((other, index) => (index === selected ? changed : other)), selected);
    } else {
      this.controller.preview(changed);
      this.bar.render(this.kind!, changed);
      this.stage.wake();
    }
  }

  private suggest(): void {
    this.tries += 1;
    const found = this.controller.suggest(this.lastKind, this.state.state.seed + this.tries - 1);
    if (found.length === 0) {
      this.stage.say('No good place was found. Tap the rock instead.');
      return;
    }
    this.change([...this.carves, ...found].slice(0, CARVING_CONFIG.most), null);
  }

  private render(): void {
    this.controller.show(this.kind, this.selected);
    this.bar.render(this.lastKind, this.selected === null ? undefined : this.carves[this.selected]);
    this.stage.wake();
  }
}
