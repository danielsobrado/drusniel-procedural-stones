import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Footsteps } from '../snow/Footsteps';
import type { Drag } from '../snow/layTracks';
import type { Step } from '../snow/layTracks';
import type { HomeStyle } from '../config/settlementConfig';
import { Stroller } from '../settlement/stroll';
import type { TrailPlan } from '../world/stones/trails/TrailPlan';

export const SETTLEMENT_NAME = 'settlement';

const GLOW = '#ffb058';
/** Brightness of a lit window by day and at dusk, and of the light round it. */
const PANE_LIGHT = [0.16, 3.2] as const;
const HALO_LIGHT = [0, 0.55] as const;
const HALO_SIZE = 3.4;
const HALO_OUT = 0.22;
/** Sun heights, in degrees, between which lights fade in. */
const DUSK = [32, 8] as const;
const AT_REST = { x: 0, z: 0 } as const;
const HIP = 0.86;
const SHOULDER = 1.36;
const SWING = { leg: 0.5, arm: 0.42 } as const;
const COATS: Readonly<Record<HomeStyle, readonly string[]>> = {
  snow: ['#6b4a33', '#4d4f57', '#7a5d43', '#5b3a34', '#3f4a42'],
  desert: ['#b88d5b', '#9c5638', '#d0b48a', '#4f6470', '#8a6a48'],
  valley: ['#5d6b45', '#7b4a34', '#8a7a55', '#46566b', '#6d5a48']
};
const SKIN = '#a8734d';
const HAIR = '#2b1d15';
const BOOT = '#33261d';
const BELT = '#3a2618';
const HATS: Readonly<Record<HomeStyle, string>> = { snow: '#b3a28a', desert: '#dccba6', valley: '#b89a5c' };

/** Metres of the way behind people that still show their steps, and between the places it is followed by. */
const PAST = { length: 26, step: 0.3 } as const;
/** How fast people settle into soft ground, per second. */
const SINK_RATE = 9;

/** Ground that people stand on wherever it covers their trail. */
export interface StrollGround {
  topAt(x: number, z: number): number;
  /** How far feet go in, in metres. */
  readonly give: number;
  tread(step: Step): boolean;
  /** Pull a foot through it. */
  drag(stretch: Drag): void;
}

interface Villager {
  readonly stroller: Stroller;
  readonly footsteps: Footsteps;
  sunk: number;
}

export interface SettlementLook {
  /** Strength of the lights in the windows. */
  readonly lights: number;
  readonly villagers: number;
  /** Height of the sun in degrees. */
  readonly sun: number;
  readonly seed: number;
}

function tinted(geometry: THREE.BufferGeometry, colour: string): THREE.BufferGeometry {
  const plain = geometry.index === null ? geometry : geometry.toNonIndexed();
  const { r, g, b } = new THREE.Color(colour);
  const count = plain.getAttribute('position').count;
  plain.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: count }, () => [r, g, b]).flat(), 3));
  plain.deleteAttribute('uv');
  return plain;
}

function joined(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const whole = mergeGeometries(parts);
  parts.forEach((part) => part.dispose());
  return whole;
}

function lathe(profile: readonly (readonly [number, number])[], colour: string, depth = 1, segments = 12): THREE.BufferGeometry {
  const points = profile.map(([radius, height]) => new THREE.Vector2(radius, height));
  return tinted(new THREE.LatheGeometry(points, segments).scale(1, 1, depth), colour);
}

/** Folds that deepen towards the hem, darker in their hollows. */
function shapeFolds(coat: THREE.BufferGeometry): void {
  const [position, colour] = [coat.getAttribute('position'), coat.getAttribute('color')];
  for (let vertex = 0; vertex < position.count; vertex += 1) {
    const [x, y, z] = [position.getX(vertex), position.getY(vertex), position.getZ(vertex)];
    const hang = THREE.MathUtils.clamp((1 - y) / 0.6, 0, 1);
    const fold = Math.sin(Math.atan2(z, x) * 7 + y * 1.5);
    position.setXYZ(vertex, x * (1 + fold * 0.09 * hang), y, z * (1 + fold * 0.09 * hang));
    const light = (0.82 + 0.18 * fold * hang) * (0.7 + 0.3 * Math.min(1, y / 1.1));
    colour.setXYZ(vertex, light, light, light);
  }
  coat.computeVertexNormals();
}

