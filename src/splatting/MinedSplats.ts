import * as THREE from 'three';
import type { SkinCarrier } from '../mine/SkinCarrier';
import type { RockShard } from '../mining/MiningTypes';
import { pickSplats, type SplatCloud } from '../splats';
import { PointGrid } from '../splats/surfaceSampler';
import { splatMesh, type SplatStage } from './SplatStage';

/** Farthest that a splat lies from a corner of the piece it goes with, in metres. */
const REACH = 0.3;
const CELL = 0.12;
const EDGE = 2 ** 26;

/** Lets splats go with the skin that they stand for: gone from the rock at once, and away on its pieces. */
export class MinedSplats implements SkinCarrier {
  private readonly stones = new Map<THREE.Mesh, { readonly splats: Uint32Array; readonly first: number; readonly corners: ArrayLike<number> }>();
  /** Splats taken off by the last cut that no piece has claimed yet. */
  private loose = new Uint32Array();
  private readonly toStage: THREE.Matrix4;

  /** `owner` names the triangle under each splat, counted through all stones in their order. */
  public constructor(private readonly stage: SplatStage, private readonly cloud: SplatCloud, owner: Uint32Array, stones: readonly THREE.Mesh[]) {
    let first = 0;
    const [any] = stones;
    this.toStage = any?.parent?.matrixWorld.clone() ?? new THREE.Matrix4();
    const ends = stones.map(({ geometry }) => {
      first += ((geometry as THREE.BufferGeometry).getIndex()?.count ?? geometry.getAttribute('position').count) / 3;
      return first;
    });
    const lists = stones.map((): number[] => []);
    for (let splat = 0; splat < owner.length; splat += 1) {
      let [low, high] = [0, ends.length - 1];
      while (low < high) {
        const middle = (low + high) >> 1;
        [low, high] = owner[splat] < ends[middle] ? [low, middle] : [middle + 1, high];
      }
      lists[low].push(splat);
    }
    this.owner = owner;
    stones.forEach((stone, index) => {
      const { geometry } = stone;
      const corners = geometry.getIndex()?.array ?? Uint32Array.from({ length: geometry.getAttribute('position').count }, (_, at) => at);
      this.stones.set(stone, { splats: Uint32Array.from(lists[index]), first: index === 0 ? 0 : ends[index - 1], corners });
    });
  }

  private readonly owner: Uint32Array;

  public touch(stone: THREE.Mesh, touched: boolean): void {
    const entry = this.stones.get(stone);
    if (entry !== undefined) {
      this.stage.hideSplats(entry.splats, touched);
    }
  }

  public cut(stone: THREE.Mesh, indices: ArrayLike<number>): void {
    const entry = this.stones.get(stone);
    if (entry === undefined) {
      return;
    }
    // One directed edge is enough to know a triangle by, since the skin is closed.
    const left = new Set<number>();
    for (let at = 0; at < indices.length; at += 3) {
      left.add(indices[at] * EDGE + indices[at + 1]);
    }
    const off = entry.splats.filter((splat) => {
      const at = (this.owner[splat] - entry.first) * 3;
      return !this.stage.isHidden(splat) && !left.has(entry.corners[at] * EDGE + entry.corners[at + 1]);
    });
    this.stage.hideSplats(off, true);
    const loose = new Uint32Array(this.loose.length + off.length);
    loose.set(this.loose);
    loose.set(off, this.loose.length);
    this.loose = loose;
  }

  public carry(pieces: readonly { readonly shard: RockShard; readonly mesh: THREE.Mesh }[], home: THREE.Matrix4): void {
    if (this.loose.length === 0 || pieces.length === 0) {
      return;
    }
    const corners: number[] = [];
    const piece: number[] = [];
    pieces.forEach(({ shard: { mesh, fresh, origin } }, index) => {
      for (let vertex = 0; vertex < fresh.length; vertex += 1) {
        if (fresh[vertex] < 0.5) {
          corners.push(...[0, 1, 2].map((axis) => mesh.positions[vertex * 3 + axis] + origin[axis]));
          piece.push(index);
        }
      }
    });
    const grid = new PointGrid(Float32Array.from(corners), CELL).addAll();
    const picked = pickSplats(this.cloud, this.loose);
    moveCloud(picked, home.clone().invert().multiply(this.toStage));
    const shares = pieces.map((): number[] => []);
    const rest: number[] = [];
    for (let splat = 0; splat < picked.count; splat += 1) {
      const [x, y, z] = picked.position.subarray(splat * 3, splat * 3 + 3);
      let [best, nearest] = [Infinity, -1];
      for (let reach = CELL; nearest < 0 && reach <= REACH; reach *= 1.5) {
        grid.near(x, y, z, reach, (corner, squared) => {
          if (squared < best) {
            [best, nearest] = [squared, corner];
          }
        });
      }
      if (nearest < 0) {
        rest.push(this.loose[splat]);
      } else {
        shares[piece[nearest]].push(splat);
      }
    }
    this.loose = Uint32Array.from(rest);
    pieces.forEach(({ mesh }, index) => {
      if (shares[index].length > 0) {
        // Leaves with its piece; the renderer lets go of what is no longer in the scene.
        const skin = splatMesh(pickSplats(picked, shares[index]));
        mesh.add(skin);
        mesh.addEventListener('removed', () => skin.dispose());
      }
    });
  }

  public settle(): void {
    this.loose = new Uint32Array();
  }
}

/** Move a cloud by a turn and a shift. */
function moveCloud(cloud: SplatCloud, matrix: THREE.Matrix4): void {
  const turn = new THREE.Quaternion();
  matrix.decompose(new THREE.Vector3(), turn, new THREE.Vector3());
  const point = new THREE.Vector3();
  const own = new THREE.Quaternion();
  for (let index = 0; index < cloud.count; index += 1) {
    point.fromArray(cloud.position, index * 3).applyMatrix4(matrix).toArray(cloud.position, index * 3);
    own.fromArray(cloud.rotation, index * 4).premultiply(turn).toArray(cloud.rotation, index * 4);
  }
}
