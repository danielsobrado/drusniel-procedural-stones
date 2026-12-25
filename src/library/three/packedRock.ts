import * as THREE from 'three';
import { PACK_CONFIG } from '../../config/packConfig';
import type { PackPart, RockPack } from './loadRockPack';

function shadowed<Mesh extends THREE.Mesh>(mesh: Mesh): Mesh {
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function meshOf({ geometry, matrix }: PackPart, material: THREE.Material): THREE.Mesh {
  const mesh = shadowed(new THREE.Mesh(geometry, material));
  mesh.matrixAutoUpdate = false;
  mesh.matrix.copy(matrix);
  return mesh;
}

/**
 * One rock with its levels of detail, which change where the change does not show.
 * Geometry stays with the pack, and the material with whoever made it.
 */
export function createPackedRock(pack: RockPack, material: THREE.Material): THREE.LOD {
  const lod = new THREE.LOD();
  lod.name = `rock-${pack.info.recipe.archetype}`;
  for (const { parts, distance } of pack.levels) {
    const group = new THREE.Group();
    group.add(...parts.map((part) => meshOf(part, material)));
    lod.addLevel(group, distance, PACK_CONFIG.field.hold);
  }
  return lod;
}

interface FieldLevel {
  readonly meshes: readonly THREE.InstancedMesh[];
  readonly matrices: readonly THREE.Matrix4[];
  readonly distance: number;
  count: number;
}

/**
 * Many copies of one rock. Each level is drawn at once for all copies that need it,
 * and copies out of view are left out. Call `update` before every frame.
 */
export class RockField extends THREE.Group {
  private readonly details: readonly FieldLevel[];
  private readonly shown: Int8Array;
  private readonly centre: THREE.Vector3;
  private readonly radius: number;
  private readonly seen = new THREE.Matrix4();

  public constructor(pack: RockPack, private readonly places: readonly THREE.Matrix4[], material: THREE.Material) {
    super();
    this.name = `rocks-${pack.info.recipe.archetype}`;
    this.details = pack.levels.map(({ parts, distance }) => ({
      distance,
      count: 0,
      matrices: parts.map(({ matrix }) => matrix),
      meshes: parts.map(({ geometry }) => {
        const mesh = shadowed(new THREE.InstancedMesh(geometry, material, places.length));
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        // Copies are culled one by one.
        mesh.frustumCulled = false;
        mesh.count = 0;
        return mesh;
      })
    }));
    this.add(...this.details.flatMap(({ meshes }) => meshes));
    this.shown = new Int8Array(places.length);
    const { radius, height } = pack.info;
    this.centre = new THREE.Vector3(0, height / 2, 0);
    this.radius = Math.hypot(radius, height / 2);
  }

  /** Sort the copies into levels for a camera. A camera that has not moved costs nothing. */
  public update(camera: THREE.Camera): void {
    camera.updateMatrixWorld();
    this.updateWorldMatrix(true, false);
    const view = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(this.matrixWorld);
    if (view.equals(this.seen)) {
      return;
    }
    this.seen.copy(view);
    const { hold, margin } = PACK_CONFIG.field;
    const frustum = new THREE.Frustum().setFromProjectionMatrix(view, camera.coordinateSystem);
    const eye = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld).applyMatrix4(this.matrixWorld.clone().invert());
    const sphere = new THREE.Sphere();
    const matrix = new THREE.Matrix4();
    this.details.forEach((level) => {
      level.count = 0;
    });
    this.places.forEach((place, copy) => {
      const size = place.getMaxScaleOnAxis();
      sphere.center.copy(this.centre).applyMatrix4(place);
      sphere.radius = this.radius * size * (1 + margin);
      if (!frustum.intersectsSphere(sphere)) {
        return;
      }
      const away = Math.max(0, eye.distanceTo(sphere.center) - this.radius * size) / size;
      let level = 0;
      for (let next = 1; next < this.details.length; next += 1) {
        const from = this.details[next].distance * (this.shown[copy] >= next ? 1 - hold : 1);
        level = away >= from ? next : level;
      }
      this.shown[copy] = level;
      const detail = this.details[level];
      detail.meshes.forEach((mesh, part) => mesh.setMatrixAt(detail.count, matrix.multiplyMatrices(place, detail.matrices[part])));
      detail.count += 1;
    });
    for (const { meshes, count } of this.details) {
      for (const mesh of meshes) {
        mesh.count = count;
        mesh.visible = count > 0;
        mesh.instanceMatrix.clearUpdateRanges();
        mesh.instanceMatrix.addUpdateRange(0, count * 16);
        mesh.instanceMatrix.needsUpdate = count > 0;
      }
    }
  }

  /** Free what the copies need. Geometry stays with the pack. */
  public dispose(): void {
    this.removeFromParent();
    this.details.forEach(({ meshes }) => meshes.forEach((mesh) => mesh.dispose()));
  }
}
