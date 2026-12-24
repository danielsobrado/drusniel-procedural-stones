import * as THREE from 'three';
import { ConvexGeometry } from 'three/examples/jsm/geometries/ConvexGeometry.js';
import type { MiningBudget } from '../config/miningConfig';

type Rgb = readonly [number, number, number];

const QUAD = [-1, -1, 1, -1, 1, 1, -1, 1];
const CORNERS = [0, 1, 2, 0, 2, 3];
const UPRIGHT = new THREE.Vector3(0, 1, 0);
const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);
const GRAVITY = 9.81;
/** Air slows dust to this share of its speed each second. */
const DUST_DRAG = 0.12;
/** Dust lifts at first and sinks once it is spread, in metres per second. */
const DUST_RISE = 0.14;
const DUST_SINK = 0.24;
/** Shapes of small stones, and how much of their speed they keep when they land. */
const STONE_SHAPES = 3;
const STONE_BOUNCE = 0.22;
const STONE_SLIDE = 0.35;
const CHIP_BOUNCE = 0.28;
const CHIP_REST = 0.35;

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
  vec4 eye = viewMatrix * vec4(puffPlace.xyz, 1.0);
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
  vec4 head = viewMatrix * vec4(sparkHead.xyz, 1.0);
  vec4 tail = viewMatrix * vec4(sparkTail, 1.0);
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

interface Flying {
  life: number;
  span: number;
  readonly at: THREE.Vector3;
  readonly speed: THREE.Vector3;
}

interface Puff extends Flying {
  size: number;
  grow: number;
  alpha: number;
  turn: number;
  whirl: number;
  look: number;
  color: Rgb;
}

interface Chip extends Flying {
  size: number;
  rest: boolean;
  readonly turn: THREE.Quaternion;
  readonly axis: THREE.Vector3;
  whirl: number;
  color: Rgb;
}

/** A fixed number of slots used round and round, so that nothing is made while mining. */
class Pool<Item extends Flying> {
  private next = 0;
  public readonly items: Item[];

  public constructor(count: number, make: () => Item) {
    this.items = Array.from({ length: count }, make);
  }

  public take(): Item {
    const item = this.items[this.next];
    this.next = (this.next + 1) % this.items.length;
    return item;
  }

  public get busy(): boolean {
    return this.items.some(({ life }) => life > 0);
  }
}

function quads(count: number, attributes: Readonly<Record<string, number>>): THREE.InstancedBufferGeometry {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(QUAD.flatMap((value, at) => (at % 2 === 0 ? [value] : [value, 0])), 3));
  geometry.setIndex(CORNERS);
  for (const [name, size] of Object.entries(attributes)) {
    geometry.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(count * size), size).setUsage(THREE.DynamicDrawUsage));
  }
  geometry.instanceCount = 0;
  return geometry;
}

/** A splinter of rock: a squashed solid with uneven corners. */
function chipGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.IcosahedronGeometry(1, 0);
  const position = geometry.getAttribute('position');
  for (let vertex = 0; vertex < position.count; vertex += 1) {
    const [x, y, z] = [position.getX(vertex), position.getY(vertex), position.getZ(vertex)];
    // The same corner has several vertices, so the dent hangs on its place alone.
    const dent = 0.7 + 0.5 * Math.abs(Math.sin(x * 12.9 + y * 78.2 + z * 37.7));
    position.setXYZ(vertex, x * dent, y * dent * 0.55, z * dent * 0.8);
  }
  geometry.computeVertexNormals();
  return geometry;
}

/** A small stone with flat sides and sharp corners that fits into a ball of one. */
function stoneGeometry(shape: number): THREE.BufferGeometry {
  const corners = Array.from({ length: 10 }, (_, index) => {
    const roll = (salt: number): number => Math.abs(Math.sin((index + 1) * 12.9898 + salt * 78.233 + shape * 37.719) * 43758.5453) % 1;
    const up = 1 - ((index + 0.5) / 10) * 2;
    const [level, turn] = [Math.sqrt(1 - up * up), index * 2.4 + roll(1) * 1.3];
    const far = 0.72 + 0.4 * roll(2);
    return new THREE.Vector3(Math.cos(turn) * level * far, up * 0.62 * far, Math.sin(turn) * level * far * 0.8);
  });
  return new ConvexGeometry(corners);
}

