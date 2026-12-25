import * as THREE from 'three';
import { SNOW_CONFIG } from '../config/snowConfig';
import { AIR_COMMON, AIR_UNIFORMS } from '../engine/Air';
import { StoneRandom } from '../world/stones/StoneRandom';
import { powderSources, type PowderStage } from './powderSources';

export const POWDER_NAME = 'lab-powder';

const SEED = 8221;
/** Seconds after which the clock starts over. */
const WRAP = 3600;
const NEVER = -1e6;

const VERTEX = `
/** Place it leaves from, and whether that is a crest. */
attribute vec4 source;
attribute vec4 roll;
/** Moment a puff was kicked up, or below 0 for powder the wind takes again and again. */
attribute float born;
uniform float uTime;
uniform float uAmount;
uniform vec3 uWind;
uniform vec2 uPlume;
uniform float uKickLife;
uniform float uKickSize;
varying vec2 vCorner;
varying vec3 vRay;
varying float vShow;
varying float vRoll;
varying float vAge;
/** 1 for powder from feet, which is thick enough to be white. */
varying float vFresh;

float gustAt(float x) {
  float i = floor(x);
  float f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(fract(sin(i * 12.9898) * 43758.5453), fract(sin((i + 1.0) * 12.9898) * 43758.5453), f);
}

void main() {
  float speed = length(uWind);
  vec3 along = uWind / max(speed, 0.01);
  vec3 place = source.xyz;
  float size;
  float flat_ = 1.0;
  vFresh = 0.0;
  if (born > ${NEVER.toFixed(1)}) {
    float age = (uTime - born) / uKickLife;
    vAge = clamp(age, 0.0, 1.0);
    vShow = step(0.0, age) * step(age, 1.0) * smoothstep(0.0, 0.08, age) * pow(1.0 - vAge, 1.2) * 0.95;
    vFresh = 1.0;
    float out_ = 1.0 - pow(1.0 - vAge, 2.5);
    float turn = roll.x * 6.2831853;
    place += vec3(sin(turn), 0.0, cos(turn)) * out_ * 0.28 * (0.4 + roll.y) * uKickSize;
    place.y += 0.05 + out_ * 0.3 * roll.z - vAge * vAge * 0.16;
    place += uWind * vAge * uKickLife * 0.25;
    size = mix(0.1, 0.55, out_) * (0.6 + 0.6 * roll.w) * uKickSize;
  } else {
    float period = mix(2.6, 5.4, roll.x);
    float phase = uTime / period + roll.y;
    vAge = fract(phase);
    // The wind comes in gusts that run over the scene.
    float gust = gustAt(uTime * 0.32 - dot(source.xyz, along) * 0.09 + roll.z * 0.6);
    gust = smoothstep(0.12, 0.62, gust);
    float crest = source.w;
    float reach = speed * period * mix(0.55, 0.42, crest);
    float eased = vAge * (0.7 + 0.3 * vAge);
    place += along * reach * eased;
    float sway = uTime * 0.8 + roll.w * 20.0;
    place += vec3(sin(sway), 0.4 * sin(sway * 1.7), cos(sway * 0.8)) * 0.16 * vAge;
    place.y += mix(0.1 + 0.12 * roll.w, 0.02 + sin(vAge * 2.4) * 0.35 * roll.w - vAge * vAge * 0.9, crest);
    size = mix(uPlume.x, uPlume.y, sqrt(vAge)) * (0.6 + 0.8 * roll.w);
    flat_ = mix(0.24, 0.55, crest);
    vShow = smoothstep(0.0, 0.05, vAge) * pow(1.0 - vAge, 1.8) * gust * uAmount * mix(0.3, 0.42, crest);
  }
  vRay = place - cameraPosition;
  vec4 middle = viewMatrix * vec4(place, 1.0);
  // A cloud the camera stands in would only be a grey sheet.
  vShow *= smoothstep(0.6, 2.4, -middle.z);
  vec2 lie = (mat3(viewMatrix) * along).xy;
  float across = length(lie);
  lie = across > 0.05 ? lie / across : vec2(1.0, 0.0);
  vCorner = position.xy * 2.0;
  vRoll = roll.w * 37.0 + roll.x * 11.0;
  float longer = born > ${NEVER.toFixed(1)} ? 1.0 : 1.0 + 2.4 * across;
  vec2 corner = lie * position.x * size * longer + vec2(-lie.y, lie.x) * position.y * size * mix(1.0, flat_, across);
  middle.xy += corner * 2.0;
  gl_Position = projectionMatrix * middle;
}
`;

