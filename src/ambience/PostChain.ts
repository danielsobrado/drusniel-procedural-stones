import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import type { PostSettings } from '../app/ProjectState';
import { AMBIENCE_CONFIG } from '../config/ambienceConfig';
import { sunOnScreen, tintOf, type PostPlan } from './PostPlan';
import {
  BRIGHT_FRAGMENT,
  FINISH_FRAGMENT,
  FOCUS_FRAGMENT,
  GATHER_FRAGMENT,
  GROW_FRAGMENT,
  SCREEN_VERTEX,
  SHAFT_FRAGMENT,
  SHRINK_FRAGMENT,
  SMEAR_FRAGMENT
} from './postShaders';

const SAMPLES = 4;
/** The glow begins, and the shafts are drawn, at this fraction of the picture. */
const SMALL = 4;
const SHAFT_STEPS = 12;
const GATHER_STEPS = 16;
/** Grain patterns before they come round again. */
const MOMENTS = 64;

export interface PostView {
  readonly camera: THREE.PerspectiveCamera;
  /** Direction towards the sun. */
  readonly sun: THREE.Vector3;
  /** Colour of the light in the air, as shown on screen. */
  readonly light: THREE.Color;
  /** Metres to what is looked at. */
  readonly distance: number;
}

type Uniforms = Record<string, THREE.IUniform>;

function screenMaterial(
  fragmentShader: string,
  uniforms: Uniforms,
  defines: Record<string, number> = {}
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: SCREEN_VERTEX,
    fragmentShader,
    uniforms,
    defines,
    depthTest: false,
    depthWrite: false,
    toneMapped: false
  });
}

const sampler = (): THREE.IUniform => ({ value: null });
const pair = (): THREE.IUniform<THREE.Vector2> => ({ value: new THREE.Vector2() });
const amount = (value = 0): THREE.IUniform<number> => ({ value });

/** A small target with room for light brighter than white. */
function lightTarget(): THREE.WebGLRenderTarget {
  return new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
}

/**
 * Draws the scene into a texture exactly as it would appear on the canvas, then
 * works on that finished picture. Sizes follow the canvas by themselves.
 */
