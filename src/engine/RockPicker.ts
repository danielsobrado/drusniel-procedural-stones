import * as THREE from 'three';

interface Press {
  readonly id: number;
  readonly x: number;
  readonly y: number;
}

/** The place of a rock in its scene, which its meshes share. */
export function placeOf(mesh: THREE.Object3D, index: number): number {
  return (mesh.userData.place as number | undefined) ?? index;
}

/** Tells a press on a rock from the drags and pinches that move the camera. */
export class RockPicker {
  private readonly raycaster = new THREE.Raycaster();
  private press: Press | null = null;

  /**
   * `stones` returns what can be picked, or null while nothing can. `onPick`
   * gets the mesh that was hit, or null for a press beside every rock.
   */
  public constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly camera: THREE.Camera,
    private readonly travel: number,
    private readonly stones: () => THREE.Mesh[] | null,
    private readonly onPick: (mesh: THREE.Object3D | null) => void
  ) {
    canvas.addEventListener('pointerdown', (event) => this.begin(event));
    canvas.addEventListener('pointermove', (event) => this.move(event));
    canvas.addEventListener('pointerup', (event) => this.end(event));
    canvas.addEventListener('pointercancel', () => {
      this.press = null;
    });
  }

  private begin({ isPrimary, button, pointerId, clientX, clientY }: PointerEvent): void {
    // A second finger turns the press into a camera gesture.
    this.press = isPrimary && button === 0 ? { id: pointerId, x: clientX, y: clientY } : null;
  }

  private move({ pointerId, clientX, clientY }: PointerEvent): void {
    const { press } = this;
    if (press?.id === pointerId && Math.hypot(clientX - press.x, clientY - press.y) > this.travel) {
      this.press = null;
    }
  }

  private end(event: PointerEvent): void {
    const pressed = this.press?.id === event.pointerId;
    this.press = null;
    const stones = pressed ? this.stones() : null;
    if (stones === null) {
      return;
    }
    const bounds = this.canvas.getBoundingClientRect();
    this.raycaster.setFromCamera(
      new THREE.Vector2(
        ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
        1 - ((event.clientY - bounds.top) / bounds.height) * 2
      ),
      this.camera
    );
    this.onPick(this.raycaster.intersectObjects(stones, false)[0]?.object ?? null);
  }
}
