import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CaveFloor, type CaveStone } from '../world/cave/CaveFloor';
import { stoneBody } from '../world/cave/CaveBodies';
import { LIGHT_SPAN, type CaveLight } from '../world/cave/CaveLight';
import type { CaveScene } from '../world/cave/CaveFormation';
import { CaveShape, type CaveControls } from '../world/cave/CaveShape';
import { CAVE_CONFIG, USUAL_CAVE_SKY, type CaveLook, type CaveQuality } from '../config/caveConfig';
import { CRYSTAL_CONFIG } from '../config/crystalConfig';
import { CAVE_LIGHT, GROUND_LIGHT, ICE_COMMON, ICE_OUTPUT, ROCK_LIGHT, SNOW_LIGHT } from './caveShader';
import { CrystalView } from './CrystalView';
import { createIceStructure, createIceWisps, createRippleMap } from './iceTextures';

type Colour = readonly [number, number, number];

/** Red dies first in ice, blue last; per metre at depth 1. */
const ABSORB: Colour = [1.1, 0.175, 0.075];
const FORMS = 6;
/** Stones up to this radius are pebbles, which need few triangles. */
const PEBBLE = 0.13;
/** Light of the lantern at strength 1. */
const LAMP = 3.5;
export const CAVE_NAME = 'ice-cave';
/** Nearest that a camera comes to ice or ground, and how far out of the mouth it may go. */
const WALL_CLEARANCE = 0.25;
const OUTSIDE_REACH = 9;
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

const WALL_SKIN = 'uniform vec4 uIceSkin;\n';

const SKY_FRAGMENT = `${FRAGMENT_HEAD}
void main() {
  gl_FragColor = vec4(caveSky(normalize(vWorld - cameraPosition)), 1.0);
  ${OUT}
}
`;

const FLOOR_FRAGMENT = `${FRAGMENT_HEAD}${GROUND_LIGHT}${WALL_SKIN}${ROCK_LIGHT}${SNOW_LIGHT}
uniform float uClip;
uniform float uCaveSnow;
void main() {
  if (vWorld.y < uClip) discard;
  float name;
  float other;
  float far = length(vWorld - cameraPosition);
  float step_ = 0.004 + far * 0.0025;
  float h = gravelHeight(vWorld.xz, far, name);
  float hx = gravelHeight(vWorld.xz + vec2(step_, 0.0), far, other);
  float hz = gravelHeight(vWorld.xz + vec2(0.0, step_), far, other);
  float calm = 1.0 / (1.0 + far * 0.22);
  float grain = caveNoise(vWorld.xz * 160.0);
  vec3 rough = vec3(caveNoise(vWorld.xz * 90.0), 0.5, caveNoise(vWorld.zx * 97.0 + 5.0)) - 0.5;
  vec3 n = normalize(vFacing - vec3(hx - h, 0.0, hz - h) / step_ * 0.75 * calm + rough * 0.55 * calm);
  vec3 albedo = mix(vec3(0.030, 0.031, 0.034), vec3(0.11, 0.10, 0.092), name * name) * (0.7 + 0.6 * grain);
  albedo *= 0.25 + 0.75 * smoothstep(0.0, 0.024, h);
  albedo *= 0.75;
  float shore = smoothstep(0.16, 0.0, vWorld.y + h * 0.5);
  albedo *= 1.0 - 0.5 * shore;
  float wet = 0.35 + 0.65 * shore;
  vec3 color = rockLight(vWorld, n, cameraPosition, albedo, wet) * (1.0 - vTone.x);
  if (uCaveSnow > 0.0) {
    float cover = uCaveSnow * 1.25 + (caveNoise(vWorld.xz * 0.8) - 0.5) * 0.5 + (caveNoise(vWorld.xz * 5.0) - 0.5) * 0.14 - h * 6.0 + min(vWorld.y, 0.3) * 0.9;
    float snow = smoothstep(0.62, 0.78, cover);
    vec2 drift = vec2(caveNoise(vWorld.xz * 1.6), caveNoise(vWorld.xz * 1.6 + 11.0)) - 0.5;
    color = mix(color, caveMist(snowLight(vWorld, normalize(vFacing + vec3(drift.x, 0.0, drift.y) * 0.35), cameraPosition), cameraPosition, vWorld), snow);
  }
  gl_FragColor = vec4(color, 1.0);
  ${OUT}
}
`;

const STONE_FRAGMENT = `${FRAGMENT_HEAD}${GROUND_LIGHT}${WALL_SKIN}${ROCK_LIGHT}${SNOW_LIGHT}
uniform float uClip;
uniform float uCaveSnow;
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
  vec3 color = rockLight(vWorld, n, cameraPosition, albedo * (0.4 + 0.6 * foot), wet);
  float snow = smoothstep(0.55, 0.75, vFacing.y + bump.x * 0.4 + (uCaveSnow - 0.5) * 0.3) * step(0.01, uCaveSnow);
  color = mix(color, snowLight(vWorld, vFacing, cameraPosition), snow);
  gl_FragColor = vec4(color, 1.0);
  ${OUT}
}
`;

