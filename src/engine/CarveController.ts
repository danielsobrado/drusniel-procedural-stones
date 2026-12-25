import * as THREE from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CARVING_CONFIG, type CarveKind } from '../config/carvingConfig';
import { INTERFACE_CONFIG } from '../config/interfaceConfig';
import { carveAt, type Carve } from '../world/stones/carve/Carve';
import { suggestCarves, type RockHit } from '../world/stones/carve/suggestCarves';
import { carveOutline } from './carveOutline';
import { SculptHandles } from './SculptHandles';

/** Floors this near to the ground are taken down to it, in metres. */
const GROUND = 0.9;
/** Height over the floor of an opening at which a tap is taken to have hit it, as a share. */
const EYE = 0.4;

export interface CarveHost {
  /** Rock that can be carved, as it stands. */
  rocks(): readonly THREE.Mesh[];
  extent(): { readonly radius: number; readonly height: number };
  carves(): readonly Carve[];
  change(carves: readonly Carve[], selected: number | null): void;
  select(index: number | null): void;
}

interface Press {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  /** The carving whose dot is held, or its size, or nothing. */
  readonly held: number | 'reach' | null;
  moved: boolean;
}

const directionOut = ({ face, object }: THREE.Intersection): THREE.Vector3 =>
  (face?.normal.clone() ?? new THREE.Vector3(0, 0, 1)).transformDirection(object.matrixWorld);

/** Puts carvings where the rock is tapped, and moves and sizes them by their handles. */
export class CarveController {
  private readonly raycaster = new THREE.Raycaster();
  private readonly listeners = new AbortController();
  private readonly handles: SculptHandles;
  private readonly outline = new THREE.LineSegments(
    new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial({ color: INTERFACE_CONFIG.sculpting.colors.gravity, depthTest: false, toneMapped: false, transparent: true, opacity: 0.9 })
  );
  private readonly turn = (): void => this.handles.update();
  private kind: CarveKind | null = null;
  private selected: number | null = null;
  private press: Press | null = null;
  /** The selected carving while it is moved or sized. */
  private ghost: Carve | null = null;

