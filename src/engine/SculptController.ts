import * as THREE from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  applyDab,
  buildAdjacency,
  isDragTool,
  mirrorDab,
  nearestVertex,
  type Adjacency,
  type BrushDab,
  type SculptTool,
  type Vector
} from '../sculpt/SculptBrush';
import { applyPull, centreOfGravity, findLumps, nearestLump, type Grip, type Lump, type Pull } from '../sculpt/SculptPull';
import { INTERFACE_CONFIG } from '../config/interfaceConfig';
import { SculptHandles } from './SculptHandles';
import { encodeSculpt } from '../sculpt/SculptCodec';
import type { SculptLayer } from '../sculpt/SculptMesh';
import type { SculptTarget } from '../stones/StonePreview';
import { computeSmoothNormals } from '../world/stones/MeshSignals';

const DAB_SPACING = 0.25;
const RING_SEGMENTS = 48;
const RING_LIFT = 0.01;
/** A second finger this soon after the first, or before it has moved, starts a camera gesture. */
const GESTURE_MS = 180;
const GESTURE_TRAVEL = 8;

export interface BrushState {
  readonly tool: SculptTool;
  readonly symmetry: boolean;
  readonly radius: number;
  readonly strength: number;
}

interface Stroke {
  readonly pointer: PointerEvent;
  /** Positions before the stroke, to take it back. */
  readonly before: Float32Array;
  readonly plane: THREE.Plane;
  readonly last: THREE.Vector3;
  /** Where a drag took hold, in body space, and what it holds. */
  readonly from: THREE.Vector3;
  readonly grip: Grip | null;
  /** Furthest the pointer has been from where it went down, in pixels. */
  travel: number;
}

/** The last thing that was pulled, which follows when the reach changes. */
interface Pulled {
  readonly before: Float32Array;
  pull: Pull;
}

/** Lumps and centre of gravity of the rock as it is. */
interface Masses {
  readonly lumps: readonly Lump[];
  readonly gravity: Vector;
}

interface Editing extends SculptTarget {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly adjacency: Adjacency;
}

type FaceHit = THREE.Intersection & { readonly face: THREE.Face };

/** Height of the lowest place of a rock. */
function footOf(positions: Float32Array): number {
  let foot = Infinity;
  for (let offset = 1; offset < positions.length; offset += 3) {
    foot = Math.min(foot, positions[offset]);
  }
  return foot;
}

const toVector = ({ x, y, z }: THREE.Vector3): Vector => [x, y, z];

/** Turns pointer strokes on the stone into brush dabs and commits the result. */
export class SculptController {
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private readonly ring: THREE.LineLoop;
  private readonly listeners = new AbortController();
  private editing: Editing | null = null;
  private brush: BrushState | null = null;
  private readonly turn = (): void => this.handles.update();
  private stroke: Stroke | null = null;
  private pulled: Pulled | null = null;
  private masses: Masses | null = null;
  /** A finger on the dot of the reach ring. */
  private resizing: number | null = null;
  private settling = 0;
  private readonly handles: SculptHandles;
  private showingOriginal = false;
  private edited = new Float32Array();