export class PostChain {
  private readonly frame: THREE.WebGLRenderTarget;
  private readonly glows: THREE.WebGLRenderTarget[] = [];
  private readonly shafts = [lightTarget(), lightTarget()] as const;
  private readonly soft = [
    new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false }),
    new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false })
  ] as const;
  private readonly size = new THREE.Vector2();
  private readonly quad = new FullScreenQuad();
  private readonly focus = { value: new THREE.Vector3() };
  private readonly range = pair();
  private readonly sun = pair();
  private readonly aspect = amount(1);
  private readonly shaftLength = amount();
  private readonly depth = sampler();
  private readonly bright = screenMaterial(BRIGHT_FRAGMENT, {
    tFrame: sampler(), uTexel: pair(), uThreshold: amount()
  });
  private readonly shrink = screenMaterial(SHRINK_FRAGMENT, { tFrame: sampler(), uTexel: pair() });
  private readonly grow = screenMaterial(GROW_FRAGMENT, {
    tFrame: sampler(), uTexel: pair(), uSpread: amount()
  });
  private readonly shaft = screenMaterial(
    SHAFT_FRAGMENT,
    { tDepth: this.depth, uSun: this.sun, uAspect: this.aspect, uLength: this.shaftLength },
    { STEPS: SHAFT_STEPS }
  );
  private readonly smear = screenMaterial(
    SMEAR_FRAGMENT,
    { tFrame: sampler(), uSun: this.sun, uLength: this.shaftLength },
    { STEPS: SHAFT_STEPS }
  );
  private readonly focusing = screenMaterial(FOCUS_FRAGMENT, {
    tFrame: sampler(), tDepth: this.depth, uRange: this.range, uFocus: this.focus
  });
  private readonly gather = screenMaterial(
    GATHER_FRAGMENT,
    { tFrame: sampler(), uRadius: pair() },
    { STEPS: GATHER_STEPS }
  );
  private readonly finish = screenMaterial(FINISH_FRAGMENT, {
    tFrame: sampler(), tDepth: this.depth, tBlur: sampler(), tBloom: sampler(), tShafts: sampler(),
    uRange: this.range, uFocus: this.focus, uAspect: this.aspect,
    uBlur: amount(), uBloom: amount(), uShafts: { value: new THREE.Vector4() }, uAberration: amount(),
    uGraded: amount(), uGrade: { value: new THREE.Vector3(1, 1, 0) },
    uShadowTint: { value: new THREE.Vector3() }, uHighlightTint: { value: new THREE.Vector3() },
    uVignette: amount(), uGrain: amount(), uMoment: amount()
  });

  public constructor() {
    this.frame = new THREE.WebGLRenderTarget(1, 1, {
      samples: SAMPLES,
      stencilBuffer: true,
      // Only the scene itself needs it; Direct3D would copy it through the processor.
      resolveStencilBuffer: false,
      depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedInt248Type, undefined, undefined, undefined, undefined, undefined, undefined, THREE.DepthStencilFormat),
      colorSpace: THREE.SRGBColorSpace,
      internalFormat: 'RGBA8'
    });
    // three.js tone maps and encodes only for the canvas and for headsets; taking the
    // second path gives the canvas's own pixels from the same compiled programs.
    (this.frame as THREE.WebGLRenderTarget & { isXRRenderTarget: boolean }).isXRRenderTarget = true;
    this.grow.transparent = true;
  }

  public render(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    view: PostView,
    post: PostSettings,
    plan: PostPlan
  ): void {
    this.fit(renderer);
    const { info, autoClear } = renderer;
    // Count the whole chain as one frame.
    info.autoReset = false;
    info.reset();
    this.frame.resolveDepthBuffer = plan.depth;
    renderer.setRenderTarget(this.frame);
    renderer.render(scene, view.camera);
    renderer.autoClear = false;
    this.aim(view, post);
    const sun = plan.shafts ? this.drawShafts(renderer, view, post) : 0;
    if (plan.bloomLevels > 0) {
      this.drawGlow(renderer, post, plan.bloomLevels);
    }
    if (plan.blur) {
      this.drawBlur(renderer);
    }
    this.compose(renderer, view, post, plan, sun);
    renderer.autoClear = autoClear;
    info.autoReset = true;
  }

  /** Take another pattern of grain. */
  public stir(): void {
    const { uMoment } = this.finish.uniforms;
    uMoment.value = (uMoment.value + 1) % MOMENTS;
  }

  public dispose(): void {
    this.frame.depthTexture?.dispose();
    [this.frame, ...this.glows, ...this.shafts, ...this.soft].forEach((target) => target.dispose());
    [this.bright, this.shrink, this.grow, this.shaft, this.smear, this.focusing, this.gather, this.finish]
      .forEach((material) => material.dispose());
    this.quad.dispose();
  }

  private fit(renderer: THREE.WebGLRenderer): void {
    const { x, y } = renderer.getDrawingBufferSize(new THREE.Vector2());
    if (this.size.x === x && this.size.y === y) {
      return;
    }
    this.size.set(x, y);
    this.frame.setSize(x, y);
    const reduced = (target: THREE.WebGLRenderTarget, by: number): void =>
      target.setSize(Math.max(1, Math.ceil(x / by)), Math.max(1, Math.ceil(y / by)));
    this.shafts.forEach((target) => reduced(target, SMALL));
    this.soft.forEach((target) => reduced(target, 2));
    this.glows.forEach((target, level) => reduced(target, SMALL * 2 ** level));
  }

  /** The glow of one level; made when first needed. */
  private glow(level: number): THREE.WebGLRenderTarget {
    let target = this.glows[level];
    if (target === undefined) {
      target = lightTarget();
      const by = SMALL * 2 ** level;
      target.setSize(Math.max(1, Math.ceil(this.size.x / by)), Math.max(1, Math.ceil(this.size.y / by)));
      this.glows[level] = target;
    }
    return target;
  }

  private aim({ camera, distance }: PostView, post: PostSettings): void {
    this.depth.value = this.frame.depthTexture;
    this.range.value.set(camera.near, camera.far);
    this.aspect.value = this.size.x / this.size.y;
    this.focus.value.set(distance * post.focus, post.focusRange, post.blur);
    this.shaftLength.value = post.shaftLength;
  }

  private draw(
    renderer: THREE.WebGLRenderer,
    material: THREE.ShaderMaterial,
    source: THREE.WebGLRenderTarget | null,
    target: THREE.WebGLRenderTarget | null
  ): void {
    if (source !== null) {
      material.uniforms.tFrame.value = source.texture;
      material.uniforms.uTexel?.value.set(1 / source.width, 1 / source.height);
    }
    this.quad.material = material;
    renderer.setRenderTarget(target);
    this.quad.render(renderer);
  }

  private drawGlow(renderer: THREE.WebGLRenderer, post: PostSettings, levels: number): void {
    this.bright.uniforms.uThreshold.value = post.bloomThreshold;
    this.grow.uniforms.uSpread.value = post.bloomSpread;
    this.draw(renderer, this.bright, this.frame, this.glow(0));
    for (let level = 1; level < levels; level += 1) {
      this.draw(renderer, this.shrink, this.glow(level - 1), this.glow(level));
    }
    for (let level = levels - 1; level > 0; level -= 1) {
      this.draw(renderer, this.grow, this.glow(level), this.glow(level - 1));
    }
  }

  /** Strength of the shafts for this view; nothing is drawn while the sun is out of sight. */
  private drawShafts(renderer: THREE.WebGLRenderer, { camera, sun }: PostView, post: PostSettings): number {
    const { x, y, strength } = sunOnScreen(camera, sun);
    if (strength > 0) {
      this.sun.value.set(x, y);
      this.draw(renderer, this.shaft, null, this.shafts[0]);
      this.draw(renderer, this.smear, this.shafts[0], this.shafts[1]);
    }
    return strength * post.shafts;
  }

  private drawBlur(renderer: THREE.WebGLRenderer): void {
    const radius = AMBIENCE_CONFIG.post.blurRadius;
    this.gather.uniforms.uRadius.value.set(radius / this.aspect.value, radius);
    this.draw(renderer, this.focusing, this.frame, this.soft[0]);
    this.draw(renderer, this.gather, this.soft[0], this.soft[1]);
  }

  private compose(
    renderer: THREE.WebGLRenderer,
    { light }: PostView,
    post: PostSettings,
    plan: PostPlan,
    sun: number
  ): void {
    const { uniforms } = this.finish;
    uniforms.tBlur.value = this.soft[1].texture;
    uniforms.tBloom.value = this.glows[0]?.texture ?? null;
    uniforms.tShafts.value = this.shafts[1].texture;
    uniforms.uBlur.value = plan.blur ? post.blur : 0;
    uniforms.uBloom.value = plan.bloomLevels > 0 ? post.bloom : 0;
    uniforms.uShafts.value.set(light.r, light.g, light.b, 1).multiplyScalar(sun);
    uniforms.uAberration.value = plan.aberration ? post.aberration * AMBIENCE_CONFIG.post.aberration : 0;
    uniforms.uGraded.value = plan.graded ? 1 : 0;
    uniforms.uGrade.value.set(post.contrast, post.saturation, post.temperature);
    tintOf(post.shadowHue, post.shadowTint * 0.3, uniforms.uShadowTint.value);
    tintOf(post.highlightHue, post.highlightTint * 0.3, uniforms.uHighlightTint.value);
    uniforms.uVignette.value = post.vignette;
    uniforms.uGrain.value = post.grain;
    this.draw(renderer, this.finish, this.frame, null);
  }
}
