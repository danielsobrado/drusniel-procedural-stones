import * as THREE from 'three';
import { MINING_CONFIG } from '../config/miningConfig';
import { createToolModel, TOOL_MODELS } from './toolModels';

const FADE = 7;

/** The tool in the player's hands: where it is and how it swings. */
export class MineTool {
  public readonly group = new THREE.Group();
  private readonly models = new Map<string, THREE.Group>();
  private readonly beam: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>;
  private shown: string | null = null;
  private size = 0;
  private wanted = 0;
  private readonly rest = new THREE.Vector3();
  private readonly aim = { point: new THREE.Vector3(), matrix: new THREE.Matrix4(), back: new THREE.Vector3(), turn: new THREE.Quaternion() };
  private roll = 0;

  public constructor() {
    this.group.visible = false;
    for (const key of TOOL_MODELS) {
      const model = createToolModel(key);
      model.visible = false;
      this.models.set(key, model);
      this.group.add(model);
    }
    this.beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.006, 0.011, 0.8, 10, 1, true),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0.7, 2.6, 3.2), transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    this.beam.rotation.x = Math.PI / 2;
    this.beam.position.z = 0.4;
    this.beam.raycast = () => undefined;
    this.beam.visible = false;
    this.group.add(this.beam);
  }

  public choose(tool: string): void {
    this.shown = tool;
    this.models.forEach((model, key) => {
      model.visible = key === tool;
    });
  }

  /** Hold the tool to a spot on the rock, between the player and the surface. */
  public point(at: THREE.Vector3, normal: THREE.Vector3, camera: THREE.Camera): void {
    const { point, back, matrix, turn } = this.aim;
    point.copy(at);
    // Half from the player and half square to the face, never from below.
    back.copy(camera.position).sub(at).normalize().multiplyScalar(1.1).add(normal);
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
    // Well to the side of the eye, so that the arc of a swing shows.
    back.addScaledVector(right, 0.85);
    back.y = Math.max(back.y, 0.12);
    back.normalize();
    matrix.lookAt(back, this.rest.set(0, 0, 0), THREE.Object3D.DEFAULT_UP);
    turn.setFromRotationMatrix(matrix);
    this.wanted = 1;
    if (this.size < 0.05) {
      this.group.position.copy(point);
      this.group.quaternion.copy(turn);
    }
  }

  public putAway(): void {
    this.wanted = 0;
  }

  public get busy(): boolean {
    return this.size > 0.01 || this.wanted > 0;
  }

  /**
   * `angle` is how far a swung tool is drawn back from where it lands, in radians;
   * `working` is for tools that bite for as long as they are held, `ringing` the tremble of a handle.
   */
  public advance(elapsed: number, angle: number | null, working: boolean, ringing = 0): void {
    this.size += (this.wanted - this.size) * Math.min(1, elapsed * FADE * (this.wanted > this.size ? 3 : 1));
    this.group.visible = this.size > 0.02 && this.shown !== null;
    if (!this.group.visible || this.shown === null) {
      this.beam.visible = false;
      return;
    }
    const { point, turn } = this.aim;
    const follow = Math.min(1, elapsed * 26);
    this.group.position.lerp(point, follow);
    this.group.quaternion.slerp(turn, follow);
    this.group.scale.setScalar(this.size);
    const model = this.models.get(this.shown)!;
    model.position.set(0, 0, 0);
    model.rotation.set(0, 0, 0);
    if (MINING_CONFIG.tools[this.shown].kind === 'swing') {
      this.pose(model, angle ?? MINING_CONFIG.swing.rest);
      model.rotation.z = ringing;
    } else if (working) {
      this.roll += elapsed * 60;
      // A drill hammers back and forth and pulls at the hands; a beam only hums.
      const drill = this.shown === 'drill';
      const shake = drill ? 0.0035 : 0.0012;
      model.position.set(Math.sin(this.roll * 1.7) * shake, Math.cos(this.roll * 2.3) * shake, drill ? Math.abs(Math.sin(this.roll * 3)) * 0.016 : 0);
      model.rotation.set(drill ? Math.sin(this.roll * 0.9) * 0.012 : 0, drill ? Math.cos(this.roll * 0.7) * 0.01 : 0, Math.sin(this.roll) * 0.004);
    } else {
      model.position.z = this.shown === 'drill' ? 0.12 : 0;
    }
    const lit = this.shown === 'beam' && working;
    this.beam.visible = lit;
    const flicker = 0.85 + Math.random() * 0.3;
    this.beam.scale.set(flicker, 1, flicker);
  }

  /** Turn a swung tool about the player's grip, a handle's length below its head. */
  private pose(model: THREE.Group, angle: number): void {
    const grip = -MINING_CONFIG.swing.handle;
    // The arms go up with it, so that the head comes down from above.
    const lifted = 1 - Math.cos(angle);
    model.position.set(0, grip * lifted + 0.68 * lifted, -grip * Math.sin(angle) * 0.8);
    model.rotation.x = angle;
  }

  public dispose(): void {
    this.group.removeFromParent();
    this.group.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        (object.geometry as THREE.BufferGeometry).dispose();
        (object.material as THREE.Material).dispose();
      }
    });
  }
}