  public constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly camera: THREE.Camera,
    private readonly controls: OrbitControls,
    scene: THREE.Scene,
    private readonly onCommit: (layer: SculptLayer) => void,
    private readonly onReach: (reach: number) => void
  ) {
    const circle = new THREE.Path().absarc(0, 0, 1, 0, Math.PI * 2).getPoints(RING_SEGMENTS);
    this.ring = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(circle),
      new THREE.LineBasicMaterial({ color: '#ffe9a8', depthTest: false, toneMapped: false })
    );
    this.ring.renderOrder = 10;
    this.ring.visible = false;
    this.ring.raycast = () => undefined;
    scene.add(this.ring);
    this.handles = new SculptHandles(canvas, camera);
    scene.add(this.handles.group);
    controls.addEventListener('change', this.turn);

    const { signal } = this.listeners;
    // Capture phase: a stroke has to claim the pointer before the orbit controls do.
    const options = { signal, capture: true };
    canvas.addEventListener('pointerdown', (event) => this.begin(event), options);
    canvas.addEventListener('pointermove', (event) => this.move(event), options);
    canvas.addEventListener('pointerup', (event) => this.end(event), options);
    canvas.addEventListener('pointercancel', (event) => this.end(event), options);
    canvas.addEventListener('wheel', (event) => this.wheel(event), { ...options, passive: false });
  }

  public attach(target: SculptTarget | null, brush: BrushState | null): void {
    this.release();
    this.showingOriginal = false;
    this.brush = brush;
    this.ring.visible = false;
    this.pulled = null;
    this.masses = null;
    window.clearTimeout(this.settling);
    this.settling = 0;
    if (target === null || brush === null) {
      this.editing = null;
      this.handles.hide();
      return;
    }
    const { geometry } = target.mesh;
    const positions = geometry.getAttribute('position').array as Float32Array;
    this.editing = {
      ...target,
      positions,
      normals: geometry.getAttribute('normal').array as Float32Array,
      adjacency: buildAdjacency({ positions, indices: target.base.indices })
    };
    this.measure(this.editing);
    this.handles.park(target.mesh.localToWorld(new THREE.Vector3(...this.masses!.gravity)));
    this.showHandles();
  }

  /** Take on another brush. The last pull is made again with its reach, as long as the tool is the same. */
  public setBrush(brush: BrushState | null): void {
    const before = this.brush;
    this.brush = brush;
    if (this.editing === null || brush === null || before === null) {
      return;
    }
    if (brush.tool !== before.tool || brush.symmetry !== before.symmetry) {
      this.settle();
      this.pulled = null;
    } else if (brush.radius !== before.radius && this.pulled !== null) {
      this.pulled.pull = { ...this.pulled.pull, reach: brush.radius / this.editing.mesh.scale.x };
      this.carryOut(this.editing, this.pulled);
      if (this.stroke === null) {
        window.clearTimeout(this.settling);
        this.settling = window.setTimeout(() => this.settle(), INTERFACE_CONFIG.sculpting.settle);
      }
    }
    this.showHandles();
  }

  /** Keep a pull whose reach was changed after it was made. */
  public settle(): void {
    if (this.settling !== 0) {
      window.clearTimeout(this.settling);
      this.settling = 0;
      if (this.editing !== null) {
        this.commit(this.editing);
      }
    }
  }

  /** Whether a stone is ready for the brush. */
  public get active(): boolean {
    return this.editing !== null;
  }

  public hideRing(): void {
    this.ring.visible = false;
    this.handles.hide();
  }

  /** Show the stone without its edits, or bring the edits back. */
  public showOriginal(shown: boolean): void {
    const { editing } = this;
    if (editing === null || shown === this.showingOriginal) {
      return;
    }
    this.settle();
    this.showingOriginal = shown;
    this.hideRing();
    if (shown) {
      this.edited = editing.positions.slice();
      editing.positions.set(editing.base.positions);
    } else {
      editing.positions.set(this.edited);
      this.showHandles();
    }
    this.refresh(editing);
  }

  public dispose(): void {
    this.listeners.abort();
    this.controls.removeEventListener('change', this.turn);
    window.clearTimeout(this.settling);
    this.handles.dispose();
    this.ring.removeFromParent();
    this.ring.geometry.dispose();
    (this.ring.material as THREE.Material).dispose();
  }

  private aim(event: PointerEvent): void {
    const bounds = this.canvas.getBoundingClientRect();
    this.pointer.set(
      ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
      1 - ((event.clientY - bounds.top) / bounds.height) * 2
    );
    this.raycaster.setFromCamera(this.pointer, this.camera);
  }

  private hit(): THREE.Intersection | undefined {
    return this.editing === null
      ? undefined
      : this.raycaster.intersectObject(this.editing.mesh, false)[0];
  }

  private begin(event: PointerEvent): void {
    const { editing, brush } = this;
    if (this.stroke !== null && event.pointerType === 'touch') {
      this.yieldToGesture(this.stroke, event);
      return;
    }
    if (
      editing === null ||
      brush === null ||
      this.showingOriginal ||
      event.button !== 0 ||
      !event.isPrimary ||
      !event.isTrusted
    ) {
      return;
    }
    this.aim(event);
    const held = this.handles.at(event);
    if (held === 'reach') {
      this.claim(event);
      this.resizing = event.pointerId;
      return;
    }
    const hit = this.hit();
    if (held === null && hit?.face == null) {
      return;
    }
    this.settle();
    this.claim(event);
    if (isDragTool(brush.tool)) {
      this.takeHold(event, editing, brush, held, hit);
    } else if (hit?.face != null) {
      this.press(event, editing, brush, hit as FaceHit);
    }
  }

  private claim(event: PointerEvent): void {
    event.stopImmediatePropagation();
    this.controls.enabled = false;
    this.canvas.setPointerCapture(event.pointerId);
  }

  /** Begin to pull a handle, or the rock where it was touched. */
  private takeHold(event: PointerEvent, editing: Editing, brush: BrushState, held: number | null, hit: THREE.Intersection | undefined): void {
    const { lumps, gravity } = this.masses!;
    const touched = hit === undefined ? undefined : editing.mesh.worldToLocal(hit.point.clone());
    let grip: Grip;
    let from: THREE.Vector3;
    if (brush.tool === 'mass') {
      const index = held ?? nearestLump(lumps, toVector(touched!));
      const whole = index === lumps.length;
      from = held === null ? touched! : new THREE.Vector3(...(whole ? gravity : lumps[index].centre));
      grip = whole ? { kind: 'gravity', centre: gravity, foot: footOf(editing.positions) } : { kind: 'lump', lumps, index };
      this.handles.hold(index);
    } else {
      from = touched!;
      const centre = toVector(from);
      grip = brush.tool === 'grab'
        ? { kind: 'area', centre }
        : { kind: 'vertex', vertex: nearestVertex(editing.positions, centre), mirrored: nearestVertex(editing.positions, [-centre[0], centre[1], centre[2]]) };
    }
    this.ring.visible = false;
    const place = editing.mesh.localToWorld(from.clone());
    this.handles.park(place);
    this.showHandles();
    this.stroke = {
      pointer: event,
      travel: 0,
      before: editing.positions.slice(),
      plane: new THREE.Plane().setFromNormalAndCoplanarPoint(this.camera.getWorldDirection(new THREE.Vector3()).negate(), place),
      last: place,
      from,
      grip
    };
    this.pulled = {
      before: this.stroke.before,
      pull: { grip, travel: [0, 0, 0], reach: brush.radius / editing.mesh.scale.x, symmetry: brush.symmetry }
    };
  }

  /** Begin a stroke of a brush that works along the surface. */
  private press(event: PointerEvent, editing: Editing, brush: BrushState, hit: FaceHit): void {
    const local = editing.mesh.worldToLocal(hit.point.clone());
    this.pulled = null;
    this.handles.park(hit.point);
    this.stroke = { pointer: event, travel: 0, before: editing.positions.slice(), plane: new THREE.Plane(), last: hit.point.clone(), from: local, grip: null };
    this.showRing(hit, brush.radius);
    this.dab(local, toVector(hit.face.normal));
  }

  private move(event: PointerEvent): void {
    const { editing, brush, stroke } = this;
    if (editing === null || brush === null || this.showingOriginal) {
      return;
    }
    if (this.resizing !== null) {
      event.stopImmediatePropagation();
      if (event.pointerId === this.resizing) {
        this.onReach(this.handles.reachTo(event));
      }
      return;
    }
    if (stroke === null) {
      if (event.pointerType !== 'touch' && event.buttons === 0) {
        this.aim(event);
        const held = this.handles.at(event);
        this.canvas.style.cursor = held === null ? '' : held === 'reach' ? 'ew-resize' : 'grab';
        const ringed = held === null && brush.tool !== 'mass' && brush.tool !== 'vertex';
        this.showRing(ringed ? this.hit() : undefined, brush.radius);
      }
      return;
    }
    event.stopImmediatePropagation();
    if (event.pointerId !== stroke.pointer.pointerId) {
      return;
    }
    stroke.travel = Math.max(
      stroke.travel,
      Math.hypot(event.clientX - stroke.pointer.clientX, event.clientY - stroke.pointer.clientY)
    );
    this.aim(event);
    if (isDragTool(brush.tool)) {
      this.drag(editing, stroke);
      return;
    }
    const hit = this.hit();
    if (hit?.face == null || hit.point.distanceTo(stroke.last) < brush.radius * DAB_SPACING) {
      return;
    }
    stroke.last.copy(hit.point);
    this.showRing(hit, brush.radius);
    this.dab(editing.mesh.worldToLocal(hit.point.clone()), toVector(hit.face.normal));
  }

  private end(event: PointerEvent): void {
    const { editing, stroke } = this;
    if (event.pointerId === this.resizing) {
      event.stopImmediatePropagation();
      this.resizing = null;
      this.controls.enabled = true;
      return;
    }
    if (editing === null || stroke === null || event.pointerId !== stroke.pointer.pointerId) {
      return;
    }
    event.stopImmediatePropagation();
    this.release();
    this.ring.visible = event.pointerType !== 'touch' && this.ring.visible;
    if (this.pulled !== null && this.pulled.pull.travel.every((value) => value === 0)) {
      this.pulled = null;
      this.showHandles();
      return;
    }
    this.handles.park(stroke.last);
    this.commit(editing);
  }

  private release(): void {
    if (this.stroke !== null) {
      this.stroke = null;
      this.handles.hold(null);
      this.controls.enabled = true;
    }
  }

  /** Hand both fingers to the camera, keeping only strokes that had truly begun. */
  private yieldToGesture(stroke: Stroke, second: PointerEvent): void {
    const { editing } = this;
    this.release();
    this.hideRing();
    // The camera never saw the first finger go down, so tell it before the second.
    this.canvas.dispatchEvent(new PointerEvent('pointerdown', stroke.pointer));
    if (editing === null) {
      return;
    }
    if (second.timeStamp - stroke.pointer.timeStamp < GESTURE_MS || stroke.travel < GESTURE_TRAVEL) {
      editing.positions.set(stroke.before);
      this.pulled = null;
      this.refresh(editing);
      this.showHandles();
    } else {
      this.commit(editing);
    }
  }

  private commit(editing: Editing): void {
    const { base, key, positions } = editing;
    this.measure(editing);
    this.showHandles();
    this.onCommit(encodeSculpt(key, positions.map((value, index) => value - base.positions[index])));
  }

  private drag(editing: Editing, stroke: Stroke): void {
    const point = this.raycaster.ray.intersectPlane(stroke.plane, new THREE.Vector3());
    if (point === null || this.pulled === null) {
      return;
    }
    stroke.last.copy(point);
    const travel = toVector(editing.mesh.worldToLocal(point.clone()).sub(stroke.from));
    this.pulled.pull = { ...this.pulled.pull, travel };
    this.carryOut(editing, this.pulled);
    this.handles.park(point);
    this.showHandles();
  }

  private carryOut(editing: Editing, { before, pull }: Pulled): void {
    applyPull(editing.positions, before, pull);
    this.refresh(editing);
  }

  /** The wheel changes the reach while something is pulled, and with Shift at any time. */
  private wheel(event: WheelEvent): void {
    const { brush } = this;
    if (this.editing === null || brush === null || (this.stroke === null && !event.shiftKey)) {
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    // Shift turns the wheel sideways in some browsers.
    this.onReach(brush.radius * Math.exp(-(event.deltaY || event.deltaX) * INTERFACE_CONFIG.sculpting.wheel));
  }

  private measure({ positions, base }: Editing): void {
    const mesh = { positions, indices: base.indices };
    this.masses = { lumps: findLumps(mesh, INTERFACE_CONFIG.sculpting.lumps), gravity: centreOfGravity(mesh) };
  }

  private showHandles(): void {
    const { editing, brush, masses } = this;
    if (editing === null || brush === null || masses === null || this.showingOriginal) {
      this.handles.hide();
      return;
    }
    const inScene = (place: Vector): THREE.Vector3 => editing.mesh.localToWorld(new THREE.Vector3(...place));
    const dots = brush.tool === 'mass' ? [...masses.lumps.map(({ centre }) => inScene(centre)), inScene(masses.gravity)] : [];
    this.handles.show(dots, brush.tool === 'mass' || brush.tool === 'vertex' ? null : brush.radius);
  }

  private dab(centre: THREE.Vector3, normal: Vector): void {
    const { editing, brush } = this;
    if (editing === null || brush === null) {
      return;
    }
    const dab: BrushDab = {
      tool: brush.tool,
      centre: toVector(centre),
      normal,
      radius: brush.radius / editing.mesh.scale.x,
      strength: brush.strength
    };
    applyDab(editing.positions, editing.adjacency, dab);
    if (brush.symmetry) {
      applyDab(editing.positions, editing.adjacency, mirrorDab(dab));
    }
    this.refresh(editing);
  }

  private refresh({ mesh, base, positions, normals }: Editing): void {
    computeSmoothNormals({ positions, indices: base.indices }, normals);
    mesh.geometry.getAttribute('position').needsUpdate = true;
    mesh.geometry.getAttribute('normal').needsUpdate = true;
    mesh.geometry.computeBoundingSphere();
  }

  private showRing(hit: THREE.Intersection | undefined, radius: number): void {
    this.ring.visible = hit?.face != null;
    if (hit?.face == null || this.editing === null) {
      return;
    }
    const normal = hit.face.normal.clone().transformDirection(this.editing.mesh.matrixWorld);
    this.ring.position.copy(hit.point).addScaledVector(normal, RING_LIFT);
    this.ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);
    this.ring.scale.setScalar(radius);
  }
}