/** A small stone that falls, knocks against the ground once and stays. */
interface Stone {
  readonly at: THREE.Vector3;
  readonly speed: THREE.Vector3;
  readonly turn: THREE.Quaternion;
  readonly axis: THREE.Vector3;
  whirl: number;
  size: number;
  landed: boolean;
  moving: boolean;
  /** Seconds until it breaks away. */
  wait: number;
}

export interface Spray {
  readonly at: THREE.Vector3;
  /** Way that most of it flies. */
  readonly out: THREE.Vector3;
  readonly speed: number;
  /** 0 flies straight, 1 all ways. */
  readonly spread: number;
}

/** Dust, chips, sparks, and small stones that stay. */
export class MineParticles {
  public readonly group = new THREE.Group();
  private readonly puffs: Pool<Puff>;
  private readonly chips: Pool<Chip>;
  private readonly sparks: Pool<Flying>;
  private readonly puffMesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly chipMesh: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  private readonly sparkMesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly stones: Stone[];
  private readonly stoneMeshes: readonly THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>[];
  private nextStone = 0;
  private readonly sun = new THREE.Vector3(0, 1, 0);
  private readonly scratch = { matrix: new THREE.Matrix4(), size: new THREE.Vector3(), turn: new THREE.Quaternion(), color: new THREE.Color(), way: new THREE.Vector3() };

