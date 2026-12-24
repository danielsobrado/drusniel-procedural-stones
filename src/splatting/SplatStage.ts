import { ExtSplats, SparkRenderer, SplatMesh, utils } from '@sparkjsdev/spark';
import * as THREE from 'three';
import { SPLAT_CONFIG, type SplatLook } from '../config/splatConfig';
import type { LabRenderer } from '../engine/LabRenderer';
import { OUTLINE_NAME } from '../engine/OutlineMaterial';
import type { SplatCloud } from '../splats';
import { SPLATS_NAME } from './SceneCapture';
import { addAir, labUniforms, type LabUniforms } from './sparkShader';

/** Mark that rocks leave in the stencil in the hybrid look. */
const ROCK = 1;
const SORT_TRIES = 200;
const SORT_WAIT = 15;

/** A cloud as something three.js can place. */
export function splatMesh(cloud: SplatCloud): SplatMesh {
  const { count } = cloud;
  const { maxSplats } = utils.getTextureSize(Math.max(1, count));
  const arrays: [Uint32Array, Uint32Array] = [new Uint32Array(maxSplats * 4), new Uint32Array(maxSplats * 4)];
  const { position, scale, rotation, opacity, color, sh1 } = cloud;
  const shine = sh1 === null ? undefined : new Uint32Array(maxSplats * 4);
  for (let index = 0; index < count; index += 1) {
    const [at, turn] = [index * 3, index * 4];
    utils.encodeExtSplat(
      arrays, index, position[at], position[at + 1], position[at + 2], scale[at], scale[at + 1], scale[at + 2],
      rotation[turn], rotation[turn + 1], rotation[turn + 2], rotation[turn + 3], opacity[index], color[at], color[at + 1], color[at + 2]
    );
    if (shine !== undefined && sh1 !== null) {
      utils.encodeExtSh1Rgb(shine, index, sh1.subarray(index * 9, index * 9 + 9));
    }
  }
  const mesh = new SplatMesh({ extSplats: new ExtSplats({ extArrays: arrays, numSplats: count, extra: shine === undefined ? {} : { sh1: shine } }) });
  mesh.name = SPLATS_NAME;
  mesh.raycast = () => undefined;
  return mesh;
}

export interface ShownSplats {
  readonly cloud: SplatCloud;
  /** Typical distance between neighbours in metres. */
  readonly spacing: number;
  /** How far inner splats lie under the surface, in metres. */
  readonly depth: number;
}

/** Draws splats among the meshes of the stage, and changes between the looks for every picture. */
export class SplatStage {
  private readonly spark: SparkRenderer;
  private readonly uniforms: LabUniforms = labUniforms();
  private readonly group = new THREE.Group();
  private readonly blind = new THREE.MeshBasicMaterial({ colorWrite: false });
  private shown: ShownSplats | null = null;
  private mesh: SplatMesh | null = null;
  private readonly hidden = new Set<number>();
  private present: SplatLook = 'shader';
  /** Share of the picture left of the divider, which shows the shader; null shows one look only. */
  public divider: number | null = null;
  /** The splats come from elsewhere and stand in the place of the rocks, which are put away. */
  public replacing = false;

  public constructor(private readonly stage: LabRenderer) {
    const { draw } = SPLAT_CONFIG;
    this.spark = new SparkRenderer({
      renderer: stage.renderer,
      accumExtSplats: true,
      enableLod: false,
      maxStdDev: draw.reach,
      blurAmount: draw.soften,
      extraUniforms: this.uniforms,
      onDirty: () => stage.wake()
    });
    addAir(this.spark.material);
    this.spark.name = SPLATS_NAME;
    this.group.name = SPLATS_NAME;
    stage.scene.add(this.spark);
    stage.stoneGroup.add(this.group);
    stage.painter = (paint) => this.paint(paint);
  }

  public get look(): SplatLook {
    return this.present;
  }

  public set look(look: SplatLook) {
    this.present = look;
    this.stage.wake();
  }

  public get cloud(): ShownSplats | null {
    return this.shown;
  }

  public show(shown: ShownSplats | null): void {
    this.mesh?.removeFromParent();
    this.mesh?.dispose();
    this.shown = shown;
    this.hidden.clear();
    this.mesh = shown === null ? null : splatMesh(shown.cloud);
    if (this.mesh !== null) {
      this.group.add(this.mesh);
    }
    this.stage.wake();
  }

  public isHidden(splat: number): boolean {
    return this.hidden.has(splat);
  }

  /** Take single splats out of the picture, or bring them back. */
  public hideSplats(splats: ArrayLike<number>, hidden: boolean): void {
    const { mesh, shown } = this;
    const splat = mesh?.extSplats;
    if (splat === undefined || shown === null || splats.length === 0) {
      return;
    }
    for (let at = 0; at < splats.length; at += 1) {
      const index = splats[at];
      if (hidden) {
        this.hidden.add(index);
      } else {
        this.hidden.delete(index);
      }
      splat.extArrays[0][index * 4 + 3] = hidden ? 0 : THREE.DataUtils.toHalfFloat(shown.cloud.opacity[index]);
    }
    splat.textures[0].needsUpdate = true;
    mesh?.updateVersion();
    this.stage.wake();
  }

