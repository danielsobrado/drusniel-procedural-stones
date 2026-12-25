import * as THREE from 'three';
import { SNOW_CONFIG } from '../config/snowConfig';
import { StoneRandom } from '../world/stones/StoneRandom';

const SEED = 2741;
const GRAVITY = 9.81;
const NEVER = -1e6;
const WRAP = 3600;

const VERTEX = `
attribute vec3 thrown;
attribute float born;
uniform float uTime;
/** Pixels that a metre at one metre covers. */
uniform float uScale;
uniform vec3 uWind;
varying float vShow;
void main() {
  float life = (thrown.y + sqrt(max(thrown.y * thrown.y, 0.0) + 0.6)) / ${GRAVITY.toFixed(2)};
  float age = uTime - born;
  vShow = step(0.0, age) * step(age, life);
  vec3 place = position + thrown * age + uWind * age * age * 0.5;
  place.y -= ${(GRAVITY / 2).toFixed(3)} * age * age;
  vec4 seen = viewMatrix * vec4(place, 1.0);
  gl_Position = projectionMatrix * seen;
  float size = 0.008 + 0.01 * fract(born * 7.13 + thrown.x * 31.7);
  gl_PointSize = clamp(size * uScale / max(-seen.z, 0.2), 1.0, 6.0) * vShow;
}
`;

const FRAGMENT = `
uniform vec3 uLight;
varying float vShow;
void main() {
  if (vShow < 0.5 || length(gl_PointCoord - 0.5) > 0.5) discard;
  gl_FragColor = vec4(uLight * (0.7 + 0.3 * step(gl_PointCoord.y, 0.5)), 1.0);
}
`;

/** Single grains that feet throw up; they fly in arcs and drop back. */
export class Grains {
  public readonly mesh: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly random = StoneRandom.fromSeed(SEED);
  private next = 0;
  private until = NEVER;

  public constructor() {
    const { most } = SNOW_CONFIG.grains;
    const geometry = new THREE.BufferGeometry()
      .setAttribute('position', new THREE.BufferAttribute(new Float32Array(most * 3), 3))
      .setAttribute('thrown', new THREE.BufferAttribute(new Float32Array(most * 3), 3))
      .setAttribute('born', new THREE.BufferAttribute(new Float32Array(most).fill(NEVER), 1));
    this.mesh = new THREE.Points(geometry, new THREE.ShaderMaterial({
      name: 'lab-grains', vertexShader: VERTEX, fragmentShader: FRAGMENT, toneMapped: false,
      uniforms: { uTime: { value: 0 }, uScale: { value: 1 }, uWind: { value: new THREE.Vector3() }, uLight: { value: new THREE.Color() } }
    }));
    this.mesh.name = 'lab-grains';
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.raycast = () => undefined;
    this.mesh.onBeforeRender = (renderer, _, camera) => {
      this.mesh.material.uniforms.uScale.value = (renderer.getDrawingBufferSize(new THREE.Vector2()).y / 2) * camera.projectionMatrix.elements[5];
    };
  }

  public get moving(): boolean {
    return this.mesh.visible;
  }

  public set(light: THREE.Color, wind: THREE.Vector3): void {
    this.mesh.material.uniforms.uLight.value.copy(light);
    this.mesh.material.uniforms.uWind.value.copy(wind);
  }

  /** Throw up grains where a foot comes down; most fly on the way it goes. */
  public kick(x: number, y: number, z: number, heading: number, strength: number): void {
    const { most, step, speed } = SNOW_CONFIG.grains;
    const { position, thrown, born } = this.mesh.geometry.attributes as Record<string, THREE.BufferAttribute>;
    const now = this.mesh.material.uniforms.uTime.value as number;
    const { random } = this;
    for (let grain = 0; grain < Math.round(step * strength); grain += 1) {
      const turn = heading + random.signed(1.5);
      const fast = speed * (0.25 + 0.75 * random.next()) * (0.45 + 0.55 * strength);
      position.setXYZ(this.next, x + random.signed(0.07), y + 0.01, z + random.signed(0.07));
      thrown.setXYZ(this.next, Math.sin(turn) * fast * 0.6, fast * (0.4 + 0.6 * random.next()), Math.cos(turn) * fast * 0.6);
      born.setX(this.next, now + random.next() * 0.05);
      this.next = (this.next + 1) % most;
    }
    [position, thrown, born].forEach((attribute) => { attribute.needsUpdate = true; });
    this.until = now + (2 * speed) / GRAVITY + 0.4;
    this.mesh.visible = true;
  }

  public advance(seconds: number): void {
    if (!this.mesh.visible) {
      return;
    }
    const { uTime } = this.mesh.material.uniforms;
    uTime.value += seconds;
    if (uTime.value > this.until) {
      this.mesh.visible = false;
      if (uTime.value > WRAP) {
        // Nothing is in the air, so the clock may start over.
        uTime.value = 0;
        ((this.mesh.geometry.getAttribute('born') as THREE.BufferAttribute).array as Float32Array).fill(NEVER);
      }
    }
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
