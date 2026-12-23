import * as THREE from 'three';

export interface WaterSettings {
  /** Height of the surface in metres. */
  readonly level: number;
  /** 0 is open water, 1 a frozen sheet. */
  readonly ice: number;
  /** Colour of the depths: hue in degrees and lightness. */
  readonly hue: number;
  readonly tone: number;
}

const SPAN = 1400;
const SATURATION = { water: 0.62, ice: 0.42 } as const;
/** Ice scatters light, so it is paler than the water below it. */
const ICE_LIFT = 0.3;
/** Water throws back little of the light that enters it. */
const DEPTH_SHADE = 0.3;

const COMMON = `
uniform sampler2D uFloorField;
uniform float uFloorExtent;
uniform vec3 uWaterDeep;
uniform vec3 uWaterIce;
/** Level and share of ice. */
uniform vec2 uWaterState;
varying vec3 vWaterPosition;

float waterHash(vec2 p) {
  vec3 q = fract(p.xyx * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float waterNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(waterHash(i), waterHash(i + vec2(1.0, 0.0)), f.x),
    mix(waterHash(i + vec2(0.0, 1.0)), waterHash(i + vec2(1.0)), f.x),
    f.y
  );
}

/** Distance to the nearest joint between plates of ice, and a number for the plate. */
vec2 waterPlates(vec2 p) {
  vec2 cell = floor(p);
  float nearest = 9.0;
  float second = 9.0;
  float plate = 0.0;
  for (int index = 0; index < 9; index += 1) {
    vec2 at = cell + vec2(float(index % 3) - 1.0, float(index / 3) - 1.0);
    vec2 centre = at + 0.5 + 0.8 * (vec2(waterHash(at), waterHash(at + 57.0)) - 0.5);
    float away = distance(p, centre);
    if (away < nearest) {
      second = nearest;
      nearest = away;
      plate = waterHash(at + 11.0);
    } else {
      second = min(second, away);
    }
  }
  return vec2(second - nearest, plate);
}

float waterSwell(vec2 p) {
  return waterNoise(p * vec2(0.7, 1.9)) * 0.6 + waterNoise(p * vec2(1.9, 4.6) + 9.0) * 0.4;
}
`;

const COLOR = `
vec2 waterPoint = vWaterPosition.xz;
vec2 waterUv = waterPoint / (2.0 * uFloorExtent) + 0.5;
float waterInside = step(max(abs(waterUv.x - 0.5), abs(waterUv.y - 0.5)), 0.49);
float waterDepth = mix(1.0, uWaterState.x - texture2D(uFloorField, waterUv).r, waterInside);
float waterPixel = length(fwidth(waterPoint));

vec2 plateBend = vec2(waterNoise(waterPoint * 1.3), waterNoise(waterPoint * 1.3 + 23.0)) * 0.5;
vec2 plates = waterPlates(waterPoint * 0.36 + plateBend * 0.5);
float joint = 1.0 - smoothstep(0.012, 0.035 + waterPixel * 0.4, plates.x);
float drifted = waterNoise(waterPoint * 0.45 + 3.0) * 0.6 + waterNoise(waterPoint * vec2(1.1, 2.3)) * 0.4;
// Ice grows out from the shore; open leads stay where the water is deepest.
float iceReach = uWaterState.y * 1.6 - waterDepth * 0.5 * (1.0 - uWaterState.y) - (drifted - 0.3) * 0.55 * (1.0 - uWaterState.y);
float ice = smoothstep(0.42, 0.5, iceReach) * step(0.001, uWaterState.y);
float shallow = 1.0 - smoothstep(0.0, 0.55, waterDepth);

vec3 waterColor = uWaterDeep * mix(1.0, 1.7, shallow);
vec3 iceColor = uWaterIce * mix(0.55, 1.2, plates.y * 0.45 + drifted * 0.55);
iceColor = mix(iceColor, vec3(0.78, 0.86, 0.93), joint * 0.45);
float dusting = smoothstep(0.5, 0.72, drifted + shallow * 0.35);
iceColor = mix(iceColor, vec3(0.8, 0.86, 0.92), dusting * 0.85);
waterColor = mix(waterColor, iceColor, ice);
// Slush and frost where the surface meets the bank.
float rime = (1.0 - smoothstep(0.02, 0.1 + 0.1 * drifted, waterDepth)) * (0.35 + 0.65 * uWaterState.y);
waterColor = mix(waterColor, vec3(0.72, 0.8, 0.88), rime * 0.6);
diffuseColor.rgb = waterColor;
float waterMatte = max(ice * max(dusting, 0.25), rime);
`;

