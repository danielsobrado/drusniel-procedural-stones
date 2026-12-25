import * as THREE from 'three';
import { SNOW_CONFIG } from '../config/snowConfig';
import { AIR_COMMON, AIR_UNIFORMS } from '../engine/Air';
import { StoneRandom } from '../world/stones/StoneRandom';
import { findLedges } from './ledges';
import type { PowderStage } from './powderSources';

const SEED = 3307;
const WRAP = 3600;
const STEPS = 18;

const NOISE = `
float fallHash(vec2 p) {
  vec3 q = fract(p.xyx * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float fallNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(fallHash(i), fallHash(i + vec2(1.0, 0.0)), f.x), mix(fallHash(i + vec2(0.0, 1.0)), fallHash(i + 1.0), f.x), f.y);
}
`;

const VERTEX = `
/** Lip and drop; way out, width and own number. */
attribute vec4 lip;
attribute vec4 way;
/** 0 on the fall itself, 1 on the cloud where it lands. */
attribute float cloud;
uniform float uTime;
uniform vec3 uWind;
varying vec2 vPlace;
varying float vCloud;
varying float vLeft;
varying float vPulse;
varying float vSeed;
varying float vWide;
varying float vSunny;
varying vec3 vRay;
${NOISE}
${AIR_COMMON}
void main() {
  float drop = lip.w;
  float whole = sqrt(2.0 * drop / 9.81) * 1.15;
  float share = mix(position.y, 1.0, cloud);
  float gone = share * whole;
  // Whatever is here now left the lip that long ago, so a flow starts at the top and runs down.
  vLeft = uTime - gone;
  vPulse = smoothstep(0.22, 0.5, fallNoise(vec2(vLeft * 0.21 + way.w * 57.0, way.w * 13.0)));
  vec3 place = lip.xyz;
  place.y -= drop * share * share;
  place.xz += way.xy * (0.3 + 0.4 * gone) + uWind.xz * 0.12 * gone * gone;
  vec3 view = cameraPosition - place;
  vec3 aside = normalize(cross(vec3(0.0, 1.0, 0.0), view));
  float wide = way.z * mix(0.55 + 0.9 * share, 2.6, cloud);
  place += aside * position.x * wide;
  place.y += cloud * (position.y - 0.32) * (0.5 + way.z) + cloud * 0.12;
  place += uWind * cloud * position.y * 0.12;
  vPlace = vec2(position.x * 2.0, position.y);
  vCloud = cloud;
  vSeed = way.w * 91.0;
  vWide = way.z;
  vSunny = 0.5 + 0.5 * dot(way.xy, normalize(labAir[2].xz + 1e-5));
  vRay = place - cameraPosition;
  // A sheet right before the camera would only be a veil.
  vPulse *= smoothstep(1.5, 5.0, length(vRay));
  gl_Position = projectionMatrix * viewMatrix * vec4(place, 1.0);
}
`;

const FRAGMENT = `
uniform float uTime;
uniform float uAmount;
uniform vec3 uShade;
uniform vec3 uLight;
varying vec2 vPlace;
varying float vCloud;
varying float vLeft;
varying float vPulse;
varying float vSeed;
varying float vWide;
varying float vSunny;
varying vec3 vRay;
${NOISE}
${AIR_COMMON}
void main() {
  float across = vPlace.x;
  float shown;
  float bright;
  if (vCloud < 0.5) {
    float at = across * vWide + vSeed;
    float ropes = fallNoise(vec2(at * 11.0, vLeft * 1.7));
    float grains = fallNoise(vec2(at * 46.0, vLeft * 11.0)) * 0.6 + fallNoise(vec2(at * 120.0, vLeft * 27.0)) * 0.4;
    // Its sides wander and fray, and every thread leaves the lip at a height of its own.
    float sway = (fallNoise(vec2(vSeed, vLeft * 1.3)) - 0.5) * 0.5 + (fallNoise(vec2(at * 3.0, vLeft * 6.0)) - 0.5) * 0.5;
    float body = clamp(1.0 - pow(abs(across + sway * 0.5) * 1.25, 1.6), 0.0, 1.0);
    shown = smoothstep(0.42, 0.95, ropes * 0.55 + grains * 0.45 + body * 0.3) * smoothstep(0.0, 0.7, body) * smoothstep(1.0, 0.7, abs(across));
    float lipped = 0.02 + 0.2 * fallNoise(vec2(at * 7.0, 3.0));
    shown *= mix(1.0, 0.45, vPlace.y) * smoothstep(0.0, lipped, vPlace.y) * smoothstep(1.0, 0.7, vPlace.y) * 0.95;
    bright = 0.45 + 0.55 * grains;
  } else {
    vec2 spot = vec2(across * 1.6, vPlace.y * 1.4 - uTime * 0.22) + vSeed;
    float puff = fallNoise(spot * 1.7) * 0.55 + fallNoise(spot * 4.1 + 7.0) * 0.45;
    float body = max(0.0, 1.0 - length(vec2(across, (vPlace.y - 0.35) * 1.7)));
    shown = smoothstep(0.1, 0.9, puff * (0.4 + body)) * body * 0.6;
    bright = 0.6 + 0.4 * puff;
  }
  shown *= vPulse * uAmount;
  if (shown < 0.004) discard;
  float span = length(vRay);
  vec3 color = mix(uShade, uLight, clamp(bright * (0.45 + 0.6 * vSunny), 0.0, 1.0));
  color = mix(color, airColor(vRay / span), airShare(vRay, span) * 0.8);
  gl_FragColor = vec4(min(color, 1.0), min(shown, 0.95));
}
`;