const FRAGMENT = `
uniform vec3 uShade;
uniform vec3 uLight;
/** Share of light sent on towards a viewer who looks into the sun. */
uniform float uGlow;
/** Brightness of powder from feet beside that in the wind. */
uniform float uKickBright;
varying vec2 vCorner;
varying vec3 vRay;
varying float vShow;
varying float vRoll;
varying float vAge;
varying float vFresh;
${AIR_COMMON}

float powderHash(vec2 p) {
  vec3 q = fract(p.xyx * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float powderNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(powderHash(i), powderHash(i + vec2(1.0, 0.0)), f.x),
    mix(powderHash(i + vec2(0.0, 1.0)), powderHash(i + vec2(1.0)), f.x), f.y);
}

void main() {
  float body = 1.0 - dot(vCorner, vCorner);
  if (body <= 0.0 || vShow <= 0.002) {
    discard;
  }
  vec2 spot = vCorner * vec2(2.2, 1.1) + vRoll - vec2(vAge * 1.1, 0.0);
  float wisps = powderNoise(spot * 1.3) * 0.5 + powderNoise(spot * 3.1 + 5.0) * 0.3 + powderNoise(spot * 7.3 + 9.0) * 0.2;
  // Clouds thin out from the edge inwards as they spread.
  float thick = smoothstep(0.12 + 0.2 * vAge, 0.95, wisps * (0.45 + 0.9 * body)) * smoothstep(0.0, 0.8, body);
  float span = length(vRay);
  float facing = max(dot(vRay / span, labAir[2].xyz), 0.0);
  float through = pow(facing, 5.0) * uGlow;
  vec3 color = mix(uShade, uLight, clamp(0.5 + 0.25 * wisps + through + uKickBright * vFresh, 0.0, 1.0)) * (1.0 + 0.25 * through);
  color = mix(color, airColor(vRay / span), airShare(vRay, span) * 0.8);
  gl_FragColor = vec4(min(color, 1.0), min(thick * vShow * (1.0 + 0.9 * through), 0.9));
}
`;

export interface PowderLook {
  /** Loose snow in the air, 0 to 1. */
  readonly amount: number;
  /** Metres per second. */
  readonly wind: THREE.Vector3;
  /** Sunlight on powder, and its colour in the shade, as shown on screen. */
  readonly light: THREE.Color;
  readonly shade: THREE.Color;
  readonly full: boolean;
  /** Dust from feet, where it differs from that of snow: seconds it hangs, its size and brightness. */
  readonly kick?: { readonly life: number; readonly size: number; readonly bright: number };
}

/** Snow dust: plumes off the crests, sheets over the ground, and puffs from feet. */
export class Powder {
  public readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private stage: PowderStage | null = null;
  private stageKey = '';
  private plumes = 0;
  private next = 0;
  private kickedAt = NEVER;

