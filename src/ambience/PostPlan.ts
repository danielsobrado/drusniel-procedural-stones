import * as THREE from 'three';
import type { PostSettings } from '../app/ProjectState';
import { AMBIENCE_CONFIG } from '../config/ambienceConfig';

/** Which passes a frame needs. */
export interface PostPlan {
  /** Whether anything at all differs from the plain picture. */
  readonly active: boolean;
  /** Halvings of the glow, starting at a quarter of the picture; 0 is no glow. */
  readonly bloomLevels: number;
  readonly shafts: boolean;
  readonly blur: boolean;
  readonly aberration: boolean;
  readonly graded: boolean;
  /** The distance of what is drawn has to be kept. */
  readonly depth: boolean;
}

/** Low quality keeps the effects that fit in one pass and a shorter glow. */
export function planPost(post: PostSettings, full: boolean): PostPlan {
  const bloomLevels = post.bloom > 0 ? AMBIENCE_CONFIG.post.bloomLevels[full ? 'full' : 'low'] : 0;
  const shafts = full && post.shafts > 0;
  const blur = full && post.blur > 0;
  const aberration = full && post.aberration > 0;
  const graded =
    post.contrast !== 1 || post.saturation !== 1 || post.temperature !== 0 ||
    post.shadowTint > 0 || post.highlightTint > 0;
  return {
    active: bloomLevels > 0 || shafts || blur || aberration || graded || post.vignette > 0 || post.grain > 0,
    bloomLevels,
    shafts,
    blur,
    aberration,
    graded,
    depth: shafts || blur
  };
}

/** Cosine of the angle to the sun over which its shafts appear. */
const FACING = [0.05, 0.45] as const;

export interface SunOnScreen {
  /** Place in the picture, 0 to 1 from the lower left; may lie outside. */
  readonly x: number;
  readonly y: number;
  /** 0 once the sun is beside or behind the camera. */
  readonly strength: number;
}

/** Where a light infinitely far away appears. */
export function sunOnScreen(camera: THREE.PerspectiveCamera, sun: THREE.Vector3): SunOnScreen {
  const direction = sun.clone().normalize();
  const facing = camera.getWorldDirection(new THREE.Vector3()).dot(direction);
  const strength = THREE.MathUtils.smoothstep(facing, ...FACING);
  if (strength === 0) {
    return { x: 0.5, y: 0.5, strength };
  }
  const place = direction.multiplyScalar(camera.far * 0.5).add(camera.position).project(camera);
  return { x: place.x * 0.5 + 0.5, y: place.y * 0.5 + 0.5, strength };
}

/** A hue's pull away from grey, which leaves brightness alone. */
export function tintOf(hue: number, amount: number, target = new THREE.Vector3()): THREE.Vector3 {
  const { r, g, b } = new THREE.Color()
    .setHSL(hue / 360, 1, 0.5, THREE.SRGBColorSpace)
    .getRGB(new THREE.Color(), THREE.SRGBColorSpace);
  const grey = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return target.set(r - grey, g - grey, b - grey).multiplyScalar(amount);
}
