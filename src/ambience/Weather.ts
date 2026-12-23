import * as THREE from 'three';
import type { WeatherSettings } from '../app/ProjectState';
import { AMBIENCE_CONFIG, type WeatherKind } from '../config/ambienceConfig';
import { AIR_COMMON, AIR_UNIFORMS } from '../engine/Air';
import { StoneRandom } from '../world/stones/StoneRandom';

export const WEATHER_NAME = 'lab-weather';

const SEED = 4177;
const DEGREE = Math.PI / 180;
/** Boxes travelled before the count starts over, which keeps the shader's numbers precise. */
const WRAP = 4096;

const VERTEX = `
attribute vec4 seed;
uniform float uBox;
/** Boxes travelled so far. */
uniform vec3 uTravel;
uniform vec3 uWind;
uniform vec2 uSize;
/** Largest and smallest, as shares of the picture's height. */
uniform vec2 uLimits;
uniform float uStretch;
uniform float uSpin;
uniform float uSway;
uniform float uTime;
varying vec2 vCorner;
varying vec3 vRay;
varying float vShow;
varying float vTone;

void main() {
  float pace = 0.65 + 0.7 * seed.w;
  // The same air goes round and round, so moving the camera never runs out of it.
  vec3 cell = fract(seed.xyz + uTravel * pace - cameraPosition / uBox) - 0.5;
  vec3 ray = cell * uBox;
  float phase = seed.w * 40.0 + uTime * (0.6 + seed.x);
  ray += vec3(sin(phase), 0.35 * sin(phase * 1.7), cos(phase * 0.8)) * uSway * 0.02 * uBox;
  vec4 middle = vec4(mat3(viewMatrix) * ray, 1.0);
  float away = max(-middle.z, 0.01);

  float screen = projectionMatrix[1][1] * 0.5 / away;
  float share = mix(uSize.x, uSize.y, seed.w * seed.w) * screen;
  // Small ones keep their size and lose strength instead of flickering.
  float drawn = clamp(share, uLimits.y, uLimits.x);
  vShow = min(share / uLimits.y, 1.0);
  vShow *= smoothstep(0.012, 0.04, away / uBox) * (1.0 - smoothstep(0.36, 0.5, length(cell)));

  vCorner = position.xy * 2.0;
  vTone = mix(0.72, 1.4, seed.x);
  vec2 corner = position.xy;
  if (uStretch > 1.0) {
    vec2 along = (mat3(viewMatrix) * uWind).xy;
    along = length(along) > 0.05 ? normalize(along) : vec2(1.0, 0.0);
    corner = along * corner.x * uStretch + vec2(-along.y, along.x) * corner.y;
  } else {
    float angle = 6.2831853 * (seed.w * 9.0 + uTime * uSpin * (seed.x - 0.5) * 2.0);
    corner.y *= uSpin > 0.0 ? 0.6 + 0.4 * abs(cos(phase)) : 1.0;
    corner = mat2(cos(angle), sin(angle), -sin(angle), cos(angle)) * corner;
  }
  middle.xy += corner * drawn / screen;
  vRay = ray;
  gl_Position = projectionMatrix * middle;
}
`;

const FRAGMENT = `
uniform vec4 uColor;
uniform float uOpacity;
uniform float uSoft;
varying vec2 vCorner;
varying vec3 vRay;
varying float vShow;
/** Some dust is brighter than the haze and some darker, or none would show. */
varying float vTone;
${AIR_COMMON}

void main() {
  float span = length(vRay);
  vec3 air = airColor(vRay / span);
  vec3 color = mix(air * vTone, mix(uColor.rgb, air, 0.16), uColor.a);
  float haze = airShare(vRay, span);
  float shape = mix(1.0, exp(-2.6 * dot(vCorner, vCorner)) - 0.005, uSoft);
  shape *= mix(1.0, 1.0 - smoothstep(0.75, 1.0, max(abs(vCorner.x), abs(vCorner.y))), uSoft);
  gl_FragColor = vec4(min(mix(color, air, haze), 1.0), shape * vShow * uOpacity);
}
`;

export interface WeatherView {
  /** Radius of the scene in metres. */
  readonly reach: number;
  /** Bearing the wind comes from, in degrees. */
  readonly windBearing: number;
  /** Whether the device can afford every particle. */
  readonly full: boolean;
}