  public constructor() {
    const { most, kicks } = SNOW_CONFIG.powder;
    const count = most.high + kicks;
    const random = StoneRandom.fromSeed(SEED);
    const plane = new THREE.PlaneGeometry(1, 1);
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.index = plane.index;
    geometry.setAttribute('position', plane.getAttribute('position'));
    geometry.setAttribute('source', new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4));
    geometry.setAttribute('roll', new THREE.InstancedBufferAttribute(Float32Array.from({ length: count * 4 }, () => random.next()), 4));
    // Puffs come first, so that fewer plumes can be drawn without losing them.
    geometry.setAttribute('born', new THREE.InstancedBufferAttribute(Float32Array.from({ length: count }, (_, index) => (index < kicks ? NEVER / 2 : 2 * NEVER)), 1));
    this.mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      name: POWDER_NAME,
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      uniforms: {
        ...AIR_UNIFORMS,
        uTime: { value: 0 },
        uAmount: { value: 0 },
        uWind: { value: new THREE.Vector3() },
        uPlume: { value: new THREE.Vector2(...SNOW_CONFIG.powder.size) },
        uKickSize: { value: 1 },
        uKickBright: { value: SNOW_CONFIG.powder.kickBright },
        uKickLife: { value: SNOW_CONFIG.powder.kickLife },
        uShade: { value: new THREE.Color() },
        uLight: { value: new THREE.Color() },
        uGlow: { value: SNOW_CONFIG.powder.glow }
      }
    }));
    this.mesh.name = POWDER_NAME;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    this.mesh.visible = false;
    this.mesh.raycast = () => undefined;
  }

  /** Whether any powder is in the air. */
  public get moving(): boolean {
    return this.mesh.visible;
  }

  /** Tell the powder what it blows over; `key` names the scene, so that it is searched only once. */
  public settle(key: string, stage: PowderStage): void {
    if (key !== this.stageKey) {
      this.stageKey = key;
      this.stage = stage;
      this.plumes = 0;
    }
  }

  public set({ amount, wind, light, shade, full, kick }: PowderLook): void {
    const { most, kicks, kickLife, kickBright } = SNOW_CONFIG.powder;
    const { uniforms } = this.mesh.material;
    uniforms.uKickLife.value = kick?.life ?? kickLife;
    uniforms.uKickSize.value = kick?.size ?? 1;
    uniforms.uKickBright.value = kick?.bright ?? kickBright;
    uniforms.uAmount.value = amount;
    uniforms.uWind.value.copy(wind);
    uniforms.uLight.value.copy(light);
    uniforms.uShade.value.copy(shade);
    const wanted = amount > 0 && this.stage !== null ? (full ? most.high : most.low) : 0;
    if (wanted > 0 && this.plumes !== wanted && this.stage !== null) {
      const source = this.mesh.geometry.getAttribute('source') as THREE.InstancedBufferAttribute;
      source.set(powderSources(this.stage, wanted), kicks * 4);
      source.needsUpdate = true;
    }
    this.plumes = wanted;
    this.mesh.geometry.instanceCount = kicks + wanted;
    this.refresh();
  }

  /** A puff of snow from a foot. */
  public kick(x: number, y: number, z: number, strength: number): void {
    const { kicks, puffs } = SNOW_CONFIG.powder;
    const source = this.mesh.geometry.getAttribute('source') as THREE.InstancedBufferAttribute;
    const born = this.mesh.geometry.getAttribute('born') as THREE.InstancedBufferAttribute;
    const now = this.mesh.material.uniforms.uTime.value as number;
    for (let puff = 0; puff < Math.ceil(puffs * strength); puff += 1) {
      source.setXYZW(this.next, x, y, z, 0);
      born.setX(this.next, now);
      this.next = (this.next + 1) % kicks;
    }
    source.needsUpdate = true;
    born.needsUpdate = true;
    this.kickedAt = now;
    this.refresh();
  }

  public advance(seconds: number): void {
    if (!this.mesh.visible) {
      return;
    }
    const { uTime } = this.mesh.material.uniforms;
    uTime.value = (uTime.value + seconds) % WRAP;
    this.refresh();
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }

  private refresh(): void {
    const age = (this.mesh.material.uniforms.uTime.value as number) - this.kickedAt;
    this.mesh.visible = this.plumes > 0 || (age >= 0 && age < (this.mesh.material.uniforms.uKickLife.value as number));
  }
}
