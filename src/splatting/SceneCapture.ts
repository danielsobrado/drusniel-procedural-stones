import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { WEATHER_NAME } from '../ambience/Weather';
import { SPLAT_CONFIG } from '../config/splatConfig';
import { AIR_UNIFORMS } from '../engine/Air';
import type { LabRenderer } from '../engine/LabRenderer';
import { OUTLINE_NAME } from '../engine/OutlineMaterial';
import type { CapturedView, PlannedView } from '../splats';

const SAMPLES = 4;
const NEAR_SHARE = 0.002;
/** Places in the air's numbers that thicken it: haze, veil. */
const AIR_AMOUNTS = [3, 16] as const;

/** Writes metres along the view as four bytes, since not every device reads floats back. */
const DEPTH_MATERIAL = {
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: `
    uniform highp sampler2D tDepth;
    uniform vec2 uRange;
    varying vec2 vUv;
    void main() {
      float shown = texture2D(tDepth, vUv).x * 2.0 - 1.0;
      float metres = 2.0 * uRange.x * uRange.y / (uRange.y + uRange.x - shown * (uRange.y - uRange.x));
      float share = clamp(metres / uRange.y, 0.0, 0.999999);
      vec4 parts = fract(share * vec4(1.0, 255.0, 65025.0, 16581375.0));
      gl_FragColor = parts - parts.yzww * vec4(vec3(1.0 / 255.0), 0.0);
    }`
};

/** Takes pictures of the stage as the Lab lights it, but in clear air and with nothing in front of the rocks. */
export class SceneCapture {
  private readonly camera: THREE.PerspectiveCamera;
  private readonly frame: THREE.WebGLRenderTarget;
  private readonly flat: THREE.WebGLRenderTarget;
  private readonly quad: FullScreenQuad;
  private readonly range = new THREE.Vector2();

  public constructor(private readonly stage: LabRenderer, private readonly size: number) {
    this.camera = new THREE.PerspectiveCamera(SPLAT_CONFIG.capture.fov, 1);
    this.frame = new THREE.WebGLRenderTarget(size, size, {
      samples: SAMPLES,
      depthTexture: new THREE.DepthTexture(size, size, THREE.UnsignedIntType),
      colorSpace: THREE.SRGBColorSpace,
      internalFormat: 'RGBA8'
    });
    // The same path as the Lab's own effects take: tone mapped and encoded as on the canvas.
    (this.frame as THREE.WebGLRenderTarget & { isXRRenderTarget: boolean }).isXRRenderTarget = true;
    this.flat = new THREE.WebGLRenderTarget(size, size, { depthBuffer: false });
    this.quad = new FullScreenQuad(
      new THREE.ShaderMaterial({ ...DEPTH_MATERIAL, uniforms: { tDepth: { value: this.frame.depthTexture }, uRange: { value: this.range } }, depthTest: false, depthWrite: false, toneMapped: false })
    );
  }

  /** Pixels that one metre covers at a distance of one metre. */
  public get focal(): number {
    return this.size / 2 / Math.tan((SPLAT_CONFIG.capture.fov * Math.PI) / 360);
  }

  /** One picture; the eye and target are in the space of the stones, and so is what comes back. */
  public shoot({ eye, target }: PlannedView, reach: number): CapturedView {
    const { stage, camera, frame, flat, range, size } = this;
    const { renderer, stoneGroup } = stage;
    stoneGroup.updateMatrixWorld(true);
    camera.position.set(...eye).applyMatrix4(stoneGroup.matrixWorld);
    const aim = new THREE.Vector3(...target).applyMatrix4(stoneGroup.matrixWorld);
    const way = aim.clone().sub(camera.position).normalize();
    camera.up.set(0, Math.abs(way.y) > 0.98 ? 0 : 1, Math.abs(way.y) > 0.98 ? 1 : 0);
    camera.near = Math.max(0.01, Math.min(0.3, camera.position.distanceTo(aim) * 0.05));
    camera.far = Math.max(camera.near / NEAR_SHARE, camera.position.length() + reach * 4);
    camera.lookAt(aim);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
    const restore = this.clearStage();
    const present = renderer.getRenderTarget();
    const matrix = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(stoneGroup.matrixWorld);
    const color = new Uint8Array(size * size * 4);
    const packed = new Uint8Array(size * size * 4);
    try {
      renderer.setRenderTarget(frame);
      renderer.render(stage.scene, camera);
      range.set(camera.near, camera.far);
      renderer.setRenderTarget(flat);
      this.quad.render(renderer);
      renderer.readRenderTargetPixels(frame, 0, 0, size, size, color);
      renderer.readRenderTargetPixels(flat, 0, 0, size, size, packed);
    } finally {
      renderer.setRenderTarget(present);
      restore();
    }
    const depth = new Float32Array(size * size);
    for (let pixel = 0; pixel < depth.length; pixel += 1) {
      const at = pixel * 4;
      depth[pixel] = ((packed[at] + packed[at + 1] / 255 + packed[at + 2] / 65025 + packed[at + 3] / 16581375) / 255) * camera.far;
    }
    return { width: size, height: size, eye, matrix: Float32Array.from(matrix.elements), focal: this.focal, color, depth };
  }

  public dispose(): void {
    this.frame.depthTexture?.dispose();
    this.frame.dispose();
    this.flat.dispose();
    (this.quad.material as THREE.Material).dispose();
    this.quad.dispose();
  }

  /** Put away what is not rock, and the haze; returns how to bring it all back. */
  private clearStage(): () => void {
    const { scene, stoneGroup, growth, cover, settlement } = this.stage;
    const away = [growth, cover, settlement.group].filter(({ visible }) => visible);
    scene.traverseVisible((object) => {
      if (object.name === WEATHER_NAME || object.name === SPLATS_NAME) {
        away.push(object as THREE.Group);
      }
    });
    for (const child of stoneGroup.children) {
      if (child.visible && (!(child instanceof THREE.Mesh) || child.name === OUTLINE_NAME) && !away.includes(child as THREE.Group)) {
        away.push(child as THREE.Group);
      }
    }
    away.forEach((object) => {
      object.visible = false;
    });
    const air = AIR_UNIFORMS.labAir.value;
    const amounts = AIR_AMOUNTS.map((at) => air[at]);
    AIR_AMOUNTS.forEach((at) => {
      air[at] = 0;
    });
    const fog = scene.fog as THREE.Fog | null;
    const span = fog && [fog.near, fog.far];
    if (fog !== null) {
      [fog.near, fog.far] = [1e8, 2e8];
    }
    return () => {
      away.forEach((object) => {
        object.visible = true;
      });
      AIR_AMOUNTS.forEach((at, index) => {
        air[at] = amounts[index];
      });
      if (fog !== null && span !== null) {
        [fog.near, fog.far] = span;
      }
    };
  }
}

/** Name of everything on stage that draws splats. */
export const SPLATS_NAME = 'splats';
