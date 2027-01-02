import * as THREE from 'three';
import { MINING_CONFIG } from '../../../config/miningConfig';
import type { Point } from '../../../mining/MiningTypes';

/** Bruises kept on a rock; the oldest gives way. */
export const MOST_MARKS = 6;

/** What has happened to one rock. Meshes that share it, as `userData.mined`, show the same cracks and bruises. */
export class MinedState {
  /** How far cracks have run, their half width, how much of them shows, and hairlines. */
  public readonly crack = new THREE.Vector4(0, 0, 0, MINING_CONFIG.cracks.hairlines);
  /** Place of a blow in the rock, and the radius of its bruise. */
  public readonly marks: readonly THREE.Vector4[] = Array.from({ length: MOST_MARKS }, () => new THREE.Vector4(0, 0, 0, 0));
  public readonly glow = new THREE.Vector4(...MINING_CONFIG.pickup.glow, 0);
  /** Where the rock lies in its vein field. */
  public readonly vein: THREE.Vector3;
  private marked = 0;

  public constructor(origin: Point = [0, 0, 0]) {
    this.vein = new THREE.Vector3(...origin);
  }

  /** Cracks run up to this share of their way; `size` is the breadth of the rock. */
  public setCracks(reach: number, size: number): void {
    this.crack.set(reach, MINING_CONFIG.cracks.width * Math.sqrt(size), 1, MINING_CONFIG.cracks.hairlines);
  }

  /** Cracks have opened into gaps, so what was drawn of them goes, but for some dirt along the edges. */
  public fadeCracks(share: number, least: number = MINING_CONFIG.cracks.left): void {
    this.crack.z = Math.max(least, this.crack.z * share);
  }

  public mark({ x, y, z }: THREE.Vector3Like, radius: number): void {
    this.marks[this.marked % MOST_MARKS].set(x, y, z, radius);
    this.marked += 1;
  }

  /** The same rock, with a glow of its own. */
  public glowing(strength: number): MinedState {
    const other = new MinedState([this.vein.x, this.vein.y, this.vein.z]);
    other.crack.copy(this.crack);
    this.marks.forEach((mark, index) => other.marks[index].copy(mark));
    other.glow.w = strength;
    return other;
  }
}