/** A person's parts; coats are white, so that each can have its own colour. */
function personParts(style: HomeStyle): { readonly coat: THREE.BufferGeometry; readonly body: THREE.BufferGeometry; readonly leg: THREE.BufferGeometry; readonly arm: THREE.BufferGeometry } {
  const long = style === 'desert';
  const coat = lathe(
    [[0, long ? 0.24 : 0.5], [0.25, long ? 0.22 : 0.48], [0.235, 0.62], [0.19, 0.88], [0.165, 1.02], [0.185, 1.16], [0.205, 1.3], [0.185, 1.39], [0.1, 1.455], [0.055, 1.49]],
    '#ffffff', 0.72, 20
  );
  shapeFolds(coat);
  const hat = HATS[style];
  const head = [
    tinted(new THREE.SphereGeometry(0.105, 14, 10).scale(0.92, 1.16, 1).translate(0, 1.6, 0.012), SKIN),
    tinted(new THREE.SphereGeometry(0.02, 6, 5).translate(0, 1.592, 0.118), SKIN),
    lathe([[0.05, 1.42], [0.05, 1.54]], SKIN),
    lathe([[0.182, 0.985], [0.186, 1.01], [0.182, 1.04]], BELT, 0.76)
  ];
  if (style === 'snow') {
    head.push(
      tinted(new THREE.SphereGeometry(0.135, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.62).rotateX(-0.42).translate(0, 1.61, -0.012), hat),
      tinted(new THREE.TorusGeometry(0.108, 0.034, 6, 16).scale(1, 1.15, 1).translate(0, 1.595, 0.055), hat),
      lathe([[0.23, 1.26], [0.225, 1.33], [0.14, 1.45], [0.085, 1.5]], hat, 0.8)
    );
  } else if (style === 'desert') {
    head.push(
      tinted(new THREE.SphereGeometry(0.128, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55).scale(1, 1.05, 1).rotateX(-0.28).translate(0, 1.625, 0), hat),
      tinted(new THREE.TorusGeometry(0.112, 0.026, 6, 16).rotateX(Math.PI / 2 - 0.22).translate(0, 1.665, 0), hat),
      lathe([[0.2, 1.33], [0.15, 1.44], [0.1, 1.52]], hat, 0.85)
    );
  } else {
    head.push(
      tinted(new THREE.SphereGeometry(0.112, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55).rotateX(-0.5).translate(0, 1.625, -0.006), HAIR),
      lathe([[0.235, 1.655], [0.225, 1.672], [0.115, 1.69], [0.105, 1.77], [0.05, 1.8], [0, 1.803]], hat),
      lathe([[0, 1.668], [0.235, 1.655]], hat)
    );
  }
  const leg = joined([
    tinted(new THREE.CylinderGeometry(0.075, 0.055, 0.72, 8).translate(0, -0.38, 0), '#4a4038'),
    tinted(new THREE.CylinderGeometry(0.066, 0.06, 0.24, 8).translate(0, -0.68, 0), BOOT),
    tinted(new THREE.SphereGeometry(0.066, 8, 6).scale(0.9, 0.62, 1.75).translate(0, -0.822, 0.045), BOOT)
  ]);
  const arm = joined([
    tinted(new THREE.CapsuleGeometry(0.05, 0.22, 3, 8).rotateZ(0.06).translate(0, -0.13, 0), '#ffffff'),
    tinted(new THREE.CapsuleGeometry(0.043, 0.2, 3, 8).rotateX(-0.22).translate(0.005, -0.37, 0.03), '#ffffff'),
    tinted(new THREE.SphereGeometry(0.042, 8, 6).scale(0.8, 1.2, 1).translate(0.005, -0.52, 0.068), SKIN)
  ]);
  return { coat, body: joined(head), leg, arm };
}

function haloMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(GLOW) }, uStrength: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform vec3 uColor; uniform float uStrength; varying vec2 vUv; void main(){ float d = max(0.0, 1.0 - length(vUv)); gl_FragColor = vec4(uColor * uStrength * d * d, 1.0); }',
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide
  });
}

/** What lives on a formation besides its rock: light in windows, and people on the trails. */
export class SettlementView {
  public readonly group = new THREE.Group();
  private readonly pane = new THREE.MeshBasicMaterial({ color: GLOW });
  private readonly halo = haloMaterial();
  private readonly cloth = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
  private villagers: Villager[] = [];
  private ground: StrollGround | null = null;
  private crowd: Readonly<Record<'coat' | 'body' | 'legs' | 'arms', THREE.InstancedMesh>> | null = null;
  private panes: THREE.InstancedMesh | null = null;
  private halos: THREE.InstancedMesh | null = null;
  private plan: TrailPlan | undefined;
  private people = '';

  public constructor() {
    this.group.name = SETTLEMENT_NAME;
  }

  public get moving(): boolean {
    return this.villagers.length > 0 && this.group.visible;
  }

  public standOn(ground: StrollGround): void {
    this.ground = ground;
  }

  /** Move in beside the trails of a scene, or leave when it has none. */
  public show(plan: TrailPlan | undefined, look: SettlementLook): void {
    if (plan !== this.plan) {
      this.plan = plan;
      this.people = '';
      this.light(plan);
    }
    const people = plan === undefined || plan.trails.length === 0 ? 0 : look.villagers;
    const key = `${people}:${look.seed}`;
    if (key !== this.people) {
      this.people = key;
      this.settle(plan, people, look.seed);
    }
    const dusk = THREE.MathUtils.clamp((DUSK[0] - look.sun) / (DUSK[0] - DUSK[1]), 0, 1);
    const lit = look.lights > 0;
    this.pane.color.set(GLOW).multiplyScalar(look.lights * THREE.MathUtils.lerp(...PANE_LIGHT, dusk));
    this.halo.uniforms.uStrength.value = look.lights * THREE.MathUtils.lerp(...HALO_LIGHT, dusk);
    if (this.panes !== null && this.halos !== null) {
      this.panes.visible = lit;
      this.halos.visible = lit && dusk > 0;
    }
  }

