import * as THREE from 'three';
import { INTERFACE_CONFIG } from '../config/interfaceConfig';

const { dot, gravity, touch, colors } = INTERFACE_CONFIG.sculpting;
const SEGMENTS = 64;
const TEXTURE = 64;
/** Share of the ring that is left to the rock. */
const INSIDE = 0.8;
const NAME = 'sculpt-handles';

type Spot = Pick<MouseEvent, 'clientX' | 'clientY'>;

/** A disc with a dark rim, seen on any rock. */
function discTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = TEXTURE;
  const context = canvas.getContext('2d')!;
  const middle = TEXTURE / 2;
  for (const [radius, colour] of [[middle - 1, 'rgb(0 0 0 / 0.55)'], [middle - 8, '#ffffff']] as const) {
    context.fillStyle = colour;
    context.beginPath();
    context.arc(middle, middle, radius, 0, Math.PI * 2);
    context.fill();
  }
  return new THREE.CanvasTexture(canvas);
}

/** Dots on the masses of a rock, and a ring that shows how far a pull reaches, with a dot to change it. */
export class SculptHandles {
  public readonly group = new THREE.Group();
  private readonly texture = discTexture();
  private readonly dots: THREE.Sprite[] = [];
  private readonly knob = this.createDot();
  private readonly ring = new THREE.LineLoop(
    new THREE.BufferGeometry().setFromPoints(new THREE.Path().absarc(0, 0, 1, 0, Math.PI * 2).getPoints(SEGMENTS)),
    new THREE.LineBasicMaterial({ color: colors.ring, depthTest: false, toneMapped: false, transparent: true, opacity: 0.75 })
  );
  private readonly centre = new THREE.Vector3();
  private held: number | null = null;

  public constructor(private readonly canvas: HTMLCanvasElement, private readonly camera: THREE.Camera) {
    this.group.name = NAME;
    this.group.visible = false;
    this.ring.renderOrder = 10;
    this.ring.raycast = () => undefined;
    this.group.add(this.ring, this.knob);
  }

  /** Put the ring round a place. */
  public park(place: THREE.Vector3): void {
    this.centre.copy(place);
  }

  /** Mark the dot that is pulled. */
  public hold(index: number | null): void {
    this.held = index;
  }

  /** Dots at these places, with the last one large if it stands for the `whole`, and the reach in metres. */
  public show(places: readonly THREE.Vector3[], reach: number | null, whole = true): void {
    while (this.dots.length < places.length) {
      const sprite = this.createDot();
      this.dots.push(sprite);
      this.group.add(sprite);
    }
    this.dots.forEach((sprite, index) => {
      sprite.visible = index < places.length;
      if (sprite.visible) {
        const large = whole && index === places.length - 1;
        sprite.userData.pixels = large ? gravity : dot;
        (sprite.material as THREE.SpriteMaterial).color.set(index === this.held ? colors.held : large ? colors.gravity : colors.lump);
        sprite.position.copy(index === this.held ? this.centre : places[index]);
      }
    });
    this.ring.visible = reach !== null;
    this.knob.visible = reach !== null;
    this.ring.scale.setScalar(reach ?? 1);
    this.group.visible = true;
    this.update();
  }

  public hide(): void {
    this.group.visible = false;
  }

  /** Turn to the camera and keep every dot at its size on screen. */
  public update(): void {
    if (!this.group.visible) {
      return;
    }
    const { camera, ring, knob, centre } = this;
    camera.updateMatrixWorld();
    ring.position.copy(centre);
    ring.quaternion.copy(camera.quaternion);
    knob.position.copy(centre).addScaledVector(new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion), ring.scale.x);
    for (const sprite of [knob, ...this.dots]) {
      sprite.scale.setScalar(this.metresPerPixel(sprite.position) * Number(sprite.userData.pixels));
    }
  }

  /** What lies under the pointer: the number of a mass, the dot of the reach, or nothing. */
  public at(spot: Spot): number | 'reach' | null {
    if (!this.group.visible) {
      return null;
    }
    this.update();
    const away = ({ position, visible }: THREE.Sprite): number => (visible ? this.pixelsTo(position, spot) : Infinity);
    // Within the ring a press is meant for the rock.
    const outside = this.pixelsTo(this.centre, spot) * this.metresPerPixel(this.centre) > this.ring.scale.x * INSIDE;
    if (outside && away(this.knob) < touch) {
      return 'reach';
    }
    const distances = this.dots.map(away);
    const nearest = distances.indexOf(Math.min(...distances));
    return distances[nearest] < touch ? nearest : null;
  }

  /** Reach that brings the ring under the pointer. */
  public reachTo(spot: Spot): number {
    return this.pixelsTo(this.centre, spot) * this.metresPerPixel(this.centre);
  }

  public dispose(): void {
    this.group.removeFromParent();
    this.texture.dispose();
    this.ring.geometry.dispose();
    this.ring.material.dispose();
    [this.knob, ...this.dots].forEach(({ material }) => material.dispose());
  }

  private createDot(): THREE.Sprite {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.texture, color: colors.ring, depthTest: false, depthWrite: false, toneMapped: false, transparent: true }));
    sprite.renderOrder = 11;
    sprite.raycast = () => undefined;
    sprite.userData.pixels = dot;
    return sprite;
  }

  private metresPerPixel(place: THREE.Vector3): number {
    const camera = this.camera as THREE.PerspectiveCamera;
    const depth = -place.clone().applyMatrix4(camera.matrixWorldInverse).z;
    return (2 * Math.max(depth, camera.near)) / (camera.projectionMatrix.elements[5] * this.canvas.clientHeight);
  }

  private pixelsTo(place: THREE.Vector3, { clientX, clientY }: Spot): number {
    const bounds = this.canvas.getBoundingClientRect();
    const { x, y } = place.clone().project(this.camera);
    return Math.hypot(bounds.left + ((x + 1) / 2) * bounds.width - clientX, bounds.top + ((1 - y) / 2) * bounds.height - clientY);
  }
}
