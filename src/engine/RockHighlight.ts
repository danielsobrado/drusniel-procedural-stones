import * as THREE from 'three';
import type { HighlightStyle } from '../config/interfaceConfig';

const TAPS = 16;
const HALO = 1.6;
const SAMPLES = 4;

const FLAT_VERTEX = `
void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const FLAT_FRAGMENT = `
uniform vec3 uChannel;
void main() { gl_FragColor = vec4(uChannel, 1.0); }`;
const SCREEN_VERTEX = `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
/** Red holds the picked rock, green the rocks with a kit of their own. */
const SCREEN_FRAGMENT = `
uniform sampler2D uMask;
uniform vec2 uPixel;
uniform vec3 uPicked;
uniform vec3 uOwn;
uniform vec3 uHalo;
uniform float uWidth;
uniform float uOwnWidth;
uniform float uTint;
varying vec2 vUv;

vec2 widest(float radius) {
  vec2 found = vec2(0.0);
  for (int tap = 0; tap < ${TAPS}; tap += 1) {
    float angle = float(tap) * ${((Math.PI * 2) / TAPS).toFixed(6)};
    found = max(found, texture2D(uMask, vUv + vec2(cos(angle), sin(angle)) * radius * uPixel).rg);
  }
  return found;
}

void main() {
  vec2 inside = texture2D(uMask, vUv).rg;
  float line = widest(uWidth).r * (1.0 - inside.r);
  float halo = widest(uWidth * ${HALO.toFixed(1)}).r * (1.0 - inside.r) * 0.6;
  float own = widest(uOwnWidth).g * (1.0 - inside.g);
  vec4 color = vec4(uHalo, halo);
  color = mix(color, vec4(uOwn, 1.0), own);
  color = mix(color, vec4(uPicked, 1.0), max(line, inside.r * uTint * (1.0 - own)));
  if (color.a < 0.004) discard;
  gl_FragColor = color;
}`;

/**
 * Outlines rocks on top of the finished picture. It never enters the scene, so
 * no look, effect, export or snapshot sees it.
 */
export class RockHighlight {
  private readonly masks = new THREE.Scene();
  private readonly target = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false, samples: SAMPLES });
  private readonly channels = {
    picked: RockHighlight.channel(1, 0),
    own: RockHighlight.channel(0, 1)
  };
  private readonly screen: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly flatCamera = new THREE.Camera();
  private readonly size = new THREE.Vector2();
  private readonly clearColor = new THREE.Color();

  public constructor({ picked, own, halo, width, ownWidth, tint }: HighlightStyle) {
    const shown = (color: string): THREE.Color =>
      new THREE.Color().setStyle(color, THREE.LinearSRGBColorSpace);
    this.screen = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        vertexShader: SCREEN_VERTEX,
        fragmentShader: SCREEN_FRAGMENT,
        uniforms: {
          uMask: { value: this.target.texture },
          uPixel: { value: new THREE.Vector2() },
          uPicked: { value: shown(picked) },
          uOwn: { value: shown(own) },
          uHalo: { value: shown(halo) },
          uWidth: { value: width },
          uOwnWidth: { value: ownWidth },
          uTint: { value: tint }
        },
        transparent: true,
        depthTest: false,
        depthWrite: false,
        toneMapped: false
      })
    );
    this.screen.frustumCulled = false;
  }

  private static channel(red: number, green: number): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      vertexShader: FLAT_VERTEX,
      fragmentShader: FLAT_FRAGMENT,
      uniforms: { uChannel: { value: new THREE.Vector3(red, green, 0) } },
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthTest: false,
      depthWrite: false
    });
  }

  /** Outline these meshes from the next frame on. */
  public show(picked: readonly THREE.Mesh[], own: readonly THREE.Mesh[]): void {
    this.masks.clear();
    const add = (meshes: readonly THREE.Mesh[], material: THREE.Material): void => {
      for (const mesh of meshes) {
        const mask = new THREE.Mesh(mesh.geometry, material);
        mask.matrixAutoUpdate = false;
        mask.matrixWorldAutoUpdate = false;
        // The very matrix of the rock, so that the outline turns with it.
        mask.matrixWorld = mesh.matrixWorld;
        this.masks.add(mask);
      }
    };
    add(own, this.channels.own);
    add(picked, this.channels.picked);
  }

  public get active(): boolean {
    return this.masks.children.length > 0;
  }

  /** Draw the outlines over what the canvas shows. */
  public render(renderer: THREE.WebGLRenderer, camera: THREE.Camera): void {
    if (!this.active) {
      return;
    }
    const { x, y } = renderer.getDrawingBufferSize(this.size);
    this.target.setSize(x, y);
    this.screen.material.uniforms.uPixel.value.set(1 / x, 1 / y).multiplyScalar(renderer.getPixelRatio());
    renderer.getClearColor(this.clearColor);
    const before = { alpha: renderer.getClearAlpha(), autoClear: renderer.autoClear };
    // The frame's counts keep describing the scene, with the outlines added.
    renderer.info.autoReset = false;
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(this.target);
    renderer.render(this.masks, camera);
    renderer.setRenderTarget(null);
    renderer.autoClear = false;
    renderer.render(this.screen, this.flatCamera);
    renderer.autoClear = before.autoClear;
    renderer.info.autoReset = true;
    renderer.setClearColor(this.clearColor, before.alpha);
  }

  public dispose(): void {
    this.masks.clear();
    this.target.dispose();
    this.channels.picked.dispose();
    this.channels.own.dispose();
    this.screen.geometry.dispose();
    this.screen.material.dispose();
  }
}
