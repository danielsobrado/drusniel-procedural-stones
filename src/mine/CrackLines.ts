import * as THREE from 'three';
import { CRACK_STRIDE } from '../mining/cliffs/surfaceCracks';

const VERTEX = `
attribute float arrival;
attribute float side;
varying float vArrival;
varying float vSide;
varying vec3 vPlace;
void main() {
  vArrival = arrival;
  vSide = side;
  vPlace = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const FRAGMENT = `
uniform float uReach;
varying float vArrival;
varying float vSide;
varying vec3 vPlace;
float hash(vec3 p) { return fract(sin(dot(floor(p), vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
void main() {
  float open = clamp((uReach - vArrival) * 5.0, 0.0, 1.0);
  float ragged = 0.35 + 0.65 * hash(vPlace * 34.0);
  float line = 1.0 - smoothstep(0.45 * open * ragged, 0.95 * open * ragged + 0.05, abs(vSide));
  if (line * open < 0.02) discard;
  gl_FragColor = vec4(vec3(0.045, 0.032, 0.025), line * open * 0.92);
}`;
const WIDTH = 0.017;
/** Height above the rock, so that the two never lie in one plane. */
const LIFT = 0.007;

/** Cracks drawn over a cliff round the chunk that is about to come out. */
export class CrackLines {
  public readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private goal = 0;

  public constructor() {
    const material = new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { uReach: { value: 0 } }, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
    this.mesh.visible = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.raycast = () => undefined;
  }

  /** Show stretches of cracks that start at a point; they run on from as far as they were. */
  public show(lines: Float32Array, from: readonly number[], reach: number): void {
    const count = lines.length / CRACK_STRIDE;
    const [position, arrival, side, index] = [new Float32Array(count * 12), new Float32Array(count * 4), new Float32Array(count * 4), new Uint32Array(count * 6)];
    const [a, b, normal, across] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    const start = new THREE.Vector3().fromArray(from as number[]);
    let longest = 1e-3;
    for (let line = 0; line < count; line += 1) {
      const at = line * CRACK_STRIDE;
      a.fromArray(lines, at);
      b.fromArray(lines, at + 3);
      normal.fromArray(lines, at + 6);
      across.copy(b).sub(a).cross(normal).normalize().multiplyScalar(WIDTH);
      const ends = [a.distanceTo(start), b.distanceTo(start)];
      longest = Math.max(longest, ...ends);
      [a, b].forEach((end, which) => {
        for (const way of [-1, 1]) {
          const vertex = line * 4 + which * 2 + (way > 0 ? 1 : 0);
          end.clone().addScaledVector(across, way).addScaledVector(normal, LIFT).toArray(position, vertex * 3);
          arrival[vertex] = ends[which];
          side[vertex] = way;
        }
      });
      index.set([0, 1, 2, 2, 1, 3].map((corner) => line * 4 + corner), line * 6);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geometry.setAttribute('arrival', new THREE.BufferAttribute(arrival.map((value) => value / longest), 1));
    geometry.setAttribute('side', new THREE.BufferAttribute(side, 1));
    geometry.setIndex(new THREE.BufferAttribute(index, 1));
    this.mesh.geometry.dispose();
    this.mesh.geometry = geometry;
    this.mesh.visible = count > 0;
    this.goal = reach;
  }

  /** Let the cracks run; `rate` is how much of their way they take in a second. */
  public advance(time: number, rate: number): void {
    const { uReach } = this.mesh.material.uniforms;
    uReach.value = Math.min(this.goal, uReach.value + time * rate);
  }

  public get running(): boolean {
    return this.mesh.visible && this.mesh.material.uniforms.uReach.value < this.goal;
  }

  public clear(): void {
    this.mesh.visible = false;
    this.mesh.material.uniforms.uReach.value = 0;
    this.goal = 0;
  }

  public dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.removeFromParent();
  }
}