const WATER_FRAGMENT = `${FRAGMENT_HEAD}${GROUND_LIGHT}${SNOW_LIGHT}
uniform sampler2D uIceStructure;
uniform sampler2D uIceWisps;
uniform float uCaveFrozen;
uniform float uCaveChop;
uniform float uCaveRipples;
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
  wave *= uCaveRipples * (1.0 - 0.93 * uCaveFrozen) * (1.0 + 1.5 * uCaveChop);
  vec3 n = normalize(vec3(wave.x, 1.0, wave.y));
  float bounce = 0.02 + 0.98 * pow(1.0 - max(dot(n, -view), 0.0), 5.0);

  vec3 bent = refract(view, n, 0.75);
  vec3 bed = vWorld + bent * deep / max(-bent.y, 0.2);
  float name;
  float h = gravelHeight(bed.xz, far, name);
  vec3 albedo = mix(vec3(0.03, 0.032, 0.034), vec3(0.1, 0.1, 0.095), name * name) * (0.4 + 0.6 * smoothstep(0.0, 0.022, h));
  vec4 at = caveAt(vWorld + vec3(0.0, 0.2, 0.0));
  float sun = caveSunlit(vWorld + vec3(0.0, 0.1, 0.0), caveHash(gl_FragCoord.xy));
  float ripple = texture2D(uIceRipple, bed.xz * 0.5 + bend * 0.3 + t * 0.02).b;
  vec3 fall = caveFall(vWorld, vec3(0.0, 1.0, 0.0), at);
  vec3 color = albedo * (fall * (0.8 + 0.9 * pow(ripple, 5.0)) + uCaveSunColor * sun * 0.1 * (0.5 + 1.5 * pow(ripple, 4.0)));
  float path = deep / max(-bent.y, 0.2);
  color = mix(vec3(0.012, 0.05, 0.062) * fall, color, exp(-path * 5.0));

  if (uCaveFrozen > 0.0) {
    // Clear ice over dark water: cracks and pale clouds at three depths.
    vec3 plate = vec3(0.002, 0.016, 0.04) * (0.4 + 2.0 * dot(fall, vec3(0.33)));
    for (int index = 2; index >= 0; index -= 1) {
      float low = 0.03 + float(index) * 0.16;
      vec3 q = vWorld + bent * low / max(-bent.y, 0.25);
      float turn = float(index) * 1.9;
      vec4 inside = texture2D(uIceStructure, mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * q.xz / (3.4 - float(index) * 0.7) + float(index) * 0.27);
      float wisp = texture2D(uIceWisps, q.xz / 3.1 + float(index) * 0.4).r;
      vec4 wide = texture2D(uIceStructure, q.xz * 0.11 + float(index) * 0.3);
      vec3 tint = exp(-vec3(3.2, 0.7, 0.35) * low * 2.0);
      float veil = smoothstep(0.48, 0.8, wide.a * 0.6 + inside.a * 0.4) * 0.16;
      float crack = smoothstep(0.25, 0.7, inside.g) * 1.1 + smoothstep(0.3, 0.7, inside.r) * 0.6 + inside.b * 0.6 + smoothstep(0.2, 0.8, wisp) * 0.5;
      plate = mix(plate, fall * tint * vec3(0.55, 0.85, 0.92), clamp(veil + crack * (0.75 - float(index) * 0.2), 0.0, 0.85));
    }
    color = mix(color, plate, uCaveFrozen);
  }
  vec3 back = reflect(view, n);
  back.y = abs(back.y);
  vec3 mirror;
  if (uMirrored > 0.5) {
    vec4 place = uMirrorView * vec4(vWorld + vec3(n.x, 0.0, n.z) * min(1.2 + far * 0.35, 4.0), 1.0);
    vec2 spot = place.xy / place.w;
    mirror = texture2D(uMirror, clamp(spot, 0.002, 0.998)).rgb;
  } else {
    mirror = caveMirror(vWorld + vec3(0.0, 0.15, 0.0), back);
    // The coarse light knows nothing of dark hollows.
    mirror *= mix(0.38, 1.0, smoothstep(0.7, 1.6, dot(mirror, vec3(0.3333))));
  }
  mirror = min(mirror, vec3(6.0));
  // On open water a white opening breaks up into ripples, each with a dark side.
  float bright = smoothstep(0.7, 1.6, dot(mirror, vec3(0.3333)));
  mirror *= mix(1.0, clamp(0.42 + (a.y * 0.9 + b.y * 1.3 + c.y * 1.5) * 1.5, 0.1, 1.0), uCaveChop * bright);
  color = mix(color, mirror, clamp(bounce * 1.25 + 0.05, 0.0, 0.96));
  // The sun leaves a long broken path on the waves.
  vec2 aside = vec2(dot(back.xz, vec2(uCaveSun.z, -uCaveSun.x)) * 9.0, (back.y - uCaveSun.y) * 2.2);
  float path_ = exp(-dot(aside, aside) * 1.6);
  float glint = pow(clamp(0.5 + (a.y + b.y * 0.8 + c.y * 0.9) * 1.6, 0.0, 1.0), 5.0);
  if (uCaveFrozen > 0.0) {
    // Wind has drawn the snow out into thin tongues that come from the banks.
    vec2 swept = vec2(p.x * 0.55 + p.y * 0.25, p.y * 1.5 - p.x * 0.3) + (vec2(caveNoise(p * 0.8), caveNoise(p * 0.8 + 9.0)) - 0.5) * 1.4;
    float lying = caveNoise(swept) * 0.5 + caveNoise(swept * 3.1) * 0.25 + caveNoise(p * 11.0) * 0.1 + caveNoise(p * 60.0) * 0.08 + 0.42 * smoothstep(0.17, 0.0, deep);
    float dusting = 0.35 * smoothstep(0.54, 0.76, lying) + 0.65 * smoothstep(0.66, 0.78, lying);
    color = mix(color, snowLight(vWorld, vec3(0.0, 1.0, 0.0), cameraPosition), dusting * uCaveFrozen * 0.85);
  }
  color += uCaveSunColor * sun * path_ * (0.1 + 2.6 * glint) * (0.4 + bounce) * (1.0 - 0.8 * uCaveFrozen);
  float edge = smoothstep(0.0, 0.05, deep + (caveNoise(p * 26.0) - 0.5) * 0.02);
  gl_FragColor = vec4(caveMist(color, cameraPosition, vWorld), edge);
  ${OUT}
}
`;

