import * as THREE from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { CameraView } from '../app/ProjectState';

const FLIGHT_MS = 380;
/** Straight down is singular for orbit controls, so the top view leans a little. */
const TOP_LEAN = 0.001;
const SIDE_LIFT = 0.12;

const DIRECTIONS: Readonly<Record<string, readonly [number, number, number]>> = {
  front: [0, SIDE_LIFT, 1],
  right: [1, SIDE_LIFT, 0],
  back: [0, SIDE_LIFT, -1],
  left: [-1, SIDE_LIFT, 0],
  top: [0, 1, TOP_LEAN]
};

/** Named views, bookmarks and the flights between them. */
export class CameraRig {
  private frame = 0;

  public constructor(
    private readonly camera: THREE.PerspectiveCamera,
    private readonly controls: OrbitControls
  ) {
    controls.addEventListener('start', () => this.stop());
  }

  public view(): CameraView {
    return { position: this.camera.position.toArray(), target: this.controls.target.toArray() };
  }

  /** Look at the present target from one of the named sides. */
  public look(side: string): void {
    const { target } = this.controls;
    const distance = this.camera.position.distanceTo(target);
    const position = new THREE.Vector3(...DIRECTIONS[side])
      .normalize()
      .multiplyScalar(distance)
      .add(target);
    this.fly({ position: position.toArray(), target: target.toArray() });
  }

  /** Move over to another point, keeping the bearing and distance. */
  public shift(target: THREE.Vector3): void {
    const position = this.camera.position.clone().sub(this.controls.target).add(target);
    this.fly({ position: position.toArray(), target: target.toArray() });
  }

  public set({ position, target }: CameraView): void {
    this.stop();
    this.camera.position.fromArray(position);
    this.controls.target.fromArray(target);
    this.controls.update();
  }

  /** Step back or closer with a scene that grew or shrank round the origin. */
  public scale(ratio: number): void {
    this.stop();
    this.camera.position.multiplyScalar(ratio);
    this.controls.target.multiplyScalar(ratio);
    this.controls.update();
  }

  /** Swing round the target, so a flight never cuts through the stone. */
  public fly({ position, target }: CameraView): void {
    this.stop();
    const fromTarget = this.controls.target.clone();
    const toTarget = new THREE.Vector3(...target);
    const from = new THREE.Spherical().setFromVector3(this.camera.position.clone().sub(fromTarget));
    const to = new THREE.Spherical().setFromVector3(new THREE.Vector3(...position).sub(toTarget));
    const turn = Math.atan2(Math.sin(to.theta - from.theta), Math.cos(to.theta - from.theta));
    const started = performance.now();
    const step = (time: number): void => {
      const share = Math.min(1, Math.max(0, (time - started) / FLIGHT_MS));
      const eased = 1 - (1 - share) ** 3;
      const place = new THREE.Spherical(
        THREE.MathUtils.lerp(from.radius, to.radius, eased),
        THREE.MathUtils.lerp(from.phi, to.phi, eased),
        from.theta + turn * eased
      );
      this.controls.target.lerpVectors(fromTarget, toTarget, eased);
      this.camera.position.setFromSpherical(place).add(this.controls.target);
      this.frame = share < 1 ? requestAnimationFrame(step) : 0;
    };
    this.frame = requestAnimationFrame(step);
  }

  private stop(): void {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }
}