const NORMAL = `
{
  float reach = max(waterPixel, 0.04);
  float here = waterSwell(waterPoint);
  vec2 slope = vec2(waterSwell(waterPoint + vec2(reach, 0.0)), waterSwell(waterPoint + vec2(0.0, reach))) - here;
  slope *= (1.0 - ice) * 0.13 / (reach * (1.0 + waterPixel * 5.0));
  normal = normalize((viewMatrix * vec4(-slope.x, 1.0, -slope.y, 0.0)).xyz);
}
`;

/** The mirror below stands in for the broad highlights of a rough surface. */
const MATTE = `
material.specularColor *= 0.08;
material.specularColorBlended *= 0.08;
material.specularF90 *= 0.08;
`;

/** The air's own colours stand in for the sky in the mirror, so every backdrop suits it. */
const MIRROR = `
#ifdef USE_FOG
{
  vec3 waterNormal = inverseTransformDirection(normal, viewMatrix);
  vec3 waterView = normalize(vAirRay);
  float grazing = pow(1.0 - max(dot(-waterView, waterNormal), 0.0), 5.0);
  float mirror = (0.06 + 0.8 * grazing) * (1.0 - waterMatte * 0.9);
  vec3 waterBounce = reflect(waterView, waterNormal);
  // The sky darkens upwards, and so does its mirror image.
  vec3 waterSky = airColor(waterBounce) * mix(vec3(0.95), vec3(0.42, 0.55, 0.72), smoothstep(0.02, 0.4, waterBounce.y));
  gl_FragColor.rgb = mix(gl_FragColor.rgb, waterSky, mirror);
}
#endif
`;

/** A level sheet of water or ice that the ground rises through. */
export class WaterSurface {
  public readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>;
  private readonly uniforms = {
    uWaterDeep: { value: new THREE.Color() },
    uWaterIce: { value: new THREE.Color() },
    uWaterState: { value: new THREE.Vector2() }
  };

  public constructor(ground: Readonly<Record<'uFloorField' | 'uFloorExtent', THREE.IUniform>>) {
    const geometry = new THREE.PlaneGeometry(SPAN, SPAN);
    geometry.rotateX(-Math.PI / 2);
    const material = new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0 });
    material.name = 'lab-water-material';
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, ground, this.uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWaterPosition;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWaterPosition = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>${COMMON}`)
        .replace('#include <color_fragment>', `#include <color_fragment>${COLOR}`)
        .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>${NORMAL}`)
        .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>${MATTE}`)
        .replace('#include <fog_fragment>', `${MIRROR}#include <fog_fragment>`);
    };
    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.name = 'lab-water';
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.raycast = () => undefined;
  }

  public show(visible: boolean, { level, ice, hue, tone }: WaterSettings): void {
    this.mesh.visible = visible;
    this.mesh.position.y = level;
    this.uniforms.uWaterState.value.set(level, ice);
    this.uniforms.uWaterDeep.value.setHSL(hue / 360, SATURATION.water, tone).multiplyScalar(DEPTH_SHADE);
    this.uniforms.uWaterIce.value.setHSL(hue / 360, SATURATION.ice, Math.min(0.8, tone + ICE_LIFT));
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
