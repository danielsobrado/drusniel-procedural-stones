import type * as THREE from 'three';
import type { RockShard } from '../mining/MiningTypes';

/** Something drawn over the skin of the rocks on stage that has to follow what mining does to them. */
export interface SkinCarrier {
  /** A rock was struck and is drawn by the mine from now on; false gives it back. */
  touch(stone: THREE.Mesh, touched: boolean): void;
  /** These triangles are all that is left of a rock's own mesh. */
  cut(stone: THREE.Mesh, indices: ArrayLike<number>): void;
  /** Pieces that hold skin cut off just now, each with the mesh that shows it; `home` places their rock. */
  carry(pieces: readonly { readonly shard: RockShard; readonly mesh: THREE.Mesh }[], home: THREE.Matrix4): void;
  /** All pieces of a blow are placed; skin that none of them holds is dust. */
  settle(): void;
}
