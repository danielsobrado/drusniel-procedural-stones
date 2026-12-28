import { veinKind } from '../library/three/StoneGeometryAdapter';
import * as THREE from 'three';
import type { CliffMine, RockBuilder } from '../library/three/RockBuilder';
import type { Obstacle } from '../mining/BreakAnimator';
import type { CellMesh } from '../mining/cliffs/cellMesh';
import type { CliffPiece, FormationBiteResult, FormationChange, FormationDamage, FormationSource } from '../mining/cliffs/MinedFormation';
import type { Strike } from '../mining/MiningTypes';
import type { MineMaterial } from './MineMaterial';
import type { SkinCarrier } from './SkinCarrier';
import { solidFromStage, stageGeometry, type RockLook } from './StageSolid';

/** A formation on stage, with its meshes in the order they were made. */
export interface CliffStage {
  readonly source: FormationSource;
  readonly stones: readonly THREE.Mesh[];
  /** Follows what is left of the stage's own skin. */
  readonly carrier?: SkinCarrier;
  /** Clear ice, in which cracks are seen as sheets: how bright they are in the light of the place. */
  readonly clear?: number;
  /** Told of the box round every new hole, and of nothing once the cliff is whole again. */
  readonly onHole?: (hole?: Pick<FormationChange, 'min' | 'max'>) => void;
}

/** The meshes of one piece of a cliff: the stage's own, and what mining has added. */
interface Face {
  readonly mesh: THREE.Mesh;
  readonly whole: THREE.BufferGeometry;
  readonly look: RockLook;
  patch?: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
}

const FAR = 1;
/** Ends the names of obstacles that mining has made. */
export const CUT = ':cut';

const isGrown = ({ geometry }: THREE.Mesh): boolean => veinKind(geometry) === 3;

/** A formation on stage that chunks are taken out of. The stage's own geometry stays whole and is put back in the end. */
export class CliffFace {
  public readonly group = new THREE.Group();
  /** What has been done to the formation so far. */
  public damage: FormationDamage | null = null;
  private readonly faces: Face[] = [];
  private readonly material: MineMaterial;
  private mine: CliffMine | null = null;
  private opening: Promise<void> | null = null;
  private asked = 0;
  private closed = false;

  public constructor(
    private readonly stage: CliffStage,
    private readonly rock: string,
    private readonly builder: RockBuilder,
    newMaterial: (look: RockLook) => MineMaterial
  ) {
    const [first] = stage.stones;
    this.group.name = 'cliff';
    first.updateWorldMatrix(true, false);
    this.group.matrixAutoUpdate = false;
    this.group.matrix.copy(first.matrixWorld);
    this.group.matrixWorldNeedsUpdate = true;
    for (const mesh of stage.stones) {
      this.faces.push({ mesh, whole: mesh.geometry, look: { constants: {}, skin: [0.5, 0.5, 0.5] } });
    }
    const main = this.faces.find(({ mesh }) => mesh.userData.grid !== undefined && !isGrown(mesh)) ?? this.faces[0];
    Object.assign(main, { look: solidFromStage(main.mesh, rock, 0).look });
    this.material = newMaterial(main.look);
  }

  /** Whether a mesh belongs to the formation and can be mined. */
  public has(mesh: THREE.Object3D): boolean {
    return this.faces.some((face) => face.mesh === mesh || face.patch === mesh) && mesh.userData.home === undefined && mesh.userData.worn !== true;
  }

  public get meshes(): THREE.Mesh[] {
    return this.faces.flatMap(({ mesh, patch }) => (patch === undefined ? [mesh] : [mesh, patch]));
  }

  public get skin(): MineMaterial {
    return this.material;
  }

  /** Look of the piece that rock near a point comes from. */
  public get look(): RockLook {
    return this.faces.find(({ look }) => Object.keys(look.constants).length > 0)!.look;
  }

  /** Whether an answer is on its way. */
  public get busy(): boolean {
    return this.asked > 0;
  }

  /** Read the stage and have the formation weighed on the other thread. */
  public open(damage?: FormationDamage): Promise<void> {
    this.opening ??= this.start(damage);
    return this.opening;
  }

  private async start(damage?: FormationDamage): Promise<void> {
    const pieces = this.faces.map(({ mesh }): CliffPiece => {
      const { solid } = solidFromStage(mesh, this.rock, 0);
      const { place, grid, worn, home } = mesh.userData;
      return { mesh: solid.mesh, occlusion: solid.occlusion, place, grid, worn, home, grown: isGrown(mesh) };
    });
    this.asked += 1;
    try {
      this.mine = await this.builder.mine({ source: this.stage.source, material: this.rock, pieces, damage });
      if (this.closed) {
        this.mine.close();
        return;
      }
      this.damage = damage ?? null;
      if (this.mine.change !== undefined) {
        this.apply(this.mine.change);
      }
    } finally {
      this.asked -= 1;
    }
  }

  /** Have a blow worked out; `apply` shows what it changed. */
  public async strike(strike: Strike, free: boolean): Promise<FormationBiteResult> {
    this.asked += 1;
    try {
      await this.open();
      return await this.mine!.bite(strike, free);
    } finally {
      this.asked -= 1;
    }
  }