/** Side of the box of air that moves with the camera, in metres. */
export function weatherBox(reach: number): number {
  const { box } = AMBIENCE_CONFIG.weather;
  return THREE.MathUtils.clamp(reach * box.reach, ...box.limits);
}

/** Metres per second. */
export function weatherVelocity(
  kind: WeatherKind,
  { speed, wind }: Pick<WeatherSettings, 'speed' | 'wind'>,
  windBearing: number
): THREE.Vector3 {
  const from = windBearing * DEGREE;
  const drift = kind.drift * wind;
  return new THREE.Vector3(-Math.sin(from) * drift, -kind.fall * speed, -Math.cos(from) * drift);
}

export function weatherCount(kind: WeatherKind, amount: number, full: boolean): number {
  return Math.round(kind.count * amount * (full ? 1 : AMBIENCE_CONFIG.weather.lowShare));
}

/** Snow or dust in a box of air round the camera, drawn as one mesh and moved by its shader. */
export class Weather {
  public readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly velocity = new THREE.Vector3();
  private box = 1;

  public constructor() {
    const { kinds, largest, smallest } = AMBIENCE_CONFIG.weather;
    const most = Math.max(...Object.values(kinds).map(({ count }) => count));
    const random = StoneRandom.fromSeed(SEED);
    const plane = new THREE.PlaneGeometry(1, 1);
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.index = plane.index;
    geometry.setAttribute('position', plane.getAttribute('position'));
    geometry.setAttribute(
      'seed',
      new THREE.InstancedBufferAttribute(Float32Array.from({ length: most * 4 }, () => random.next()), 4)
    );
    const material = new THREE.ShaderMaterial({
      name: WEATHER_NAME,
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      side: THREE.DoubleSide,
      uniforms: {
        ...AIR_UNIFORMS,
        uBox: { value: 1 },
        uTravel: { value: new THREE.Vector3() },
        uWind: { value: new THREE.Vector3() },
        uSize: { value: new THREE.Vector2() },
        uLimits: { value: new THREE.Vector2(largest, smallest) },
        uStretch: { value: 1 },
        uSpin: { value: 0 },
        uSway: { value: 0 },
        uTime: { value: 0 },
        uColor: { value: new THREE.Vector4() },
        uOpacity: { value: 1 },
        uSoft: { value: 0 }
      }
    });
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.name = WEATHER_NAME;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.visible = false;
    this.mesh.raycast = () => undefined;
  }

  /** Whether something is in the air, which has to be drawn afresh every frame. */
  public get moving(): boolean {
    return this.mesh.visible;
  }

  public set(settings: WeatherSettings, { reach, windBearing, full }: WeatherView): void {
    const kind = AMBIENCE_CONFIG.weather.kinds[settings.kind];
    const count = weatherCount(kind, settings.amount, full);
    this.mesh.visible = count > 0;
    this.mesh.geometry.instanceCount = count;
    this.box = weatherBox(reach);
    this.velocity.copy(weatherVelocity(kind, settings, windBearing));
    const { uniforms } = this.mesh.material;
    uniforms.uBox.value = this.box;
    uniforms.uWind.value.copy(this.velocity).normalize();
    uniforms.uSize.value.set(...kind.size).multiplyScalar(settings.size);
    uniforms.uStretch.value = kind.stretch;
    uniforms.uSpin.value = kind.spin;
    uniforms.uSway.value = settings.sway;
    uniforms.uOpacity.value = kind.opacity;
    uniforms.uSoft.value = settings.kind === 'square' ? 0 : 1;
    const { r, g, b } = new THREE.Color(kind.color).getRGB(new THREE.Color(), THREE.SRGBColorSpace);
    uniforms.uColor.value.set(r, g, b, kind.color === undefined ? 0 : 1);
  }

  public advance(seconds: number): void {
    const { uTravel, uTime } = this.mesh.material.uniforms;
    const travel = uTravel.value as THREE.Vector3;
    travel.addScaledVector(this.velocity, seconds / this.box);
    travel.set(travel.x % WRAP, travel.y % WRAP, travel.z % WRAP);
    uTime.value = (uTime.value + seconds) % WRAP;
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