  public constructor({ chips, puffs, sparks, stones }: MiningBudget, private readonly heightAt: (x: number, z: number) => number) {
    const flying = (): Flying => ({ life: 0, span: 1, at: new THREE.Vector3(), speed: new THREE.Vector3() });
    this.puffs = new Pool<Puff>(puffs, () => ({ ...flying(), size: 0, grow: 0, alpha: 0, turn: 0, whirl: 0, look: 0, color: [1, 1, 1] }));
    this.chips = new Pool<Chip>(chips, () => ({ ...flying(), size: 0, rest: false, turn: new THREE.Quaternion(), axis: new THREE.Vector3(), whirl: 0, color: [1, 1, 1] }));
    this.sparks = new Pool<Flying>(sparks, flying);
    this.puffMesh = new THREE.Mesh(
      quads(puffs, { puffPlace: 4, puffLook: 4, puffColor: 3 }),
      new THREE.ShaderMaterial({
        vertexShader: PUFF_VERTEX,
        fragmentShader: PUFF_FRAGMENT,
        transparent: true,
        depthWrite: false,
        uniforms: { uSunView: { value: new THREE.Vector3() }, uSunLight: { value: new THREE.Color() }, uSkyLight: { value: new THREE.Color() } }
      })
    );
    this.sparkMesh = new THREE.Mesh(
      quads(sparks, { sparkHead: 4, sparkTail: 3 }),
      new THREE.ShaderMaterial({ vertexShader: SPARK_VERTEX, fragmentShader: SPARK_FRAGMENT, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false })
    );
    this.chipMesh = new THREE.InstancedMesh(chipGeometry(), new THREE.MeshStandardMaterial({ roughness: 0.95, flatShading: true }), chips);
    this.chipMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.chipMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(chips * 3).fill(1), 3);
    this.chipMesh.count = 0;
    this.chipMesh.receiveShadow = true;
    this.chipMesh.castShadow = true;
    this.puffMesh.renderOrder = 5;
    this.sparkMesh.renderOrder = 6;
    const each = Math.ceil(stones / STONE_SHAPES);
    this.stones = Array.from({ length: each * STONE_SHAPES }, () => ({
      at: new THREE.Vector3(), speed: new THREE.Vector3(), turn: new THREE.Quaternion(), axis: new THREE.Vector3(), whirl: 0, size: 0, landed: false, moving: false, wait: 0
    }));
    this.stoneMeshes = Array.from({ length: STONE_SHAPES }, (_, shape) => {
      const mesh = new THREE.InstancedMesh(stoneGeometry(shape), new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true }), each);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(each * 3).fill(1), 3);
      mesh.count = 0;
      mesh.visible = false;
      mesh.receiveShadow = true;
      mesh.castShadow = true;
      return mesh;
    });
    for (const mesh of [this.chipMesh, this.puffMesh, this.sparkMesh, ...this.stoneMeshes]) {
      mesh.frustumCulled = false;
      mesh.raycast = () => undefined;
      this.group.add(mesh);
    }
  }

  /** Light the dust by the sun and sky of the scene. */
  public light(scene: THREE.Scene): void {
    const { uSunLight, uSkyLight } = this.puffMesh.material.uniforms;
    const sky = (uSkyLight.value as THREE.Color).setScalar(scene.environment === null ? 0 : scene.environmentIntensity * 0.42);
    for (const light of scene.children) {
      if (light instanceof THREE.DirectionalLight) {
        this.sun.copy(light.position).sub(light.target.position).normalize();
        (uSunLight.value as THREE.Color).copy(light.color).multiplyScalar(light.intensity / Math.PI);
      } else if (light instanceof THREE.HemisphereLight) {
        sky.add(this.scratch.color.copy(light.color).lerp(light.groundColor, 0.4).multiplyScalar(light.intensity / Math.PI));
      }
    }
  }

  private send(speed: THREE.Vector3, { out, speed: fast, spread }: Spray): void {
    const { way } = this.scratch;
    way.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
    speed.copy(out).multiplyScalar(1 - spread * 0.5).addScaledVector(way, spread).multiplyScalar(fast * (0.35 + Math.random() * 0.9));
  }

  public dust(count: number, spray: Spray, color: Rgb, { size, hang, alpha, scatter }: { readonly size: number; readonly hang: number; readonly alpha: number; readonly scatter: number }): void {
    // A share of a puff is a chance of one.
    for (let left = count; left > Math.random(); left -= 1) {
      const puff = this.puffs.take();
      this.send(puff.speed, spray);
      puff.at.copy(spray.at).add(this.scratch.way.multiplyScalar(scatter * Math.random()));
      puff.span = puff.life = hang * (0.55 + Math.random() * 0.9);
      puff.size = size * (0.3 + Math.random() * 0.4);
      puff.grow = size * (0.7 + Math.random() * 0.9);
      puff.alpha = alpha * (0.6 + Math.random() * 0.6);
      puff.turn = Math.random() * 6.28;
      puff.whirl = (Math.random() - 0.5) * 0.6;
      puff.look = Math.random();
      const shade = 0.85 + Math.random() * 0.25;
      puff.color = [color[0] * shade, color[1] * shade, color[2] * shade];
    }
  }

  public chip(count: number, spray: Spray, color: Rgb, size: number, scatter: number): void {
    for (let left = count; left > Math.random(); left -= 1) {
      const chip = this.chips.take();
      this.send(chip.speed, spray);
      chip.speed.y += spray.speed * 0.35 * Math.random();
      chip.at.copy(spray.at).add(this.scratch.way.multiplyScalar(scatter * Math.random()));
      chip.span = chip.life = 3.5 + Math.random() * 5;
      // Many crumbs and a few flakes.
      chip.size = size * (0.25 + Math.random() ** 3 * 1.6);
      chip.rest = false;
      chip.axis.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      chip.turn.setFromAxisAngle(chip.axis, Math.random() * 6.28);
      chip.whirl = (Math.random() - 0.5) * 34;
      const shade = 0.65 + Math.random() * 0.55;
      chip.color = [color[0] * shade, color[1] * shade, color[2] * shade];
    }
  }

  /** Let one small stone go; it stays until so many more have come that its place is needed. */
  public stone({ at, out, speed, spread }: Spray, color: Rgb, size: number, wait = 0): void {
    const slot = this.nextStone;
    this.nextStone = (slot + 1) % this.stones.length;
    const stone = this.stones[slot];
    this.send(stone.speed, { at, out, speed, spread });
    stone.at.copy(at);
    stone.size = size;
    stone.landed = false;
    stone.moving = true;
    stone.wait = wait;
    stone.axis.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
    stone.turn.setFromAxisAngle(stone.axis, Math.random() * 6.28);
    stone.whirl = (Math.random() - 0.5) * 14;
    const [mesh, index] = [this.stoneMeshes[slot % STONE_SHAPES], Math.floor(slot / STONE_SHAPES)];
    const shade = 0.42 + Math.random() * 0.38;
    mesh.setColorAt(index, this.scratch.color.setRGB(color[0] * shade, color[1] * shade, color[2] * shade));
    mesh.instanceColor!.needsUpdate = true;
    for (let empty = mesh.count; empty <= index; empty += 1) {
      mesh.setMatrixAt(empty, HIDDEN);
    }
    mesh.count = Math.max(mesh.count, index + 1);
    mesh.setMatrixAt(index, HIDDEN);
    mesh.instanceMatrix.needsUpdate = true;
  }

  public spark(count: number, spray: Spray): void {
    for (let left = count; left > Math.random(); left -= 1) {
      const spark = this.sparks.take();
      this.send(spark.speed, spray);
      spark.at.copy(spray.at);
      spark.span = spark.life = 0.12 + Math.random() * 0.38;
    }
  }

  public get busy(): boolean {
    return this.puffs.busy || this.sparks.busy || this.stones.some(({ moving }) => moving) || this.chips.items.some(({ life, rest }) => life > 0 && (!rest || life < 0.6));
  }

  public advance(elapsed: number, camera: THREE.Camera): void {
    this.advanceDust(elapsed, camera);
    this.advanceChips(elapsed);
    this.advanceSparks(elapsed);
    this.advanceStones(elapsed);
  }

  private advanceStones(elapsed: number): void {
    const { matrix, size, turn } = this.scratch;
    this.stones.forEach((stone, slot) => {
      if (!stone.moving) {
        return;
      }
      stone.wait -= elapsed;
      if (stone.wait > 0) {
        return;
      }
      const { at, speed, axis } = stone;
      const lie = stone.size * 0.5;
      speed.y -= GRAVITY * elapsed;
      at.addScaledVector(speed, elapsed);
      stone.turn.premultiply(turn.setFromAxisAngle(axis, stone.whirl * elapsed));
      const floor = this.heightAt(at.x, at.z) + lie;
      if (at.y < floor) {
        at.y = floor;
        stone.moving = !stone.landed && speed.lengthSq() > 0.09;
        stone.landed = true;
        speed.set(speed.x * STONE_SLIDE, -speed.y * STONE_BOUNCE, speed.z * STONE_SLIDE);
        stone.whirl *= 0.5;
        if (!stone.moving) {
          // Flat side down, only turned about the upright.
          stone.turn.setFromAxisAngle(UPRIGHT, axis.x * 6.28);
          at.y -= lie * 0.5;
        }
      }
      const mesh = this.stoneMeshes[slot % STONE_SHAPES];
      mesh.setMatrixAt(Math.floor(slot / STONE_SHAPES), matrix.compose(at, stone.turn, size.setScalar(stone.size)));
      mesh.instanceMatrix.needsUpdate = true;
      mesh.visible = true;
    });
  }

  private advanceDust(elapsed: number, camera: THREE.Camera): void {
    const { geometry, material } = this.puffMesh;
    const [place, look, color] = ['puffPlace', 'puffLook', 'puffColor'].map((name) => geometry.getAttribute(name) as THREE.InstancedBufferAttribute);
    const drag = DUST_DRAG ** elapsed;
    const shown: Puff[] = [];
    for (const puff of this.puffs.items) {
      if (puff.life <= 0) {
        continue;
      }
      puff.life -= elapsed;
      puff.speed.multiplyScalar(drag);
      puff.at.addScaledVector(puff.speed, elapsed);
      const old = 1 - puff.life / puff.span;
      puff.at.y = Math.max(puff.at.y + (DUST_RISE - (DUST_RISE + DUST_SINK) * old) * elapsed, this.heightAt(puff.at.x, puff.at.z) + 0.02);
      puff.turn += puff.whirl * elapsed;
      if (puff.life > 0) {
        shown.push(puff);
      }
    }
    // Far puffs first, as they are seen through the near ones.
    const eye = camera.position;
    shown.sort((a, b) => b.at.distanceToSquared(eye) - a.at.distanceToSquared(eye));
    shown.forEach((puff, index) => {
      const age = 1 - puff.life / puff.span;
      place.setXYZW(index, puff.at.x, puff.at.y, puff.at.z, puff.size + puff.grow * (1 - (1 - age) ** 2.6));
      look.setXYZW(index, puff.alpha * Math.min(1, age * 14 + 0.25) * (1 - age) ** 1.7, puff.turn, puff.look, age);
      color.setXYZ(index, ...puff.color);
    });
    geometry.instanceCount = shown.length;
    this.puffMesh.visible = shown.length > 0;
    for (const attribute of [place, look, color]) {
      attribute.needsUpdate = shown.length > 0;
    }
    (material.uniforms.uSunView.value as THREE.Vector3).copy(this.sun).transformDirection(camera.matrixWorldInverse);
  }

  private advanceChips(elapsed: number): void {
    const { matrix, size, turn, color } = this.scratch;
    let count = 0;
    for (const chip of this.chips.items) {
      if (chip.life <= 0) {
        continue;
      }
      chip.life -= elapsed;
      if (!chip.rest) {
        chip.speed.y -= GRAVITY * elapsed;
        chip.at.addScaledVector(chip.speed, elapsed);
        chip.turn.premultiply(turn.setFromAxisAngle(chip.axis, chip.whirl * elapsed));
        const floor = this.heightAt(chip.at.x, chip.at.z) + chip.size * 0.35;
        if (chip.at.y < floor) {
          chip.at.y = floor;
          chip.rest = Math.abs(chip.speed.y) < CHIP_REST;
          chip.speed.set(chip.speed.x * 0.55, -chip.speed.y * CHIP_BOUNCE, chip.speed.z * 0.55);
          chip.whirl *= 0.5;
        }
      }
      const shrink = Math.min(1, chip.life / 0.6);
      if (shrink > 0) {
        this.chipMesh.setMatrixAt(count, matrix.compose(chip.at, chip.turn, size.setScalar(chip.size * shrink)));
        this.chipMesh.setColorAt(count, color.setRGB(...chip.color));
        count += 1;
      }
    }
    this.chipMesh.count = count;
    this.chipMesh.visible = count > 0;
    this.chipMesh.instanceMatrix.needsUpdate = count > 0;
    this.chipMesh.instanceColor!.needsUpdate = count > 0;
  }

  private advanceSparks(elapsed: number): void {
    const { geometry } = this.sparkMesh;
    const [head, tail] = ['sparkHead', 'sparkTail'].map((name) => geometry.getAttribute(name) as THREE.InstancedBufferAttribute);
    let count = 0;
    for (const spark of this.sparks.items) {
      if (spark.life <= 0) {
        continue;
      }
      spark.life -= elapsed;
      spark.speed.y -= GRAVITY * elapsed;
      spark.at.addScaledVector(spark.speed, elapsed);
      if (spark.life > 0) {
        const { at, speed } = spark;
        head.setXYZW(count, at.x, at.y, at.z, spark.life / spark.span);
        tail.setXYZ(count, at.x - speed.x * 0.022, at.y - speed.y * 0.022, at.z - speed.z * 0.022);
        count += 1;
      }
    }
    geometry.instanceCount = count;
    this.sparkMesh.visible = count > 0;
    head.needsUpdate = tail.needsUpdate = count > 0;
  }

  public clear(): void {
    for (const { items } of [this.puffs, this.chips, this.sparks]) {
      items.forEach((item: Flying) => {
        item.life = 0;
      });
    }
    this.stones.forEach((stone) => {
      stone.moving = false;
    });
    this.nextStone = 0;
    this.stoneMeshes.forEach((mesh) => {
      mesh.count = 0;
      mesh.visible = false;
    });
  }

  public dispose(): void {
    this.group.removeFromParent();
    for (const mesh of [this.puffMesh, this.chipMesh, this.sparkMesh, ...this.stoneMeshes]) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
    this.chipMesh.dispose();
    this.stoneMeshes.forEach((mesh) => mesh.dispose());
  }
}
