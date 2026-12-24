import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CaveFloor, type CaveStone } from '../world/cave/CaveFloor';
import type { CaveLight } from '../world/cave/CaveLight';
import type { CaveShape } from '../world/cave/CaveShape';
import { fieldNoise } from '../world/stones/formation/FieldNoise';
import { CAVE_LIGHT, GROUND_LIGHT, ICE_COMMON } from './caveShader';
import { createIceStructure, createRippleMap } from './iceTextures';

export type Colour = readonly [number, number, number];

/** Light of one time of day. Colours are linear and may exceed 1. */
export interface CaveSky {
  /** Degrees. The sun shines in along the tunnel at azimuth 180. */
  readonly azimuth: number;
  readonly elevation: number;
  readonly sun: Colour;
  readonly zenith: Colour;
  readonly horizon: Colour;
  readonly glow: Colour;
  readonly roof: Colour;
  readonly mouth: Colour;
  readonly lamp: number;
  readonly mist: number;
  readonly stars: number;
}

export interface CaveIceLook {
  readonly fibres: number;
  readonly fractures: number;
  readonly bubbles: number;
  readonly cloud: number;
  readonly dirt: number;
  readonly frost: number;
  readonly wet: number;
  /** Metres that one repeat of the inner structure covers. */
  readonly size: number;
  /** How quickly ice swallows light. */
  readonly depth: number;
}

export interface CaveQuality {
  readonly steps: number;
  /** Size of the mirrored picture as a share of the canvas; 0 traces the coarse cave instead. */
  readonly mirror: number;
}