/** What the shaders of a cave are built for; whatever it lacks is left out of them. */
export interface CaveKind {
  /** Walls of rock instead of ice. */
  readonly rock: boolean;
  /** Without a way for daylight to get in. */
  readonly shut: boolean;
}

export const isShut = ({ mouth, skylight }: Pick<CaveControls, 'mouth' | 'skylight'>): boolean => mouth <= 0 && skylight <= 0;

const caveDefines = ({ rock, shut }: CaveKind): Record<string, string> => ({ ...(rock && { CAVE_ROCK: '' }), ...(shut && { CAVE_SHUT: '' }) });

function stoneForm(form: number, parts: number, rugged: boolean): THREE.BufferGeometry {
  const { positions, normals, indices } = stoneBody(form, false, parts, false, rugged);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setIndex(indices);
  return geometry;
}

/** How far a point lies inside a mined hole; negative outside. */
function holeRoom(place: THREE.Vector3, middle: THREE.Vector3, reach: THREE.Vector3): number {
  const share = place.clone().sub(middle).divide(reach).length();
  return (1 - share) * Math.min(reach.x, reach.y, reach.z);
}

/** Glare and rays of a sun that looks past an edge. */
function buildBurst(): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Vector3() }, uShown: { value: 0 } },
    vertexShader: 'varying vec2 vPlace;\nvoid main() {\n  vPlace = position.xy / 13.0;\n  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);\n}',
    fragmentShader: `
uniform vec3 uColor;
uniform float uShown;
varying vec2 vPlace;
void main() {
  float away = length(vPlace);
  float turn = atan(vPlace.y, vPlace.x) + 0.2;
  // Uneven rays: each has its own length, and most are hardly there.
  float ray = turn * 2.86;
  float own = fract(sin(floor(ray + 0.5) * 91.7) * 4375.5);
  float rays = pow(abs(cos(ray * 3.14159)), 90.0) * own * own * exp(-away * mix(46.0, 15.0, own));
  float light = 0.5 * exp(-away * away * 2600.0) + 0.16 * exp(-away * 26.0) + 0.035 * exp(-away * 7.0) + rays * 0.32;
  gl_FragColor = vec4(uColor * light * vec3(1.0, 0.8, 0.5) * smoothstep(1.0, 0.6, away) * uShown, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`,
    blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, transparent: true
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(26, 26), material);
  mesh.name = `${CAVE_NAME}-burst`;
  mesh.renderOrder = 20;
  mesh.frustumCulled = false;
  return mesh;
}

