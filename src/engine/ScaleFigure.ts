import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { WALK_CONFIG } from '../config/walkConfig';

export const FIGURE_NAME = 'scale-figure';

const IDLE_CLIP = 'Idle';
/** Turned towards the rock, a little off the camera axis. */
export const FACING = 2.6;

export interface FigurePosition {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** A person standing in the scene, so the size of the rocks can be read. */
export class ScaleFigure {
  private readonly group = new THREE.Group();
  private loading: Promise<void> | null = null;

  /** Stand in the given scene, or leave it when there is no position. */
  public show(parent: THREE.Object3D, position: FigurePosition | undefined): void {
    if (position === undefined) {
      this.group.removeFromParent();
      return;
    }
    this.group.position.set(position.x, position.y, position.z);
    this.group.rotation.y = FACING;
    parent.add(this.group);
    this.loading ??= this.load().catch((error: unknown) => {
      this.loading = null;
      console.error('The scale figure could not be loaded.', error);
    });
  }

  private async load(): Promise<void> {
    const { model, modelScale } = WALK_CONFIG.walker;
    const { scene, animations } = await new GLTFLoader().loadAsync(model);
    scene.scale.setScalar(modelScale);
    scene.traverse((object) => {
      object.name = object instanceof THREE.Mesh ? FIGURE_NAME : object.name;
      object.castShadow = true;
      object.receiveShadow = true;
    });
    const idle = animations.find(({ name }) => name === IDLE_CLIP);
    if (idle !== undefined) {
      const mixer = new THREE.AnimationMixer(scene);
      mixer.clipAction(idle).play();
      mixer.update(0);
    }
    this.group.add(scene);
  }
}