/** A strip that falls and a cloud where it lands, as one shape. */
function fallShape(): THREE.InstancedBufferGeometry {
  const positions: number[] = [];
  const clouds: number[] = [];
  const indices: number[] = [];
  const strip = (steps: number, cloud: number): void => {
    const first = positions.length / 3;
    for (let step = 0; step <= steps; step += 1) {
      positions.push(-0.5, step / steps, 0, 0.5, step / steps, 0);
      clouds.push(cloud, cloud);
      if (step < steps) {
        const at = first + step * 2;
        indices.push(at, at + 2, at + 1, at + 1, at + 2, at + 3);
      }
    }
  };
  strip(STEPS, 0);
  strip(1, 1);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('cloud', new THREE.Float32BufferAttribute(clouds, 1));
  geometry.setIndex(indices);
  return geometry;
}

export interface FallsLook {
  /** How much runs off the ledges, 0 to 1. */
  readonly amount: number;
  readonly wind: THREE.Vector3;
  readonly light: THREE.Color;
  readonly shade: THREE.Color;
  readonly full: boolean;
}

/** Loose sand or snow that pours off ledges, now here and now there. */
export class Falls {
  public readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private stageKey = '';
  private laid = '';
  private stage: PowderStage | null = null;

  public constructor() {
    this.mesh = new THREE.Mesh(fallShape(), new THREE.ShaderMaterial({
      name: 'lab-falls', vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
      uniforms: {
        ...AIR_UNIFORMS, uTime: { value: 0 }, uAmount: { value: 0 }, uWind: { value: new THREE.Vector3() },
        uShade: { value: new THREE.Color() }, uLight: { value: new THREE.Color() }
      }
    }));
    this.mesh.name = 'lab-falls';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.visible = false;
    this.mesh.raycast = () => undefined;
  }

  /** Whether anything is falling. */
  public get moving(): boolean {
    return this.mesh.visible;
  }

  /** Tell which rocks there are; `key` names the scene, so that its ledges are searched only once. */
  public settle(key: string, stage: PowderStage): void {
    if (key !== this.stageKey) {
      this.stageKey = key;
      this.stage = stage;
    }
  }

  public set({ amount, wind, light, shade, full }: FallsLook): void {
    const { uniforms } = this.mesh.material;
    uniforms.uAmount.value = Math.min(1, 0.45 + amount * 0.55);
    uniforms.uWind.value.copy(wind);
    uniforms.uLight.value.copy(light);
    uniforms.uShade.value.copy(shade);
    const { most } = SNOW_CONFIG.falls;
    const count = amount > 0 ? Math.max(1, Math.round((full ? most.high : most.low) * amount)) : 0;
    const wanted = `${this.stageKey}:${count}`;
    if (count > 0 && this.stage !== null && wanted !== this.laid) {
      this.laid = wanted;
      this.place(this.stage, count);
    }
    this.mesh.visible = count > 0 && this.mesh.geometry.instanceCount > 0;
  }

  public advance(seconds: number): void {
    const { uTime } = this.mesh.material.uniforms;
    uTime.value = (uTime.value + seconds) % WRAP;
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }

  private place(stage: PowderStage, count: number): void {
    const random = StoneRandom.fromSeed(SEED);
    const ledges = findLedges(stage, count);
    const [least, most] = SNOW_CONFIG.falls.width;
    const lips = new Float32Array(ledges.length * 4);
    const ways = new Float32Array(ledges.length * 4);
    ledges.forEach(({ lip, out, drop }, index) => {
      lips.set([...lip, drop], index * 4);
      ways.set([...out, least + (most - least) * random.next() ** 1.6, random.next()], index * 4);
    });
    const { geometry } = this.mesh;
    geometry.setAttribute('lip', new THREE.InstancedBufferAttribute(lips, 4));
    geometry.setAttribute('way', new THREE.InstancedBufferAttribute(ways, 4));
    geometry.instanceCount = ledges.length;
  }
}