/** A small storm lantern that stands on the bank. */
function buildLantern(): THREE.Group {
  const group = new THREE.Group();
  const metal = new THREE.MeshBasicMaterial({ color: 0x0b0908 });
  const flame = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 2.4, 0.8) });
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material, y: number): void => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.y = y;
    group.add(mesh);
  };
  add(new THREE.CylinderGeometry(0.075, 0.085, 0.05, 16), metal, 0.03);
  add(new THREE.SphereGeometry(0.05, 14, 10).scale(1, 1.5, 1), flame, 0.14);
  add(new THREE.CylinderGeometry(0.03, 0.072, 0.05, 16), metal, 0.25);
  add(new THREE.TorusGeometry(0.07, 0.006, 6, 20), metal, 0.31);
  for (let side = 0; side < 4; side += 1) {
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.2, 5), metal);
    rod.position.set(Math.cos((side * Math.PI) / 2) * 0.07, 0.14, Math.sin((side * Math.PI) / 2) * 0.07);
    group.add(rod);
  }
  group.name = `${CAVE_NAME}-lantern`;
  return group;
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
  private structure: THREE.DataTexture | undefined;
  private ripple: THREE.DataTexture | undefined;
  private wisps: THREE.DataTexture | undefined;
  private readonly burst = buildBurst();
  private readonly lantern = buildLantern();
  private readonly crystals: CrystalView;
  private bright: CaveScene['lamps'] = [];
  private gems: THREE.Data3DTexture | undefined;
  private volume: THREE.Data3DTexture | undefined;
  private light: CaveLight | undefined;
  private holes: { readonly middle: THREE.Vector3; readonly reach: THREE.Vector3 }[] = [];
  private water: THREE.Mesh | undefined;
  private cave: CaveShape | undefined;
  private floor: CaveFloor | undefined;
  private readonly mirrorTarget = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 0 });
  private readonly mirrorCamera = new THREE.PerspectiveCamera();
  private mirrorShare = 0;
  private defines: Record<string, string> = {};
  private owned: { dispose(): void }[] = [];

  public constructor() {
    const colour = (): THREE.IUniform<THREE.Vector3> => ({ value: new THREE.Vector3() });
    this.uniforms = {
      uCave: { value: null }, uCaveMin: colour(), uCaveSize: colour(), uCaveOpen: { value: new THREE.Vector2() }, uCaveMouthAt: { value: 0 },
      uCaveSun: { value: this.sunDirection },
      uCaveSunColor: colour(), uCaveZenith: colour(), uCaveHorizon: colour(), uCaveGlow: colour(),
      uCaveRoof: colour(), uCaveMouth: colour(), uCaveAbsorb: colour(),
      uCaveLamp: { value: new THREE.Vector4() },
      uCaveLampColor: { value: new THREE.Vector3(1, 0.5, 0.17) },
      uCaveAir: { value: new THREE.Vector4() },
      uCaveTime: { value: 0 },
      uIceStructure: { value: null },
      uIceRipple: { value: null },
      uIceWisps: { value: null },
      uIceInside: { value: new THREE.Vector4(1, 1, 1, 1) },
      uIceSkin: { value: new THREE.Vector4(1, 1, 1, 2.6) },
      uIceSteps: { value: 6 },
      uCaveSnow: { value: 0 },
      uCaveFrozen: { value: 0 },
      uCaveSculpt: { value: 0 },
      uCaveChop: { value: 0 },
      uCaveRipples: { value: 1 },
      uCaveGems: { value: null },
      uGemLight: { value: [new THREE.Vector3(), new THREE.Vector3()] },
      uGemLit: { value: 0 },
      uCaveRim: { value: 0 },
      uCaveTemper: { value: 0 },
      uCaveBoulder: { value: new THREE.Vector4(0, -99, 0, 1) },
      uClip: { value: -100 }
    };
    this.group.name = CAVE_NAME;
    this.crystals = new CrystalView(this.uniforms);
  }

  /** The cave on stage; none leaves the stage as it was. */
  public show(scene: CaveScene | undefined, quality: CaveQuality = CAVE_CONFIG.quality.high): void {
    this.clear();
    if (scene === undefined) {
      return;
    }
    const { controls, seed, light: { count, min, size, data } } = scene;
    this.light = scene.light;
    this.holes = [];
    const cave = new CaveShape(controls, seed);
    this.cave = cave;
    this.floor = new CaveFloor(cave);
    this.structure ??= createIceStructure();
    this.ripple ??= createRippleMap();
    this.wisps ??= createIceWisps();
    this.group.add(this.burst);
    this.volume = new THREE.Data3DTexture(data.slice() as Uint8Array<ArrayBuffer>, ...count);
    this.volume.minFilter = THREE.LinearFilter;
    this.volume.magFilter = THREE.LinearFilter;
    this.volume.needsUpdate = true;
    const { uniforms } = this;
    const pitch = new THREE.Vector3(...size.map((length, axis) => length / (count[axis] - 1)));
    const { half } = cave;
    const tall = controls.height;
    uniforms.uCave.value = this.volume;
    uniforms.uCaveMin.value.set(...min).addScaledVector(pitch, -0.5);
    uniforms.uCaveSize.value.set(...size).add(pitch);
    uniforms.uCaveOpen.value.set(-half, tall);
    uniforms.uIceStructure.value = this.structure;
    uniforms.uIceRipple.value = this.ripple;
    uniforms.uIceWisps.value = this.wisps;
    this.defines = caveDefines({ rock: controls.rock > 0.5, shut: isShut(controls) });
    this.bright = scene.lamps;
    this.lightCrystals(scene, quality.crystals);
    uniforms.uCaveSnow.value = controls.snow;
    uniforms.uCaveFrozen.value = controls.frozen;
    uniforms.uCaveSculpt.value = controls.sculpt;
    uniforms.uCaveChop.value = controls.shelf > 0 ? 1 : 0;
    uniforms.uCaveBoulder.value.set(...cave.boulder);
    uniforms.uCaveMouthAt.value = cave.middle(-half);
    const lampZ = half * 0.12;
    const [stream, wide] = this.floor.stream(lampZ);
    let lampX = stream - wide - 0.7;
    while (cave.ice(lampX, 0.5, lampZ) < 0.7 && lampX < stream) {
      lampX += 0.1;
    }
    uniforms.uCaveLamp.value.set(lampX, this.floor.height(lampX, lampZ) + 0.32, lampZ, uniforms.uCaveLamp.value.w);
    this.group.add(this.buildSky(), this.buildFloor(cave, this.floor, quality.ground), ...this.buildStones(this.floor, quality.stones));
    this.group.add(this.lantern);
    this.lantern.position.set(lampX, this.floor.height(lampX, lampZ), lampZ);
    if (controls.stream > 0) {
      this.water = this.buildWater(cave, this.floor, quality.ground);
      this.group.add(this.water);
    }
    this.setMirror();
  }

  /** Crystals and the light they throw; an empty picture stands in where there are none. */
  private lightCrystals({ crystals, light }: CaveScene, least: number): void {
    const { uniforms } = this;
    this.gems = crystals === undefined
      ? new THREE.Data3DTexture(new Uint8Array(2), 1, 1, 1)
      : new THREE.Data3DTexture(crystals.light.slice() as Uint8Array<ArrayBuffer>, ...light.count);
    this.gems.format = THREE.RGFormat;
    this.gems.minFilter = THREE.LinearFilter;
    this.gems.magFilter = THREE.LinearFilter;
    this.gems.unpackAlignment = 1;
    this.gems.needsUpdate = true;
    uniforms.uCaveGems.value = this.gems;
    uniforms.uGemLit.value = crystals === undefined ? 0 : 1;
    this.crystals.defines = this.defines;
    this.crystals.show(crystals?.all.filter(({ length }) => length >= least) ?? [], light);
    this.group.add(this.crystals.group);
  }

  /** The crystals as plain geometry in the space of the scene, without the smallest ones. */
  public crystalSolid(least = 0): THREE.BufferGeometry | undefined {
    return this.crystals.solid(least);
  }

  /** Ground, stones and water as plain geometry in the space of the scene, for collision and export. */
  public solids(pitch: number, [pebbles, boulders]: readonly [number, number], least = 0): [THREE.BufferGeometry, THREE.BufferGeometry | undefined, THREE.BufferGeometry | undefined] {
    const { cave, floor } = this;
    if (cave === undefined || floor === undefined) {
      throw new Error('There is no cave on stage.');
    }
    const plain = (geometry: THREE.BufferGeometry): THREE.BufferGeometry => geometry.deleteAttribute('tone');
    const forms = Array.from({ length: FORMS }, (_, form) => [stoneForm(form, pebbles, cave.controls.sculpt > 0), stoneForm(form, boulders, cave.controls.sculpt > 0)] as const);
    const placed = floor.stones().filter(({ ice, radius }) => ice === 0 && radius >= least).map((stone) => forms[stone.form][stone.radius > PEBBLE ? 1 : 0].clone().applyMatrix4(this.placeOf(stone)));
    const stones = placed.length === 0 ? undefined : mergeGeometries(placed);
    [...placed, ...forms.flat()].forEach((one) => one.dispose());
    return [
      plain(this.sheet(cave, (x, z) => floor.height(x, z), () => 0, pitch)),
      stones,
      cave.controls.stream > 0 ? plain(this.sheet(cave, () => 0, (x, z) => -floor.height(x, z), pitch, true)) : undefined
    ];
  }

  /** A dry place near the back to start a walk from. */
  public get entrance(): THREE.Vector3 {
    const { cave, floor } = this;
    const { plan } = cave!;
    if (plan !== undefined) {
      const start = plan.to - 1;
      return new THREE.Vector3(plan.way(start), floor!.height(plan.way(start), start), start);
    }
    const z = cave!.half * 0.5;
    const [stream, wide] = floor!.stream(z);
    let x = stream - wide - 0.5;
    while (cave!.ice(x, 0.8, z) < 0.6 && x < stream + 3) {
      x += 0.1;
    }
    return new THREE.Vector3(x, floor!.height(x, z), z);
  }

  /** Lamps that light a cave as its crystals do, for scenes and files without its shader; strongest first. */
  public lamps(): THREE.PointLight[] {
    const colours = this.uniforms.uGemLight.value as THREE.Vector3[];
    return this.bright.map(({ at, species, power }) => {
      const { x, y, z } = colours[species];
      const most = Math.max(x, y, z, 1e-3);
      const lamp = new THREE.PointLight(new THREE.Color(x / most, y / most, z / most), power * most * Math.PI, CRYSTAL_CONFIG.light.reach);
      lamp.position.set(...at);
      return lamp;
    });
  }

  /** Light of the crystals on the same grid; undefined without any. */
  public get crystalLight(): Uint8Array | undefined {
    return this.uniforms.uGemLit.value > 0 ? (this.gems!.image.data as unknown as Uint8Array) : undefined;
  }

  /** The coarse light of the whole cave. */
  public get lightData(): CaveLight {
    return this.light!;
  }

  /** How bright white things look inside, 0.2 to 1. */
  public get brightness(): number {
    const { x, y, z } = this.uniforms.uCaveRoof.value as THREE.Vector3;
    return THREE.MathUtils.clamp((x + y + z) / 4, 0.2, 1);
  }

  /** Whether its walls are rock instead of ice. */
  public get rocky(): boolean {
    return (this.cave?.controls.rock ?? 0) > 0;
  }

  public get shown(): boolean {
    return this.cave !== undefined;
  }

  /** Keep a camera in the air: it stops short of walls and ground on its way out from what it looks at. */
  public confine(position: THREE.Vector3, target: THREE.Vector3): void {
    const { cave } = this;
    if (cave === undefined) {
      return;
    }
    target.z = THREE.MathUtils.clamp(target.z, -cave.half - 2, cave.half - 1.5);
    const [wide, tall] = cave.section(target.z);
    const middle = cave.middle(target.z);
    target.x = THREE.MathUtils.clamp(target.x, middle - wide * 0.8, middle + wide * 0.8);
    target.y = THREE.MathUtils.clamp(target.y, 0.2, cave.lift(target.z) + tall * 0.8);
    const heart = new THREE.Vector3(middle, cave.lift(target.z) + Math.min(1.4, tall * 0.5), target.z);
    for (let tries = 0; tries < 24 && this.room(target) < WALL_CLEARANCE; tries += 1) {
      target.lerp(heart, 0.12);
    }
    const way = position.clone().sub(target);
    const far = way.length();
    if (far < 1e-4) {
      return;
    }
    way.divideScalar(far);
    const place = target.clone();
    let gone = 0;
    while (gone < far) {
      const room = this.room(place) - WALL_CLEARANCE;
      if (room < 0.004) {
        break;
      }
      gone = Math.min(far, gone + Math.min(room * 0.8, 0.8));
      place.copy(target).addScaledVector(way, gone);
    }
    if (gone < far || this.room(place) < WALL_CLEARANCE * 0.5) {
      position.copy(target).addScaledVector(way, Math.max(0.05, gone));
    }
  }

  /** Let air and light into a hole that has been mined, given the box round it; without one the ice is whole again. */
  public dig(hole?: { readonly min: readonly number[]; readonly max: readonly number[] }): void {
    const { volume, light } = this;
    if (volume === undefined || light === undefined) {
      return;
    }
    const data = volume.image.data as Uint8Array;
    if (hole === undefined) {
      this.holes = [];
      data.set(light.data);
      volume.needsUpdate = true;
      return;
    }
    const middle = new THREE.Vector3(...hole.min).add(new THREE.Vector3(...hole.max)).multiplyScalar(0.5);
    const reach = new THREE.Vector3(...hole.max).sub(middle).multiplyScalar(0.82);
    this.holes.push({ middle, reach });
    const { count, min, size } = light;
    const place = new THREE.Vector3();
    for (let z = 0, at = 0; z < count[2]; z += 1) {
      for (let y = 0; y < count[1]; y += 1) {
        for (let x = 0; x < count[0]; x += 1, at += 4) {
          place.set(...min).add(new THREE.Vector3((x * size[0]) / (count[0] - 1), (y * size[1]) / (count[1] - 1), (z * size[2]) / (count[2] - 1)));
          const inside = holeRoom(place, middle, reach);
          if (inside > -0.5) {
            data[at] = Math.max(data[at], Math.round(THREE.MathUtils.clamp(inside / LIGHT_SPAN / 2 + 0.5, 0, 1) * 255));
          }
        }
      }
    }
    volume.needsUpdate = true;
  }

  /** Free space in the cave and in what has been mined out of it. */
  private hollowAt(x: number, y: number, z: number): number {
    const place = new THREE.Vector3(x, y, z);
    return this.holes.reduce((room, { middle, reach }) => Math.max(room, holeRoom(place, middle, reach)), this.cave!.ice(x, y, z));
  }

  /** Let the sun flare in the lens as far as its disc shows past the ice. */
  public flare(camera: THREE.PerspectiveCamera): void {
    const { cave, burst, sunDirection } = this;
    if (cave === undefined) {
      return;
    }
    const across = new THREE.Vector3(sunDirection.z, 0, -sunDirection.x).normalize();
    const up = new THREE.Vector3().crossVectors(sunDirection, across);
    const tries = 13;
    let seen = 0;
    for (let index = 0; index < tries; index += 1) {
      const reach = 0.014 * Math.sqrt((index + 0.5) / tries);
      const way = sunDirection.clone().addScaledVector(across, Math.cos(index * 2.4) * reach).addScaledVector(up, Math.sin(index * 2.4) * reach).normalize();
      const place = camera.position.clone();
      let open = true;
      for (let step = 0; step < 48 && open && place.z > -cave.half - 1.5; step += 1) {
        const room = this.hollowAt(place.x, place.y, place.z);
        open = room > 0.015 && place.y < 40;
        place.addScaledVector(way, Math.max(0.05, room * 0.8));
      }
      seen += open ? 1 : 0;
    }
    burst.visible = seen > 0;
    (burst.material as THREE.ShaderMaterial).uniforms.uShown.value = seen / tries;
    burst.position.copy(camera.position).addScaledVector(sunDirection, 50);
    burst.quaternion.copy(camera.quaternion);
  }

  /** Height of the ground inside. */
  public groundAt(x: number, z: number): number {
    return this.floor?.height(x, z) ?? 0;
  }

  /** Free space round a point: to the ice, to the ground, and to the end of the land outside. */
  private room({ x, y, z }: THREE.Vector3): number {
    const ground = y - this.floor!.height(x, z);
    return z < -this.cave!.half - 1.5 ? Math.min(ground, z + this.cave!.half + OUTSIDE_REACH, 6 - y, 9 - Math.abs(x)) : Math.min(ground, this.hollowAt(x, y, z));
  }

  /** Light and look of the cave; angles of the sun in degrees. */
  public setLook(look: CaveLook, azimuth: number, elevation: number, strength = 1): void {
    const sky = CAVE_CONFIG.skies[look.sky] ?? CAVE_CONFIG.skies[USUAL_CAVE_SKY];
    const [turn, rise] = [THREE.MathUtils.degToRad(azimuth), THREE.MathUtils.degToRad(elevation)];
    this.sunDirection.set(Math.sin(turn) * Math.cos(rise), Math.sin(rise), Math.cos(turn) * Math.cos(rise));
    const { uniforms } = this;
    uniforms.uCaveSunColor.value.set(...sky.sun).multiplyScalar(strength);
    uniforms.uCaveZenith.value.set(...sky.zenith);
    (this.burst.material as THREE.ShaderMaterial).uniforms.uColor.value.set(...sky.sun).multiplyScalar(strength);
    uniforms.uCaveHorizon.value.set(...sky.horizon);
    uniforms.uCaveGlow.value.set(...sky.glow);
    uniforms.uCaveRoof.value.set(...sky.roof);
    uniforms.uCaveMouth.value.set(...sky.mouth);
    uniforms.uCaveLamp.value.w = look.lamp * LAMP;
    this.lantern.visible = look.lamp > 0;
    uniforms.uCaveAir.value.set(look.mist, sky.stars, look.haze, look.fill);
    uniforms.uIceInside.value.set(look.fibres, look.fractures, look.bubbles, look.cloud);
    uniforms.uIceSkin.value.set(look.dirt, look.frost, look.wet, look.size);
    uniforms.uCaveRipples.value = look.ripples;
    uniforms.uCaveRim.value = look.rim;
    uniforms.uCaveTemper.value = look.temper;
    this.crystals.setLook(look);
    uniforms.uCaveAbsorb.value.set(...ABSORB).multiplyScalar(look.depth);
  }

  public setQuality({ steps, mirror }: CaveQuality): void {
    this.uniforms.uIceSteps.value = steps;
    this.mirrorShare = mirror;
    this.setMirror();
  }

  private setMirror(): void {
    if (this.water !== undefined) {
      this.water.onBeforeRender = this.mirrorShare > 0 ? this.reflect : (): void => undefined;
      (this.water.material as THREE.ShaderMaterial).uniforms.uMirrored.value = this.mirrorShare > 0 ? 1 : 0;
    }
  }

  public advance(seconds: number): void {
    this.uniforms.uCaveTime.value += seconds;
  }

  /** Make a lit material show the walls of a cave. Meshes may carry `ice`: how far a point stands proud, and how fresh its face is. */
  public freeze<T extends THREE.Material>(material: T, kind: CaveKind): T {
    const defines = Object.keys(caveDefines(kind));
    const compile = material.onBeforeCompile;
    const key = material.customProgramCacheKey();
    material.onBeforeCompile = (shader, renderer) => {
      compile.call(material, shader, renderer);
      Object.assign(shader.uniforms, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec2 ice;\nvarying vec3 vIceWorld;\nvarying vec3 vIceFacing;\nvarying vec2 vIce;')
        .replace('#include <project_vertex>', 'vIceWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvIceFacing = mat3(modelMatrix) * objectNormal;\nvIce = ice;\n#include <project_vertex>');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${defines.map((name) => `#define ${name}\n`).join('')}varying vec3 vIceWorld;\nvarying vec3 vIceFacing;\nvarying vec2 vIce;\nuniform float uClip;${CAVE_LIGHT}${SNOW_LIGHT}${ICE_COMMON}${ROCK_LIGHT}`)
        .replace('#include <opaque_fragment>', `${ICE_OUTPUT}#include <opaque_fragment>`);
    };
    material.customProgramCacheKey = () => `${key}:cave:${defines.join()}`;
    return material;
  }

  public dispose(): void {
    this.clear();
    [this.structure, this.ripple, this.wisps, this.mirrorTarget].forEach((one) => one?.dispose());
  }

  private clear(): void {
    this.group.clear();
    this.owned.forEach((one) => one.dispose());
    this.volume?.dispose();
    this.gems?.dispose();
    this.crystals.clear();
    this.owned = [];
    this.cave = undefined;
    this.floor = undefined;
    this.water = undefined;
  }

  private shader(fragmentShader: string, more: Record<string, THREE.IUniform> = {}): THREE.ShaderMaterial {
    const material = new THREE.ShaderMaterial({ defines: this.defines, vertexShader: WORLD_VERTEX, fragmentShader, uniforms: { ...this.uniforms, ...more } });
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
  private sheet(cave: CaveShape, height: (x: number, z: number) => number, tone: (x: number, z: number) => number, pitch: number, wet = false): THREE.BufferGeometry {
    const wide = cave.controls.width / 2 + cave.controls.bend * 1.4 + 1.5;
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
        // Water is laid only where the ground lies under it.
        if (wet && [at, at + 1, at + xs.length, at + xs.length + 1].every((corner) => tones[corner * 4] <= 0)) {
          continue;
        }
        indices.push(at, at + xs.length, at + 1, at + 1, at + xs.length, at + xs.length + 1);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('tone', new THREE.BufferAttribute(tones, 4));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return geometry;
  }

  private keep<T extends { dispose(): void }>(one: T): T {
    this.owned.push(one);
    return one;
  }

  private buildFloor(cave: CaveShape, floor: CaveFloor, pitch: number): THREE.Mesh {
    const near = floor.stones().filter(({ radius, z }) => radius > 0.11 && z > -cave.half);
    const shade = (x: number, z: number): number =>
      cave.controls.sculpt > 0 && z > -cave.half && Math.abs(x - cave.middle(z)) < cave.controls.width ? 1 - floor.openness(x, z, near) : 0;
    const mesh = new THREE.Mesh(this.keep(this.sheet(cave, (x, z) => floor.height(x, z), shade, pitch)), this.shader(FLOOR_FRAGMENT));
    mesh.name = 'ice-cave-floor';
    return mesh;
  }

  private buildWater(cave: CaveShape, floor: CaveFloor, pitch: number): THREE.Mesh {
    const material = this.shader(WATER_FRAGMENT, {
      uMirror: { value: this.mirrorTarget.texture }, uMirrorView: { value: new THREE.Matrix4() }, uMirrored: { value: 0 }
    });
    material.transparent = true;
    const mesh = new THREE.Mesh(this.keep(this.sheet(cave, () => 0, (x, z) => -floor.height(x, z), pitch, true)), material);
    mesh.name = 'ice-cave-water';
    mesh.renderOrder = 5;
    return mesh;
  }

  private buildStones(floor: CaveFloor, [pebbles, boulders]: readonly [number, number]): THREE.Mesh[] {
    const stones = floor.stones().filter(({ ice }) => ice === 0);
    const material = this.shader(STONE_FRAGMENT);
    return Array.from({ length: FORMS * 2 }, (_, index) => {
      const form = index % FORMS;
      const large = index >= FORMS;
      const own = stones.filter((stone) => stone.form === form && stone.radius > PEBBLE === large);
      const geometry = stoneForm(form, large ? boulders : pebbles, this.uniforms.uCaveSculpt.value > 0);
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
    const water = this.water!;
    (water.material as THREE.ShaderMaterial).uniforms.uMirrorView.value
      .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(eye.projectionMatrix)
      .multiply(eye.matrixWorldInverse);
    const target = renderer.getRenderTarget();
    const { uClip, uIceSteps } = this.uniforms;
    const steps = uIceSteps.value;
    // Carved ice goes on a little below the water, so no gap shows along its edge.
    uClip.value = this.uniforms.uCaveSculpt.value + this.uniforms.uCaveChop.value > 0 ? -0.12 : 0;
    uIceSteps.value = Math.min(steps, 3);
    const flaring = this.burst.visible;
    this.burst.visible = false;
    water.visible = false;
    this.crystals.mirroring = true;
    const autoClear = renderer.autoClear;
    const shadows = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.autoClear = true;
    renderer.setRenderTarget(this.mirrorTarget);
    renderer.render(scene, eye);
    renderer.setRenderTarget(target);
    renderer.autoClear = autoClear;
    renderer.shadowMap.autoUpdate = shadows;
    water.visible = true;
    this.crystals.mirroring = false;
    this.burst.visible = flaring;
    uClip.value = -100;
    uIceSteps.value = steps;
  };
}