  /** Resolves when the splats are sorted for the present camera. */
  public async sorted(): Promise<void> {
    const { stage, spark } = this;
    this.setUp(this.present);
    stage.scene.updateMatrixWorld(true);
    stage.camera.updateMatrixWorld(true);
    for (let round = 0; round < 2; round += 1) {
      await spark.update({ scene: stage.scene, camera: stage.camera });
      for (let turn = 0; turn < SORT_TRIES && (spark.sorting || spark.sortDirty); turn += 1) {
        await new Promise((resolve) => setTimeout(resolve, SORT_WAIT));
      }
    }
  }

  public dispose(): void {
    this.show(null);
    this.stage.painter = null;
    this.spark.removeFromParent();
    this.group.removeFromParent();
    this.spark.dispose();
    this.blind.dispose();
    this.stage.wake();
  }

  private paint(paint: () => void): void {
    const { stage, divider, present } = this;
    if (this.shown === null || present === 'shader') {
      this.withLook('shader', paint);
      return;
    }
    if (divider === null) {
      this.withLook(present, paint);
      return;
    }
    const { renderer } = stage;
    const size = renderer.getSize(new THREE.Vector2());
    const edge = Math.round(size.x * divider);
    renderer.setScissorTest(true);
    try {
      renderer.setScissor(0, 0, edge, size.y);
      this.withLook('shader', paint);
      renderer.setScissor(edge, 0, size.x - edge, size.y);
      this.withLook(present, paint);
    } finally {
      renderer.setScissor(0, 0, size.x, size.y);
      renderer.setScissorTest(false);
    }
  }

  private setUp(look: SplatLook): void {
    const { shown, uniforms, stage } = this;
    const fog = stage.scene.fog as THREE.Fog | null;
    if (fog !== null) {
      const { r, g, b } = fog.color.getRGB(new THREE.Color(), THREE.SRGBColorSpace);
      uniforms.labFogColor.value = [r, g, b];
      uniforms.labFogRange.value = [fog.near, fog.far];
    }
    uniforms.labPull.value = (shown?.spacing ?? 0) * SPLAT_CONFIG.draw.pull + (look === 'hybrid' ? (shown?.depth ?? 0) : 0);
    this.group.visible = look !== 'shader';
    this.spark.visible = look !== 'shader';
    // Light inside clear rock shows only where that rock is what one sees.
    const { material } = this.spark;
    material.stencilWrite = look === 'hybrid' && !this.replacing;
    // It adds to the light of the rock without covering it or burning out.
    material.blending = material.stencilWrite ? THREE.CustomBlending : THREE.NormalBlending;
    material.blendSrc = THREE.OneFactor;
    material.blendDst = THREE.OneMinusSrcColorFactor;
    material.stencilRef = ROCK;
    material.stencilFunc = THREE.EqualStencilFunc;
  }

  /** Paint in a look; meshes that splats stand for only leave their depth. */
  private withLook(look: SplatLook, paint: () => void): void {
    this.setUp(look);
    const worn: [THREE.Mesh, THREE.Material | THREE.Material[]][] = [];
    const hidden: THREE.Object3D[] = [];
    if (look === 'splats' || (this.replacing && look !== 'shader')) {
      for (const child of this.stage.stoneGroup.children) {
        if (child instanceof THREE.Mesh && child.visible) {
          if (child.name === OUTLINE_NAME || this.replacing) {
            child.visible = false;
            hidden.push(child);
          } else {
            worn.push([child, child.material]);
            child.material = this.blind;
          }
        }
      }
    }
    const marked = new Set<THREE.Material>();
    if (look === 'hybrid' && !this.replacing) {
      for (const child of this.stage.stoneGroup.children) {
        if (child instanceof THREE.Mesh && child.visible && child.name !== OUTLINE_NAME) {
          marked.add(child.material as THREE.Material);
        }
      }
      marked.forEach((material) => {
        material.stencilWrite = true;
        material.stencilRef = ROCK;
        material.stencilZPass = THREE.ReplaceStencilOp;
      });
    }
    const { scene, camera } = this.stage;
    const { onBeforeRender, onAfterRender } = scene;
    // Pictures within the picture, such as mirror images in water, are of the rocks themselves.
    const mirrored = (within: boolean) => (...[, , eye]: Parameters<typeof onBeforeRender>): void => {
      if (eye !== camera && look !== 'shader') {
        worn.forEach(([mesh, material]) => {
          mesh.material = within ? material : this.blind;
        });
        this.group.visible = !within;
        this.spark.visible = !within;
      }
    };
    scene.onBeforeRender = mirrored(true);
    scene.onAfterRender = mirrored(false) as typeof onAfterRender;
    try {
      paint();
    } finally {
      Object.assign(scene, { onBeforeRender, onAfterRender });
      marked.forEach((material) => {
        material.stencilWrite = false;
      });
      worn.forEach(([mesh, material]) => {
        mesh.material = material;
      });
      hidden.forEach((object) => {
        object.visible = true;
      });
    }
  }
}