  public constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly camera: THREE.Camera,
    private readonly controls: OrbitControls,
    scene: THREE.Scene,
    private readonly host: CarveHost
  ) {
    this.handles = new SculptHandles(canvas, camera);
    this.outline.renderOrder = 9;
    this.outline.frustumCulled = false;
    this.outline.raycast = () => undefined;
    this.outline.visible = false;
    scene.add(this.handles.group, this.outline);
    controls.addEventListener('change', this.turn);
    const options = { signal: this.listeners.signal, capture: true };
    canvas.addEventListener('pointerdown', (event) => this.begin(event), options);
    canvas.addEventListener('pointermove', (event) => this.move(event), options);
    canvas.addEventListener('pointerup', (event) => this.end(event), options);
    canvas.addEventListener('pointercancel', () => this.cancel(), options);
  }

  /** Work with a kind of carving, or stop when there is none. */
  public show(kind: CarveKind | null, selected: number | null): void {
    this.kind = kind;
    this.selected = selected;
    this.ghost = null;
    this.draw();
  }

  /** Show the selected carving as it would be. */
  public preview(carve: Carve): void {
    this.ghost = carve;
    this.draw();
  }

  /** Carvings of a kind where they suit the rock. */
  public suggest(kind: CarveKind, seed: number): Carve[] {
    const { radius, height } = this.host.extent();
    const { position } = this.camera;
    return suggestCarves(
      kind,
      { radius, height, facing: Math.atan2(position.x, position.z), cast: (from, to) => this.cast(new THREE.Vector3(...from), new THREE.Vector3(...to)) },
      seed
    );
  }

  public dispose(): void {
    this.listeners.abort();
    this.controls.removeEventListener('change', this.turn);
    this.handles.dispose();
    this.outline.removeFromParent();
    this.outline.geometry.dispose();
    this.outline.material.dispose();
  }

  /** Every surface between two places, met from either end. */
  private cast(from: THREE.Vector3, to: THREE.Vector3): RockHit[] {
    const hits = [[from, to] as const, [to, from] as const].flatMap(([start, end]) => {
      this.raycaster.set(start, end.clone().sub(start).normalize());
      this.raycaster.far = start.distanceTo(end);
      return this.raycaster.intersectObjects([...this.host.rocks()], false);
    });
    this.raycaster.far = Infinity;
    return hits
      .sort((a, b) => a.point.distanceTo(from) - b.point.distanceTo(from))
      .map((hit) => ({ point: hit.point.toArray(), normal: directionOut(hit).toArray() }));
  }

  private hitAt({ clientX, clientY }: PointerEvent): THREE.Intersection | undefined {
    const bounds = this.canvas.getBoundingClientRect();
    this.raycaster.setFromCamera(new THREE.Vector2(((clientX - bounds.left) / bounds.width) * 2 - 1, 1 - ((clientY - bounds.top) / bounds.height) * 2), this.camera);
    return this.raycaster.intersectObjects([...this.host.rocks()], false)[0];
  }

  /** The carving that belongs where the rock was hit, with the numbers of one that is moved there. */
  private placed(kind: CarveKind, hit: THREE.Intersection, like?: Carve): Carve {
    const out = directionOut(hit);
    const { height } = like ?? CARVING_CONFIG.kinds[kind].start;
    const [x, y, z] = hit.point.toArray();
    const floor = kind === 'opening' ? y - height * EYE : y;
    // A flat face tells nothing about the way in, so that is away from the viewer.
    const inward = Math.hypot(out.x, out.z) < 0.25 ? this.camera.getWorldDirection(new THREE.Vector3()) : out.negate();
    const { width, depth, turn } = like ?? CARVING_CONFIG.kinds[kind].start;
    return carveAt(kind, [x, kind === 'opening' && floor < GROUND ? 0 : floor, z], (Math.atan2(inward.x, inward.z) * 180) / Math.PI, { width, height, depth, turn });
  }

  private begin(event: PointerEvent): void {
    if (this.kind === null || !event.isPrimary || event.button !== 0) {
      // Another finger makes it a gesture of the camera.
      this.cancel();
      return;
    }
    const held = this.handles.at(event);
    this.press = { id: event.pointerId, x: event.clientX, y: event.clientY, held, moved: false };
    if (held === null) {
      return;
    }
    event.stopImmediatePropagation();
    this.controls.enabled = false;
    this.canvas.setPointerCapture(event.pointerId);
    if (typeof held === 'number' && held !== this.selected) {
      this.host.select(held);
    }
  }

  private move(event: PointerEvent): void {
    const { press } = this;
    if (press === null || press.id !== event.pointerId) {
      return;
    }
    press.moved ||= Math.hypot(event.clientX - press.x, event.clientY - press.y) > INTERFACE_CONFIG.limits.tapTravel;
    if (press.held === null || !press.moved || this.selected === null) {
      return;
    }
    event.stopImmediatePropagation();
    const carve = this.ghost ?? this.host.carves()[this.selected];
    if (press.held === 'reach') {
      const share = (this.handles.reachTo(event) * 2) / carve.width;
      this.ghost = carveAt(carve.kind, carve.at, carve.yaw, { ...carve, width: carve.width * share, height: carve.kind === 'opening' ? carve.height * share : carve.height });
    } else {
      const hit = this.hitAt(event);
      this.ghost = hit === undefined ? carve : this.placed(carve.kind, hit, carve);
    }
    this.draw();
  }

  private end(event: PointerEvent): void {
    const { press, ghost, kind } = this;
    if (press === null || press.id !== event.pointerId) {
      return;
    }
    this.cancel();
    const carves = [...this.host.carves()];
    if (press.held !== null) {
      event.stopImmediatePropagation();
      if (ghost !== null && this.selected !== null) {
        carves[this.selected] = ghost;
        this.host.change(carves, this.selected);
      }
      return;
    }
    const hit = press.moved || kind === null ? undefined : this.hitAt(event);
    if (hit !== undefined) {
      this.host.change([...carves, this.placed(kind!, hit)], carves.length);
    }
  }

  private cancel(): void {
    if (this.press !== null) {
      this.press = null;
      this.ghost = null;
      this.controls.enabled = true;
      this.draw();
    }
  }

  private draw(): void {
    const carves = this.kind === null ? [] : this.host.carves().map((carve, index) => (index === this.selected && this.ghost !== null ? this.ghost : carve));
    const chosen = this.selected === null ? undefined : carves[this.selected];
    this.outline.visible = chosen !== undefined;
    if (this.kind === null) {
      this.handles.hide();
      return;
    }
    if (chosen !== undefined) {
      this.outline.geometry.dispose();
      this.outline.geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(carveOutline(chosen), 3));
      this.handles.park(new THREE.Vector3(...chosen.at));
    }
    this.handles.hold(this.selected);
    this.handles.show(carves.map(({ at }) => new THREE.Vector3(...at)), chosen === undefined ? null : chosen.width / 2, false);
  }
}