  /** Show what a blow has left, and give the crystals that came off with it. */
  public apply(change: FormationChange, damage?: FormationDamage): THREE.BufferGeometry[] {
    this.damage = damage ?? this.damage;
    this.stage.onHole?.(change);
    const grown: THREE.BufferGeometry[] = [];
    for (const { piece, indices, patch, gone } of change.pieces) {
      const face = this.faces[piece];
      if (gone !== undefined) {
        grown.push(this.sharing(face.whole, gone));
      }
      this.stage.carrier?.cut(face.mesh, indices);
      const old = face.mesh.geometry;
      face.mesh.geometry = this.sharing(face.whole, indices);
      if (old !== face.whole) {
        old.dispose();
      }
      for (const twin of face.mesh.parent?.children ?? []) {
        // Outlines share the geometry of their rock.
        if (twin !== face.mesh && (twin as THREE.Mesh).geometry === old) {
          (twin as THREE.Mesh).geometry = face.mesh.geometry;
        }
      }
      if (patch !== undefined) {
        this.patch(face, patch);
      }
    }
    return grown;
  }

  /** The same vertices with other triangles. */
  private sharing(whole: THREE.BufferGeometry, indices: Uint16Array | Uint32Array): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(whole.attributes)) {
      geometry.setAttribute(name, attribute);
    }
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));
    geometry.boundingSphere = whole.boundingSphere?.clone() ?? null;
    geometry.boundingBox = whole.boundingBox?.clone() ?? null;
    return geometry;
  }

  private growthRate(whole: THREE.BufferGeometry): readonly [number, number, number] {
    const [place, growth] = [whole.getAttribute('position'), whole.getAttribute('stoneGrowthPosition')];
    const rate: [number, number, number] = [1, 1, 1];
    for (let axis = 0; axis < 3; axis += 1) {
      let most = 0;
      for (let vertex = 0; vertex < place.count; vertex += 7) {
        const reach = Math.abs(place.getComponent(vertex, axis));
        if (reach > most) {
          most = reach;
          rate[axis] = growth.getComponent(vertex, axis) / place.getComponent(vertex, axis);
        }
      }
    }
    return rate;
  }

  private patch(face: Face, { mesh, fresh, occlusion }: CellMesh): void {
    const { positions } = mesh;
    const rate = this.growthRate(face.whole);
    // Growth is laid out over the whole body, so new vertices take their place in it.
    const scanGains = Float32Array.from(positions, (value, at) => value * rate[at % 3]);
    const geometry = stageGeometry({ mesh: { ...mesh, scanGains }, fresh, occlusion, material: this.rock }, this.look);
    geometry.setAttribute('crack', new THREE.BufferAttribute(new Float32Array(fresh.length * 2).fill(FAR), 2));
    if (face.patch === undefined) {
      face.patch = new THREE.Mesh(geometry, this.material.material);
      face.patch.castShadow = true;
      face.patch.receiveShadow = true;
      face.patch.matrixAutoUpdate = false;
      this.group.add(face.patch);
      return;
    }
    face.patch.geometry.dispose();
    face.patch.geometry = geometry;
  }

  /** The cliff as something to fall against, or only the pieces named by a change. */
  public obstacles(change?: FormationChange): Obstacle[] {
    const { x, y, z } = new THREE.Vector3().setFromMatrixPosition(this.group.matrix);
    return this.faces.flatMap(({ mesh, patch }, index): Obstacle[] => {
      if (isGrown(mesh) || mesh.userData.worn === true || mesh.userData.home !== undefined || change?.pieces.some(({ piece }) => piece === index) === false) {
        return [];
      }
      const shapeOf = (geometry: THREE.BufferGeometry): Obstacle['shape'] => ({ kind: 'mesh', positions: geometry.getAttribute('position').array, indices: geometry.getIndex()?.array });
      const pose = { position: [x, y, z] as const, rotation: [0, 0, 0, 1] as const };
      return [
        { id: `cliff:${index}`, shape: shapeOf(mesh.geometry), pose, material: this.rock },
        ...(patch === undefined ? [] : [{ id: `cliff:${index}${CUT}`, shape: shapeOf(patch.geometry), pose, material: this.rock }])
      ];
    });
  }

  /** Put the stage's own rock back. */
  public dispose(): void {
    this.closed = true;
    this.stage.onHole?.();
    this.mine?.close();
    for (const face of this.faces) {
      const { mesh, whole, patch } = face;
      if (mesh.geometry !== whole) {
        for (const twin of mesh.parent?.children ?? []) {
          if (twin !== mesh && (twin as THREE.Mesh).geometry === mesh.geometry) {
            (twin as THREE.Mesh).geometry = whole;
          }
        }
        // The vertices belong to the stage, which goes on using them.
        for (const name of Object.keys(mesh.geometry.attributes)) {
          mesh.geometry.deleteAttribute(name);
        }
        mesh.geometry.dispose();
        mesh.geometry = whole;
      }
      patch?.geometry.dispose();
    }
    this.group.removeFromParent();
  }
}
