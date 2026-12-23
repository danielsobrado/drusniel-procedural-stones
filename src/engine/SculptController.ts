import * as THREE from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  applyDab,
  buildAdjacency,
  isDragTool,
  mirrorDab,
  selectForDrag,
  type Adjacency,
  type BrushDab,
  type SculptTool,
  type Vector
} from '../sculpt/SculptBrush';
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
  readonly normal: Vector;
  readonly selections: readonly ReadonlyMap<number, number>[];
  /** Furthest the pointer has been from where it went down, in pixels. */
  travel: number;
}

interface Editing extends SculptTarget {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly adjacency: Adjacency;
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
  private stroke: Stroke | null = null;
  private showingOriginal = false;
  private edited = new Float32Array();

  public constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly camera: THREE.Camera,
    private readonly controls: OrbitControls,
    scene: THREE.Scene,
    private readonly onCommit: (layer: SculptLayer) => void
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

    const { signal } = this.listeners;
    // Capture phase: a stroke has to claim the pointer before the orbit controls do.
    const options = { signal, capture: true };
    canvas.addEventListener('pointerdown', (event) => this.begin(event), options);
    canvas.addEventListener('pointermove', (event) => this.move(event), options);
    canvas.addEventListener('pointerup', (event) => this.end(event), options);
    canvas.addEventListener('pointercancel', (event) => this.end(event), options);
  }

  public attach(target: SculptTarget | null, brush: BrushState | null): void {
    this.release();
    this.showingOriginal = false;
    this.brush = brush;
    this.ring.visible = false;
    if (target === null || brush === null) {
      this.editing = null;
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
  }

  public setBrush(brush: BrushState | null): void {
    this.brush = brush;
  }

  /** Whether a stone is ready for the brush. */
  public get active(): boolean {
    return this.editing !== null;
  }

  public hideRing(): void {
    this.ring.visible = false;
  }

  /** Show the stone without its edits, or bring the edits back. */
  public showOriginal(shown: boolean): void {
    const { editing } = this;
    if (editing === null || shown === this.showingOriginal) {
      return;
    }
    this.showingOriginal = shown;
    this.hideRing();
    if (shown) {
      this.edited = editing.positions.slice();
      editing.positions.set(editing.base.positions);
    } else {
      editing.positions.set(this.edited);
    }
    this.refresh(editing);
  }

  public dispose(): void {
    this.listeners.abort();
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
    const hit = this.hit();
    if (hit?.face == null) {
      return;
    }
    event.stopImmediatePropagation();
    this.controls.enabled = false;
    this.canvas.setPointerCapture(event.pointerId);

    const local = editing.mesh.worldToLocal(hit.point.clone());
    const normal = toVector(hit.face.normal);
    const radius = brush.radius / editing.mesh.scale.x;
    const centres = brush.symmetry ? [local, local.clone().setX(-local.x)] : [local];
    this.stroke = {
      pointer: event,
      travel: 0,
      before: editing.positions.slice(),
      plane: new THREE.Plane().setFromNormalAndCoplanarPoint(
        this.camera.getWorldDirection(new THREE.Vector3()).negate(),
        hit.point
      ),
      last: hit.point.clone(),
      normal,
      selections: isDragTool(brush.tool)
        ? centres.map((centre) =>
            selectForDrag(editing.positions, brush.tool, toVector(centre), radius)
          )
        : []
    };
    if (!isDragTool(brush.tool)) {
      this.dab(local, normal);
    }
  }

  private move(event: PointerEvent): void {
    const { editing, brush, stroke } = this;
    if (editing === null || brush === null || this.showingOriginal) {
      return;
    }
    if (stroke === null) {
      if (event.pointerType !== 'touch' && event.buttons === 0) {
        this.aim(event);
        this.showRing(this.hit(), brush.radius);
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
      this.drag(editing, brush, stroke);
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
    if (editing === null || stroke === null || event.pointerId !== stroke.pointer.pointerId) {
      return;
    }
    event.stopImmediatePropagation();
    this.release();
    this.ring.visible = event.pointerType !== 'touch' && this.ring.visible;
    this.commit(editing);
  }

  private release(): void {
    if (this.stroke !== null) {
      this.stroke = null;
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
      this.refresh(editing);
    } else {
      this.commit(editing);
    }
  }

  private commit(editing: Editing): void {
    const { base, key, positions } = editing;
    this.onCommit(encodeSculpt(key, positions.map((value, index) => value - base.positions[index])));
  }

  private drag(editing: Editing, brush: BrushState, stroke: Stroke): void {
    const point = this.raycaster.ray.intersectPlane(stroke.plane, new THREE.Vector3());
    if (point === null) {
      return;
    }
    const from = editing.mesh.worldToLocal(stroke.last.clone());
    const travel = editing.mesh.worldToLocal(point.clone()).sub(from);
    stroke.last.copy(point);
    const dab: BrushDab = {
      tool: brush.tool,
      centre: [0, 0, 0],
      normal: stroke.normal,
      radius: brush.radius,
      strength: brush.strength,
      drag: toVector(travel)
    };
    stroke.selections.forEach((selection, index) => {
      applyDab(editing.positions, editing.adjacency, index === 0 ? dab : mirrorDab(dab), selection);
    });
    this.refresh(editing);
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
      strength: brush.strength,
      drag: [0, 0, 0]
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