/** Red dies first in ice, blue last; per metre at depth 1. */
const ABSORB: Colour = [0.95, 0.175, 0.07];
const FORMS = 6;
const WORLD_VERTEX = `
varying vec3 vWorld;
varying vec3 vFacing;
varying vec4 vTone;
attribute vec4 tone;
void main() {
  mat4 place = modelMatrix;
  #ifdef USE_INSTANCING
    place = modelMatrix * instanceMatrix;
  #endif
  vec4 world = place * vec4(position, 1.0);
  vWorld = world.xyz;
  vFacing = normalize(mat3(place) * normal);
  vTone = tone;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;
const OUT = `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`;
const FRAGMENT_HEAD = `
varying vec3 vWorld;
varying vec3 vFacing;
varying vec4 vTone;
${CAVE_LIGHT}
`;

const SKY_FRAGMENT = `${FRAGMENT_HEAD}
void main() {
  gl_FragColor = vec4(caveSky(normalize(vWorld - cameraPosition)), 1.0);
  ${OUT}
}
`;

const FLOOR_FRAGMENT = `${FRAGMENT_HEAD}${GROUND_LIGHT}
uniform float uClip;
void main() {
  if (vWorld.y < uClip) discard;
  float name;
  float other;
  float far = length(vWorld - cameraPosition);
  float step_ = 0.004 + far * 0.0025;
  float h = gravelHeight(vWorld.xz, name);
  float hx = gravelHeight(vWorld.xz + vec2(step_, 0.0), other);
  float hz = gravelHeight(vWorld.xz + vec2(0.0, step_), other);
  float calm = 1.0 / (1.0 + far * 0.22);
  vec3 n = normalize(vFacing - vec3(hx - h, 0.0, hz - h) / step_ * 0.7 * calm);
  float grain = caveNoise(vWorld.xz * 160.0);
  vec3 albedo = mix(vec3(0.030, 0.031, 0.034), vec3(0.11, 0.10, 0.092), name * name) * (0.7 + 0.6 * grain);
  albedo *= 0.25 + 0.75 * smoothstep(0.0, 0.024, h);
  albedo *= 0.75;
  float shore = smoothstep(0.16, 0.0, vWorld.y + h * 0.5);
  albedo *= 1.0 - 0.5 * shore;
  float wet = 0.35 + 0.65 * shore;
  gl_FragColor = vec4(rockLight(vWorld, n, cameraPosition, albedo, wet), 1.0);
  ${OUT}
}
`;

const STONE_FRAGMENT = `${FRAGMENT_HEAD}${GROUND_LIGHT}
uniform float uClip;
float stoneNoise(vec3 p) {
  return caveNoise(p.xy + p.z * 1.7) * 0.5 + caveNoise(p.yz * 1.3 + 9.0) * 0.5;
}
void main() {
  if (vWorld.y < uClip) discard;
  vec3 p = vWorld * 22.0;
  vec3 bump = vec3(stoneNoise(p) - stoneNoise(p + vec3(0.6, 0.0, 0.0)), stoneNoise(p + 3.0) - stoneNoise(p + vec3(3.0, 3.6, 3.0)), stoneNoise(p + 5.0) - stoneNoise(p + vec3(5.0, 5.0, 5.6)));
  vec3 fine = vec3(caveNoise(p.xz * 5.0), caveNoise(p.xy * 5.0), caveNoise(p.yz * 5.0)) - 0.5;
  vec3 n = normalize(vFacing + bump * 0.55 + fine * 0.22);
  vec3 albedo = mix(vec3(0.026, 0.027, 0.03), vec3(0.085, 0.078, 0.072), vTone.x) * (0.65 + 0.7 * stoneNoise(p * 0.7));
  float wet = mix(0.5, 1.0, smoothstep(0.22, 0.02, vWorld.y));
  albedo *= mix(1.0, 0.55, smoothstep(0.1, 0.03, vWorld.y));
  float foot = smoothstep(-0.05, 0.12, vTone.y);
  gl_FragColor = vec4(rockLight(vWorld, n, cameraPosition, albedo * (0.4 + 0.6 * foot), wet), 1.0);
  ${OUT}
}
`;

const WATER_FRAGMENT = `${FRAGMENT_HEAD}${GROUND_LIGHT}
uniform sampler2D uMirror;
uniform mat4 uMirrorView;
uniform float uMirrored;
uniform sampler2D uIceRipple;
void main() {
  float deep = vTone.x;
  if (deep < 0.002) discard;
  vec3 view = normalize(vWorld - cameraPosition);
  float far = length(vWorld - cameraPosition);
  vec2 p = vWorld.xz;
  float t = uCaveTime;
  // Shallow water runs over stones towards the mouth: long low waves with finer ones across.
  vec2 bend = vec2(caveNoise(p * 0.7 + vec2(0.0, t * 0.13)), caveNoise(p * 0.7 + vec2(8.0, t * 0.13))) - 0.5;
  vec2 a = texture2D(uIceRipple, (p + bend * 0.5) * vec2(0.21, 0.37) + vec2(0.0, t * 0.035)).xy - 0.5;
  vec2 b = texture2D(uIceRipple, (p + bend * 0.2).yx * vec2(0.83, 0.52) + vec2(t * 0.06, 0.0)).yx - 0.5;
  vec2 c = texture2D(uIceRipple, p * vec2(1.7, 2.6) + vec2(0.1, t * 0.11)).xy - 0.5;
  float rough = 0.55 + 0.9 * caveNoise(p * vec2(0.8, 0.45) + 4.0);
  vec2 wave = (a * vec2(0.12, 0.34) + b * vec2(0.08, 0.2) + c * vec2(0.05, 0.12)) * rough * smoothstep(0.0, 0.05, deep) / (1.0 + far * 0.05);
  vec3 n = normalize(vec3(wave.x, 1.0, wave.y));
  float bounce = 0.02 + 0.98 * pow(1.0 - max(dot(n, -view), 0.0), 5.0);

  vec3 bent = refract(view, n, 0.75);
  vec3 bed = vWorld + bent * deep / max(-bent.y, 0.2);
  float name;
  float h = gravelHeight(bed.xz, name);
  vec3 albedo = mix(vec3(0.03, 0.032, 0.034), vec3(0.1, 0.1, 0.095), name * name) * (0.4 + 0.6 * smoothstep(0.0, 0.022, h));
  vec4 at = caveAt(vWorld + vec3(0.0, 0.2, 0.0));
  float sun = caveSunlit(vWorld + vec3(0.0, 0.1, 0.0), caveHash(gl_FragCoord.xy));
  float ripple = texture2D(uIceRipple, bed.xz * 0.5 + bend * 0.3 + t * 0.02).b;
  vec3 fall = caveFall(vWorld, vec3(0.0, 1.0, 0.0), at);
  vec3 color = albedo * fall * (0.8 + 0.9 * pow(ripple, 5.0));
  float path = deep / max(-bent.y, 0.2);
  color = mix(vec3(0.012, 0.05, 0.062) * fall, color, exp(-path * 5.0));

  vec3 back = reflect(view, n);
  back.y = abs(back.y);
  vec3 mirror;
  if (uMirrored > 0.5) {
    vec4 place = uMirrorView * vec4(vWorld + vec3(n.x, 0.0, n.z) * min(1.2 + far * 0.35, 4.0), 1.0);
    vec2 spot = place.xy / place.w;
    mirror = texture2D(uMirror, clamp(spot, 0.002, 0.998)).rgb;
  } else {
    mirror = caveMirror(vWorld + vec3(0.0, 0.15, 0.0), back);
  }
  mirror = min(mirror, vec3(6.0));
  color = mix(color, mirror, clamp(bounce * 1.25 + 0.05, 0.0, 0.96));
  // The sun leaves a long broken path on the waves.
  vec2 aside = vec2(dot(back.xz, vec2(uCaveSun.z, -uCaveSun.x)) * 9.0, (back.y - uCaveSun.y) * 3.1);
  float path_ = exp(-dot(aside, aside) * 1.6);
  float glint = pow(clamp(0.5 + (a.y + b.y * 0.8 + c.y * 0.9) * 1.6, 0.0, 1.0), 5.0);
  color += uCaveSunColor * sun * path_ * (0.05 + 1.1 * glint) * (0.35 + bounce);
  float edge = smoothstep(0.002, 0.018, deep);
  gl_FragColor = vec4(caveMist(color, cameraPosition, vWorld), edge);
  ${OUT}
}
`;

function stoneForm(index: number): THREE.BufferGeometry {
  const ball = new THREE.IcosahedronGeometry(1, 9);
  ball.deleteAttribute('uv');
  ball.deleteAttribute('normal');
  const geometry = mergeVertices(ball, 1e-4);
  const place = geometry.getAttribute('position');
  const point = new THREE.Vector3();
  const seed = 400 + index * 13;
  const cuts = Array.from({ length: 9 }, (_, cut) => {
    const [u, v] = [fieldNoise(cut * 3.7, index * 5.1, 0.5, seed), fieldNoise(cut * 2.3, index * 7.7, 3.5, seed + 1)];
    const [turn, up] = [u * 12.6, (v - 0.4) * 2];
    const ring = Math.sqrt(Math.max(0.05, 1 - Math.min(1, up * up)));
    return { normal: new THREE.Vector3(Math.cos(turn) * ring, up, Math.sin(turn) * ring).normalize(), reach: 0.62 + 0.26 * fieldNoise(cut * 5.3, index, 7.5, seed + 2) };
  });
  const squash = [0.62 + 0.16 * (index % 3), 0.78 + 0.08 * (index % 4)];
  for (let vertex = 0; vertex < place.count; vertex += 1) {
    point.fromBufferAttribute(place, vertex);
    let reach = 1;
    for (const { normal, reach: far } of cuts) {
      const toward = point.dot(normal);
      if (toward > 0) {
        const flat = far / toward;
        const blend = Math.max(0.2 - Math.abs(reach - flat), 0) / 0.2;
        reach = Math.min(reach, flat) - blend * blend * 0.05;
      }
    }
    reach *= 1 + (fieldNoise(point.x * 2.2 + 5, point.y * 2.2, point.z * 2.2, seed) - 0.5) * 0.2 + (fieldNoise(point.x * 7, point.y * 7, point.z * 7, seed + 3) - 0.5) * 0.05;
    place.setXYZ(vertex, point.x * reach, point.y * reach * squash[0], point.z * reach * squash[1]);
  }
  geometry.computeVertexNormals();
  return geometry;
}

function plainTone(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  geometry.setAttribute('tone', new THREE.BufferAttribute(new Float32Array(geometry.getAttribute('position').count * 4), 4));
  return geometry;
}

/** Sky, ground, stones and stream of an ice cave, and the light that its ice is seen in. */
export class CaveView {
  public readonly group = new THREE.Group();
  public readonly uniforms: Record<string, THREE.IUniform>;
  public readonly sunDirection = new THREE.Vector3(0, 0.1, -1);
  private readonly structure = createIceStructure();
  private readonly ripple = createRippleMap();
  private readonly volume: THREE.Data3DTexture;
  private readonly water: THREE.Mesh;
  private readonly mirrorTarget = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 0 });
  private readonly mirrorCamera = new THREE.PerspectiveCamera();
  private mirrorShare = 0;
  private readonly owned: { dispose(): void }[] = [];

  public constructor(cave: CaveShape, light: CaveLight) {
    const { count, min, size, data } = light;
    this.volume = new THREE.Data3DTexture(data as Uint8Array<ArrayBuffer>, ...count);
    this.volume.minFilter = THREE.LinearFilter;
    this.volume.magFilter = THREE.LinearFilter;
    this.volume.needsUpdate = true;
    const colour = (): THREE.IUniform<THREE.Vector3> => ({ value: new THREE.Vector3() });
    const { controls, half } = cave;
    const pitch = size.map((length, axis) => length / (count[axis] - 1));
    const tall = controls.height;
    this.uniforms = {
      uCave: { value: this.volume },
      uCaveMin: { value: new THREE.Vector3(...min).sub(new THREE.Vector3(...pitch).multiplyScalar(0.5)) },
      uCaveSize: { value: new THREE.Vector3(...size).add(new THREE.Vector3(...pitch)) },
      uCaveOpen: { value: new THREE.Vector2(-half, tall) },
      uCaveSun: { value: this.sunDirection },
      uCaveSunColor: colour(), uCaveZenith: colour(), uCaveHorizon: colour(), uCaveGlow: colour(),
      uCaveRoof: colour(), uCaveMouth: colour(), uCaveAbsorb: colour(),
      uCaveLamp: { value: new THREE.Vector4(cave.middle(half * 0.1) - 1.6, 1.1, half * 0.12, 0) },
      uCaveLampColor: { value: new THREE.Vector3(1, 0.5, 0.17) },
      uCaveAir: { value: new THREE.Vector2() },
      uCaveTime: { value: 0 },
      uIceStructure: { value: this.structure },
      uIceRipple: { value: this.ripple },
      uIceWall: { value: new THREE.Vector4(controls.bend, half, (controls.width / 2 + tall) * 0.52, tall) },
      uIceInside: { value: new THREE.Vector4(1, 1, 1, 1) },
      uIceSkin: { value: new THREE.Vector4(1, 1, 1, 2.6) },
      uIceSteps: { value: 6 },
      uClip: { value: -100 }
    };
    this.group.name = 'ice-cave';
    this.group.add(this.buildSky(), this.buildFloor(cave), ...this.buildStones(cave));
    this.water = this.buildWater(cave);
    this.group.add(this.water);
  }

  public setSky(sky: CaveSky): void {
    const [azimuth, elevation] = [(sky.azimuth * Math.PI) / 180, (sky.elevation * Math.PI) / 180];
    this.sunDirection.set(Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), Math.cos(azimuth) * Math.cos(elevation));
    const { uniforms } = this;
    uniforms.uCaveSunColor.value.set(...sky.sun);
    uniforms.uCaveZenith.value.set(...sky.zenith);
    uniforms.uCaveHorizon.value.set(...sky.horizon);
    uniforms.uCaveGlow.value.set(...sky.glow);
    uniforms.uCaveRoof.value.set(...sky.roof);
    uniforms.uCaveMouth.value.set(...sky.mouth);
    uniforms.uCaveLamp.value.w = sky.lamp;
    uniforms.uCaveAir.value.set(sky.mist, sky.stars);
  }

  public setIce(look: CaveIceLook): void {
    const { uniforms } = this;
    uniforms.uIceInside.value.set(look.fibres, look.fractures, look.bubbles, look.cloud);
    uniforms.uIceSkin.value.set(look.dirt, look.frost, look.wet, look.size);
    uniforms.uCaveAbsorb.value.set(...ABSORB).multiplyScalar(look.depth);
  }

  public setQuality({ steps, mirror }: CaveQuality): void {
    this.uniforms.uIceSteps.value = steps;
    this.mirrorShare = mirror;
    this.water.onBeforeRender = mirror > 0 ? this.reflect : (): void => undefined;
    (this.water.material as THREE.ShaderMaterial).uniforms.uMirrored.value = mirror > 0 ? 1 : 0;
  }

  public advance(seconds: number): void {
    this.uniforms.uCaveTime.value += seconds;
  }

  /** Make a lit material show clear ice. Meshes may carry `ice`: how far a point stands proud, and how fresh its face is. */
  public freeze<T extends THREE.Material>(material: T): T {
    const compile = material.onBeforeCompile;
    const key = material.customProgramCacheKey();
    material.onBeforeCompile = (shader, renderer) => {
      compile.call(material, shader, renderer);
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec2 ice;\nvarying vec3 vIceWorld;\nvarying vec3 vIceFacing;\nvarying vec2 vIce;')
        .replace('#include <project_vertex>', 'vIceWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvIceFacing = mat3(modelMatrix) * objectNormal;\nvIce = ice;\n#include <project_vertex>');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vIceWorld;\nvarying vec3 vIceFacing;\nvarying vec2 vIce;\nuniform float uClip;${CAVE_LIGHT}${ICE_COMMON}`)
        .replace('#include <opaque_fragment>', 'if (vIceWorld.y < uClip) discard;\noutgoingLight = iceLight(vIceWorld, normalize(vIceFacing) * (gl_FrontFacing ? 1.0 : -1.0), cameraPosition, vIce.x, vIce.y);\n#include <opaque_fragment>');
    };
    material.customProgramCacheKey = () => `${key}:ice-1`;
    return material;
  }

  public dispose(): void {
    [...this.owned, this.structure, this.ripple, this.volume, this.mirrorTarget].forEach((one) => one.dispose());
  }

  private shader(fragmentShader: string, more: Record<string, THREE.IUniform> = {}): THREE.ShaderMaterial {
    const material = new THREE.ShaderMaterial({ vertexShader: WORLD_VERTEX, fragmentShader, uniforms: { ...this.uniforms, ...more } });
    this.owned.push(material);
    return material;
  }

  private buildSky(): THREE.Mesh {
    const geometry = plainTone(new THREE.SphereGeometry(400, 24, 16));
    const material = this.shader(SKY_FRAGMENT);
    material.side = THREE.BackSide;
    material.depthWrite = false;
    this.owned.push(geometry);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = 'ice-cave-sky';
    mesh.renderOrder = -10;
    mesh.frustumCulled = false;
    return mesh;
  }

  /** A sheet over the ground, fine inside the cave and wide outside. */
  private sheet(cave: CaveShape, height: (x: number, z: number) => number, tone: (x: number, z: number) => number): THREE.BufferGeometry {
    const wide = cave.controls.width / 2 + cave.controls.bend * 1.4 + 1.5;
    const pitch = 0.14;
    const xs: number[] = [];
    const zs: number[] = [];
    for (let far = 60; far > wide; far *= 0.72) xs.push(-far);
    for (let x = -wide; x <= wide; x += pitch) xs.push(x);
    for (let far = wide * 1.3; far < 62; far *= 1.38) xs.push(far);
    for (let far = 140; far > 3; far *= 0.8) zs.push(-cave.half - far);
    for (let z = -cave.half - 3; z <= cave.half + 1; z += pitch) zs.push(z);
    const positions = new Float32Array(xs.length * zs.length * 3);
    const tones = new Float32Array(xs.length * zs.length * 4);
    zs.forEach((z, row) => xs.forEach((x, column) => {
      const at = column + row * xs.length;
      positions.set([x, height(x, z), z], at * 3);
      tones[at * 4] = tone(x, z);
    }));
    const indices: number[] = [];
    for (let row = 0; row < zs.length - 1; row += 1) {
      for (let column = 0; column < xs.length - 1; column += 1) {
        const at = column + row * xs.length;
        indices.push(at, at + xs.length, at + 1, at + 1, at + xs.length, at + xs.length + 1);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('tone', new THREE.BufferAttribute(tones, 4));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    this.owned.push(geometry);
    return geometry;
  }

  private buildFloor(cave: CaveShape): THREE.Mesh {
    const floor = new CaveFloor(cave);
    const mesh = new THREE.Mesh(this.sheet(cave, (x, z) => floor.height(x, z), () => 0), this.shader(FLOOR_FRAGMENT));
    mesh.name = 'ice-cave-floor';
    return mesh;
  }

  private buildWater(cave: CaveShape): THREE.Mesh {
    const floor = new CaveFloor(cave);
    const material = this.shader(WATER_FRAGMENT, {
      uMirror: { value: this.mirrorTarget.texture }, uMirrorView: { value: new THREE.Matrix4() }, uMirrored: { value: 0 }
    });
    material.transparent = true;
    const mesh = new THREE.Mesh(this.sheet(cave, () => 0, (x, z) => -floor.height(x, z)), material);
    mesh.name = 'ice-cave-water';
    mesh.renderOrder = 5;
    return mesh;
  }

  private buildStones(cave: CaveShape): THREE.Mesh[] {
    const stones = new CaveFloor(cave).stones().filter(({ ice }) => ice === 0);
    const material = this.shader(STONE_FRAGMENT);
    return Array.from({ length: FORMS }, (_, form) => {
      const own = stones.filter((stone) => stone.form === form);
      const geometry = stoneForm(form);
      const count = geometry.getAttribute('position').count;
      const tones = new Float32Array(count * 4);
      for (let vertex = 0; vertex < count; vertex += 1) {
        tones[vertex * 4] = form / FORMS;
        tones[vertex * 4 + 1] = geometry.getAttribute('position').getY(vertex) + 0.35;
      }
      geometry.setAttribute('tone', new THREE.BufferAttribute(tones, 4));
      this.owned.push(geometry);
      const mesh = new THREE.InstancedMesh(geometry, material, own.length);
      own.forEach((stone, index) => mesh.setMatrixAt(index, this.placeOf(stone)));
      mesh.name = 'ice-cave-stones';
      mesh.frustumCulled = false;
      return mesh;
    }).filter(({ count }) => count > 0);
  }

  private placeOf({ x, y, z, radius, yaw, tilt }: CaveStone): THREE.Matrix4 {
    return new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt, yaw, tilt * 0.6)), new THREE.Vector3(radius, radius, radius)
    );
  }

  /** Draw the cave as the still water shows it. */
  private readonly reflect = (renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): void => {
    if (this.uniforms.uClip.value > -50 || !(camera instanceof THREE.PerspectiveCamera)) {
      return;
    }
    const size = renderer.getDrawingBufferSize(new THREE.Vector2()).multiplyScalar(this.mirrorShare);
    this.mirrorTarget.setSize(Math.max(8, Math.round(size.x)), Math.max(8, Math.round(size.y)));
    const eye = this.mirrorCamera;
    eye.projectionMatrix.copy(camera.projectionMatrix);
    // A mirrored eye sees the scene upside down; the picture is read back through the same projection.
    const flip = new THREE.Matrix4().makeScale(1, -1, 1);
    eye.matrixAutoUpdate = false;
    eye.matrixWorldAutoUpdate = false;
    eye.matrixWorld.copy(flip).multiply(camera.matrixWorld).multiply(flip);
    eye.matrixWorldInverse.copy(eye.matrixWorld).invert();
    (this.water.material as THREE.ShaderMaterial).uniforms.uMirrorView.value
      .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(eye.projectionMatrix)
      .multiply(eye.matrixWorldInverse);
    const target = renderer.getRenderTarget();
    const { uClip, uIceSteps } = this.uniforms;
    const steps = uIceSteps.value;
    uClip.value = 0;
    uIceSteps.value = Math.min(steps, 3);
    this.water.visible = false;
    const autoClear = renderer.autoClear;
    const shadows = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.autoClear = true;
    renderer.setRenderTarget(this.mirrorTarget);
    renderer.render(scene, eye);
    renderer.setRenderTarget(target);
    renderer.autoClear = autoClear;
    renderer.shadowMap.autoUpdate = shadows;
    this.water.visible = true;
    uClip.value = -100;
    uIceSteps.value = steps;
  };
}