  private light(plan: TrailPlan | undefined): void {
    for (const mesh of [this.panes, this.halos]) {
      mesh?.geometry.dispose();
      mesh?.removeFromParent();
    }
    this.panes = null;
    this.halos = null;
    const lights = plan?.homes.flatMap((home) => home.lights) ?? [];
    if (lights.length === 0) {
      return;
    }
    const glow = (material: THREE.Material, grown: number, out: number): THREE.InstancedMesh => {
      const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), material, lights.length);
      mesh.name = SETTLEMENT_NAME;
      const [turn, matrix, up] = [new THREE.Quaternion(), new THREE.Matrix4(), new THREE.Vector3(0, 1, 0)];
      lights.forEach(({ x, y, z, yaw, wide, high }, index) => {
        turn.setFromAxisAngle(up, yaw);
        const at = new THREE.Vector3(x + Math.sin(yaw) * out, y, z + Math.cos(yaw) * out);
        mesh.setMatrixAt(index, matrix.compose(at, turn, new THREE.Vector3(wide * grown, high * grown, 1)));
      });
      mesh.computeBoundingSphere();
      this.group.add(mesh);
      return mesh;
    };
    this.panes = glow(this.pane, 0.94, 0.012);
    this.halos = glow(this.halo, HALO_SIZE, HALO_OUT);
  }

  private settle(plan: TrailPlan | undefined, count: number, seed: number): void {
    if (this.crowd !== null) {
      Object.values(this.crowd).forEach((mesh) => {
        mesh.geometry.dispose();
        mesh.dispose();
        mesh.removeFromParent();
      });
      this.crowd = null;
    }
    this.villagers = [];
    if (plan === undefined || count === 0) {
      return;
    }
    const style = plan.homes[0]?.style ?? 'valley';
    const parts = personParts(style);
    const instanced = (geometry: THREE.BufferGeometry, each: number): THREE.InstancedMesh => {
      const mesh = new THREE.InstancedMesh(geometry, this.cloth, count * each);
      mesh.name = SETTLEMENT_NAME;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      return mesh;
    };
    this.crowd = {
      coat: instanced(parts.coat, 1), body: instanced(parts.body, 1), legs: instanced(parts.leg, 2), arms: instanced(parts.arm, 2)
    };
    const coats = COATS[style];
    for (let index = 0; index < count; index += 1) {
      this.villagers.push(this.moveIn(new Stroller(plan, index, seed)));
      const colour = new THREE.Color(coats[index % coats.length]);
      this.crowd.coat.setColorAt(index, colour);
      this.crowd.arms.setColorAt(index * 2, colour);
      this.crowd.arms.setColorAt(index * 2 + 1, colour);
    }
    this.advance(0);
  }

  /** Someone new, with the steps that brought them here. */
  private moveIn(stroller: Stroller): Villager {
    const { ground } = this;
    const footsteps = new Footsteps((x, z) => ground?.topAt(x, z) ?? -Infinity, {
      tread: (step) => ground?.tread(step),
      drag: (stretch) => ground?.drag(stretch)
    });
    let before: readonly [number, number, number] | undefined;
    for (const [x, y, z] of stroller.past(PAST.length, PAST.step)) {
      const feet = { x, y: Math.max(y, ground?.topAt(x, z) ?? y), z };
      footsteps.follow({ feet, velocity: before === undefined ? AT_REST : { x: x - before[0], z: z - before[2] }, grounded: true });
      before = [x, y, z];
    }
    return { stroller, footsteps, sunk: 0 };
  }

  public advance(seconds: number): void {
    const { crowd } = this;
    if (crowd === null) {
      return;
    }
    const [root, limb, part, up] = [new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Vector3(0, 1, 0)];
    const [turn, lean, size, one] = [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Vector3(), new THREE.Vector3(1, 1, 1)];
    const sideways = new THREE.Vector3(1, 0, 0);
    this.villagers.forEach((villager, index) => {
      const { stroller, footsteps } = villager;
      if (seconds > 0) {
        stroller.advance(seconds);
      }
      const { x, z, yaw, stride, pace } = stroller.pose;
      const feet = { x, y: Math.max(stroller.pose.y, this.ground?.topAt(x, z) ?? -Infinity), z };
      const onGround = footsteps.follow({ feet, velocity: AT_REST, grounded: true }, seconds);
      const give = onGround ? (this.ground?.give ?? 0) : 0;
      villager.sunk = seconds > 0 ? villager.sunk + (give - villager.sunk) * Math.min(1, SINK_RATE * seconds) : give;
      const y = feet.y - villager.sunk;
      const tall = 0.94 + ((index * 7) % 5) * 0.025;
      const bob = Math.abs(Math.cos(stride)) * 0.035 * pace;
      root.compose(new THREE.Vector3(x, y + 0.02 + bob * tall, z), turn.setFromAxisAngle(up, yaw), size.set(tall, tall, tall));
      crowd.coat.setMatrixAt(index, root);
      crowd.body.setMatrixAt(index, root);
      for (const side of [0, 1]) {
        const swing = Math.sin(stride + side * Math.PI) * pace;
        const across = side === 0 ? -1 : 1;
        limb.compose(new THREE.Vector3(across * 0.085, HIP, 0), lean.setFromAxisAngle(sideways, -swing * SWING.leg), one);
        crowd.legs.setMatrixAt(index * 2 + side, part.multiplyMatrices(root, limb));
        limb.compose(new THREE.Vector3(across * 0.215, SHOULDER, 0), lean.setFromAxisAngle(sideways, swing * SWING.arm - 0.04), one);
        crowd.arms.setMatrixAt(index * 2 + side, part.multiplyMatrices(root, limb));
      }
    });
    Object.values(crowd).forEach((mesh) => {
      mesh.instanceMatrix.needsUpdate = true;
    });
  }
}
