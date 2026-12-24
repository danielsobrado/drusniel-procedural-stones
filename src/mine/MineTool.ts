import * as THREE from 'three';
import { MINING_CONFIG } from '../config/miningConfig';

const STEEL = { color: 0x8b9196, roughness: 0.36, metalness: 0.85 } as const;
const WOOD = { color: 0x7a4f2b, roughness: 0.78, metalness: 0 } as const;
const PAINT = { color: 0xc98a1e, roughness: 0.55, metalness: 0.1 } as const;
const DARK = { color: 0x25282b, roughness: 0.6, metalness: 0.4 } as const;
/** Angles of a swing in radians: drawn back, and rebounding. */
const DRAWN = 1.25;
const REBOUND = 0.32;
const HANDLE = 0.78;
const FADE = 7;

type Finish = THREE.MeshStandardMaterialParameters;

/**
 * Tools are modelled with the working end at zero, pointing along -z into the
 * rock, and the grip towards the player: behind and below for those that swing.
 */
function part(geometry: THREE.BufferGeometry, finish: Finish, place: readonly [number, number, number], turn: readonly [number, number, number] = [0, 0, 0]): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial(finish));
  mesh.position.set(...place);
  mesh.rotation.set(...turn);
  return mesh;
}

function handle(from: number): THREE.Mesh {
  const shape = new THREE.CylinderGeometry(0.014, 0.019, HANDLE, 10, 6);
  const position = shape.getAttribute('position');
  for (let vertex = 0; vertex < position.count; vertex += 1) {
    const along = position.getY(vertex) / HANDLE;
    position.setZ(vertex, position.getZ(vertex) * 1.3 + 0.018 * Math.cos(along * 5));
  }
  shape.computeVertexNormals();
  return part(shape, WOOD, [0, -HANDLE / 2 + 0.05, from]);
}

/** Curved head that thins to a point at both ends. */
function pickHead(): THREE.Mesh {
  const arc = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, -0.05, 0), new THREE.Vector3(0, 0.055, 0.21), new THREE.Vector3(0, -0.045, 0.46));
  const shape = new THREE.TubeGeometry(arc, 18, 0.021, 6, false);
  const position = shape.getAttribute('position');
  const centre = new THREE.Vector3();
  for (let ring = 0; ring <= 18; ring += 1) {
    const share = ring / 18;
    arc.getPoint(share, centre);
    const thick = Math.max(0.06, Math.sin(Math.PI * Math.min(1, Math.max(0, share))) ** 0.55) * 1.15;
    for (let side = 0; side <= 6; side += 1) {
      const vertex = ring * 7 + side;
      position.setXYZ(
        vertex,
        centre.x + (position.getX(vertex) - centre.x) * thick * 0.8,
        centre.y + (position.getY(vertex) - centre.y) * thick,
        centre.z + (position.getZ(vertex) - centre.z) * thick
      );
    }
  }
  shape.computeVertexNormals();
  return part(shape, STEEL, [0, 0.05, 0]);
}

const MODELS: Readonly<Record<string, () => readonly THREE.Mesh[]>> = {
  pickaxe: () => [pickHead(), handle(0.22), part(new THREE.BoxGeometry(0.04, 0.062, 0.06), STEEL, [0, 0.048, 0.22])],
  hammer: () => [
    part(new THREE.CylinderGeometry(0.052, 0.056, 0.2, 8), STEEL, [0, 0, 0.1], [Math.PI / 2, Math.PI / 8, 0]),
    part(new THREE.CylinderGeometry(0.058, 0.058, 0.024, 8), DARK, [0, 0, 0.012], [Math.PI / 2, Math.PI / 8, 0]),
    handle(0.1)
  ],
  drill: () => [
    part(new THREE.ConeGeometry(0.02, 0.07, 8), STEEL, [0, 0, 0.035], [-Math.PI / 2, 0, 0]),
    part(new THREE.CylinderGeometry(0.013, 0.013, 0.3, 8), STEEL, [0, 0, 0.2], [Math.PI / 2, 0, 0]),
    part(new THREE.CylinderGeometry(0.045, 0.034, 0.1, 12), DARK, [0, 0, 0.38], [Math.PI / 2, 0, 0]),
    part(new THREE.BoxGeometry(0.11, 0.14, 0.26), PAINT, [0, 0, 0.55]),
    part(new THREE.CylinderGeometry(0.016, 0.016, 0.34, 10), DARK, [0, 0.01, 0.66], [0, 0, Math.PI / 2])
  ],
  beam: () => [
    part(new THREE.CylinderGeometry(0.024, 0.036, 0.12, 16), STEEL, [0, 0, 0.86], [Math.PI / 2, 0, 0]),
    part(new THREE.TorusGeometry(0.036, 0.008, 8, 20), DARK, [0, 0, 0.83]),
    part(new THREE.BoxGeometry(0.075, 0.1, 0.24), PAINT, [0, 0, 1.03]),
    part(new THREE.BoxGeometry(0.03, 0.12, 0.045), DARK, [0, -0.1, 1.08], [0.25, 0, 0])
  ]
};

