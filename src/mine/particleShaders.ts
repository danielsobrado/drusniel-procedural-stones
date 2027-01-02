import * as THREE from 'three';
import type { ParticleLooks } from './MineParticles';

const PUFF_VERTEX = `
attribute vec4 puffPlace;
attribute vec4 puffLook;
attribute vec3 puffColor;
varying vec2 vUv;
varying vec4 vLook;
varying vec3 vColor;
varying vec3 vSide;
void main() {
  vUv = position.xy;
  vLook = puffLook;
  vColor = puffColor;
  float c = cos(puffLook.y);
  float s = sin(puffLook.y);
  vec2 turned = vec2(c * position.x - s * position.y, s * position.x + c * position.y);
  vSide = vec3(turned, 0.0);
  vec4 eye = modelViewMatrix * vec4(puffPlace.xyz, 1.0);
  eye.xy += turned * puffPlace.w;
  gl_Position = projectionMatrix * eye;
}`;

const PUFF_FRAGMENT = `
uniform vec3 uSunView;
uniform vec3 uSunLight;
uniform vec3 uSkyLight;
varying vec2 vUv;
varying vec4 vLook;
varying vec3 vColor;
varying vec3 vSide;
float hash(vec2 p) { vec3 q = fract(p.xyx * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
void main() {
  float away = length(vUv);
  vec2 p = vUv * 1.7 + vLook.z * 40.0;
  float cloud = noise(p + vLook.w * 0.4) * 0.5 + noise(p * 2.3 - vLook.w * 0.3) * 0.3 + noise(p * 5.1) * 0.2;
  // The rim frays as the puff thins out.
  float body = smoothstep(1.0, 0.15, away + (cloud - 0.5) * 0.9);
  float alpha = body * smoothstep(0.12, 0.62, cloud + body * 0.35) * vLook.x;
  if (alpha < 0.004) discard;
  vec3 facing = normalize(vec3(vSide.xy + (cloud - 0.5) * 0.7, sqrt(max(0.0, 1.0 - away * away)) + 0.25));
  float lit = clamp(dot(facing, uSunView) * 0.5 + 0.5, 0.0, 1.0);
  gl_FragColor = vec4(vColor * (uSkyLight * (0.65 + 0.35 * cloud) + uSunLight * lit * lit), alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const SPARK_VERTEX = `
attribute vec4 sparkHead;
attribute vec3 sparkTail;
varying vec2 vUv;
varying float vHeat;
void main() {
  vUv = position.xy;
  vHeat = sparkHead.w;
  vec4 head = modelViewMatrix * vec4(sparkHead.xyz, 1.0);
  vec4 tail = modelViewMatrix * vec4(sparkTail, 1.0);
  vec2 along = head.xy - tail.xy;
  float reach = length(along);
  vec2 way = reach > 0.0001 ? along / reach : vec2(1.0, 0.0);
  float wide = 0.0011 * max(1.0, -head.z * 0.55);
  vec4 eye = mix(tail, head, position.x * 0.5 + 0.5);
  eye.xy += vec2(-way.y, way.x) * position.y * wide + way * position.x * wide;
  gl_Position = projectionMatrix * eye;
}`;

const SPARK_FRAGMENT = `
varying vec2 vUv;
varying float vHeat;
void main() {
  float glow = (1.0 - vUv.y * vUv.y) * (0.25 + 0.75 * (vUv.x * 0.5 + 0.5));
  gl_FragColor = vec4(mix(vec3(1.0, 0.25, 0.03), vec3(1.0, 0.85, 0.55), vHeat) * glow * min(1.0, vHeat * 2.5) * 2.2, 1.0);
}`;

/** Dust and sparks for the WebGL renderer. */
export function createParticleLooks(): ParticleLooks {
  const light = { sunView: new THREE.Vector3(), sun: new THREE.Color(), sky: new THREE.Color() };
  return {
    light,
    puff: new THREE.ShaderMaterial({
      vertexShader: PUFF_VERTEX,
      fragmentShader: PUFF_FRAGMENT,
      transparent: true,
      depthWrite: false,
      uniforms: { uSunView: { value: light.sunView }, uSunLight: { value: light.sun }, uSkyLight: { value: light.sky } }
    }),
    spark: new THREE.ShaderMaterial({ vertexShader: SPARK_VERTEX, fragmentShader: SPARK_FRAGMENT, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })
  };
}
