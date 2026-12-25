import * as THREE from 'three';
import type { StageDressing } from '../dressing/StageDressing';
import type { BuiltLevels } from '../preview/LevelStore';
import { levelAt } from '../stones/DetailLevels';
import { FIGURE_NAME } from './ScaleFigure';

/** Place, normal, colour and texture coordinates of a vertex, and the three corners of a triangle, as they are uploaded. */
const VERTEX_BYTES = 44;
const TRIANGLE_BYTES = 6;

/** A level by its place in the list, or the one that suits the distance. */
export type LevelChoice = number | 'auto';

export interface ShownLevel {
  readonly index: number;
  readonly triangles: number;
  readonly vertices: number;
  /** Room that an exported mesh of this level takes on the graphics card. */
  readonly bytes: number;
  /** Metres from the camera to the middle of the scene. */
  readonly distance: number;
}

interface Stand {
  readonly group: THREE.Group;
  shade: StageDressing | null;
}

/** Shows one level of detail in the place of the stones on stage. */
export class LevelView {
  private built: BuiltLevels | null = null;
  private stands: Stand[] = [];
  private hidden: THREE.Object3D[] = [];
  private choice: LevelChoice = 0;
  private shown = -1;
  private readonly middle = new THREE.Vector3();

  public constructor(
    private readonly stage: THREE.Group,
    private readonly camera: THREE.Camera,
    private readonly shade: (stones: readonly THREE.Mesh[]) => StageDressing,
    private readonly onShown: (level: ShownLevel) => void
  ) {}

  public get active(): boolean {
    return this.built !== null;
  }

  /** Whether the shade of the level on stage is baked. */
  public get settled(): boolean {
    return this.stands[this.shown]?.shade?.settled ?? true;
  }

  /** Put levels on stage in the present material, over whatever stands there. */
  public open(built: BuiltLevels, material: THREE.Material, choice: LevelChoice): void {
    this.close();
    this.built = built;
    this.choice = choice;
    this.hidden = this.stage.children.filter((child) => child.visible && !this.isFigure(child));
    this.hidden.forEach((child) => {
      child.visible = false;
    });
    this.stands = built.levels.map(({ meshes }, index) => {
      const group = new THREE.Group();
      group.name = `level-${index + 1}`;
      group.visible = false;
      group.add(
        ...meshes.map((source) => {
          const mesh = source.clone(false);
          mesh.material = material;
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          return mesh;
        })
      );
      this.stage.add(group);
      return { group, shade: null };
    });
    this.update();
  }

  public choose(choice: LevelChoice): void {
    this.choice = choice;
    this.update();
  }

  /** Follow the camera; call this whenever it has moved. */
  public update(): void {
    if (this.built === null) {
      return;
    }
    const { levels, size } = this.built;
    const distance = this.camera.position.distanceTo(this.stage.getWorldPosition(this.middle));
    const index = this.choice === 'auto' ? levelAt(levels, distance / size) : Math.min(this.choice, levels.length - 1);
    if (index !== this.shown) {
      this.shown = index;
      this.stands.forEach(({ group }, at) => {
        group.visible = at === index;
      });
      const stand = this.stands[index];
      this.stage.updateMatrixWorld(true);
      stand.shade ??= this.shade(stand.group.children as THREE.Mesh[]);
    }
    const { triangles, meshes } = levels[index];
    const vertices = meshes.reduce((sum, { geometry }) => sum + (geometry as THREE.BufferGeometry).getAttribute('position').count, 0);
    this.onShown({ index, distance, triangles, vertices, bytes: vertices * VERTEX_BYTES + triangles * TRIANGLE_BYTES });
  }

  /** Give the stage back to its own stones. The geometry stays with whoever built it. */
  public close(): void {
    this.stands.forEach(({ group, shade }) => {
      shade?.dispose();
      group.removeFromParent();
    });
    this.hidden.forEach((child) => {
      child.visible = true;
    });
    this.stands = [];
    this.hidden = [];
    this.built = null;
    this.shown = -1;
  }

  private isFigure(child: THREE.Object3D): boolean {
    let found = false;
    child.traverse(({ name }) => {
      found ||= name === FIGURE_NAME;
    });
    return found;
  }
}