/** The tool in the player's hands: where it is and how it swings. */
export class MineTool {
  public readonly group = new THREE.Group();
  private readonly models = new Map<string, THREE.Group>();
  private readonly beam: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>;
  private shown: string | null = null;
  private size = 0;
  private wanted = 0;
  private readonly rest = new THREE.Vector3();
  private readonly aim = { point: new THREE.Vector3(), matrix: new THREE.Matrix4(), back: new THREE.Vector3(), turn: new THREE.Quaternion() };
  private roll = 0;

  public constructor() {
    this.group.visible = false;
    for (const [key, build] of Object.entries(MODELS)) {
      const model = new THREE.Group();
      model.add(...build());
      model.visible = false;
      model.traverse((object) => {
        object.castShadow = true;
        object.raycast = () => undefined;
      });
      this.models.set(key, model);
      this.group.add(model);
    }
    this.beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.006, 0.011, 0.8, 10, 1, true),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(0.7, 2.6, 3.2), transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    this.beam.rotation.x = Math.PI / 2;
    this.beam.position.z = 0.4;
    this.beam.raycast = () => undefined;
    this.beam.visible = false;
    this.group.add(this.beam);
  }

  public choose(tool: string): void {
    this.shown = tool;
    this.models.forEach((model, key) => {
      model.visible = key === tool;
    });
  }

  /** Hold the tool to a spot on the rock, between the player and the surface. */
  public point(at: THREE.Vector3, normal: THREE.Vector3, camera: THREE.Camera): void {
    const { point, back, matrix, turn } = this.aim;
    point.copy(at);
    // Half from the player and half square to the face, never from below.
    back.copy(camera.position).sub(at).normalize().multiplyScalar(1.1).add(normal);
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
    back.addScaledVector(right, 0.5);
    back.y = Math.max(back.y, 0.12);
    back.normalize();
    matrix.lookAt(back, this.rest.set(0, 0, 0), THREE.Object3D.DEFAULT_UP);
    turn.setFromRotationMatrix(matrix);
    this.wanted = 1;
    if (this.size < 0.05) {
      this.group.position.copy(point);
      this.group.quaternion.copy(turn);
    }
  }

  public putAway(): void {
    this.wanted = 0;
  }

  public get busy(): boolean {
    return this.size > 0.01 || this.wanted > 0;
  }

  /**
   * `swing` runs from -1 at the start of a blow through 0, where it lands, to 1
   * when it has come back; `working` is for tools that bite for as long as they are held.
   */
  public advance(elapsed: number, swing: number | null, working: boolean): void {
    this.size += (this.wanted - this.size) * Math.min(1, elapsed * FADE * (this.wanted > this.size ? 3 : 1));
    this.group.visible = this.size > 0.02 && this.shown !== null;
    if (!this.group.visible || this.shown === null) {
      this.beam.visible = false;
      return;
    }
    const { point, turn } = this.aim;
    const follow = Math.min(1, elapsed * 26);
    this.group.position.lerp(point, follow);
    this.group.quaternion.slerp(turn, follow);
    this.group.scale.setScalar(this.size);
    const model = this.models.get(this.shown)!;
    model.position.set(0, 0, 0);
    model.rotation.set(0, 0, 0);
    if (MINING_CONFIG.tools[this.shown].kind === 'swing') {
      this.pose(model, swing);
    } else if (working) {
      this.roll += elapsed * 60;
      model.position.set(Math.sin(this.roll * 1.7) * 0.0015, Math.cos(this.roll * 2.3) * 0.0015, this.shown === 'drill' ? Math.abs(Math.sin(this.roll * 3)) * 0.012 : 0);
      model.rotation.z = this.shown === 'drill' ? 0 : Math.sin(this.roll) * 0.004;
    } else {
      model.position.z = this.shown === 'drill' ? 0.12 : 0;
    }
    const lit = this.shown === 'beam' && working;
    this.beam.visible = lit;
    const flicker = 0.85 + Math.random() * 0.3;
    this.beam.scale.set(flicker, 1, flicker);
  }

  /** Turn a swung tool about the player's grip, a handle's length below its head. */
  private pose(model: THREE.Group, swing: number | null): void {
    const grip = -HANDLE * 0.92;
    let angle = DRAWN * 0.35;
    if (swing !== null) {
      angle =
        swing < 0
          ? // Drawn back slowly, then driven in ever faster.
            swing < -0.42
            ? DRAWN * (0.35 + 0.65 * Math.sin(((swing + 1) / 0.58) * Math.PI * 0.5))
            : DRAWN * (1 - (1 - -swing / 0.42) ** 2.4)
          : REBOUND * Math.sin(Math.min(1, swing * 1.4) * Math.PI) + DRAWN * 0.35 * Math.max(0, swing * 1.6 - 0.6);
    }
    // About a level axis through the grip, so the head falls onto the rock in an arc.
    model.position.set(0, grip * (1 - Math.cos(angle)), -grip * Math.sin(angle));
    model.rotation.x = angle;
  }

  public dispose(): void {
    this.group.removeFromParent();
    this.group.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        (object.geometry as THREE.BufferGeometry).dispose();
        (object.material as THREE.Material).dispose();
      }
    });
  }
}
