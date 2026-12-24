import * as THREE from 'three';
import { writeGlb } from '../export/exporters';
import { createExportSkin } from '../export/TexturedStoneExport';
import type { RockShard } from '../mining/MiningTypes';
import { yieldOf } from '../mining/strikeRock';
import type { StoneSurfaceTexture } from '../world/stones/StoneTextureShader';
import { pieceKey, rockOf } from './MineLedger';
import { stageGeometry, type RockLook } from './StageSolid';

export interface BrokenRock {
  readonly look: RockLook;
  readonly position: THREE.Vector3;
  readonly quaternion: THREE.Quaternion;
}

/** `rock:3.1` as a node name that every tool accepts. */
export function pieceName(key: string): string {
  return `piece_${key.slice(pieceKey(rockOf(key), '').length).replaceAll('.', '_')}`;
}

const rounded = (value: number): number => Math.round(value * 1e4) / 1e4;

/** What a game needs to know about a piece. */
export function pieceExtras({ material, mass, volume, generation, pickup, ...shard }: RockShard): Record<string, unknown> {
  return {
    material,
    mass: rounded(mass),
    volume: rounded(volume),
    generation,
    pickup,
    yield: Object.fromEntries(Object.entries(yieldOf({ material, mesh: shard.mesh })).map(([key, amount]) => [key, rounded(amount)])),
    hull: Array.from(shard.hull, rounded)
  };
}

/** Broken rocks with every piece where it was, each turning about its own centre of mass. */
export function brokenRocks(
  pieces: ReadonlyMap<string, RockShard>,
  rocks: ReadonlyMap<string, BrokenRock>,
  surface: StoneSurfaceTexture | undefined,
  cliff: readonly THREE.Mesh[] = []
): { readonly root: THREE.Group; dispose(): void } {
  const skin = createExportSkin(surface);
  const root = new THREE.Group();
  root.name = 'broken_rock';
  const groups = new Map<string, THREE.Group>();
  const made: THREE.BufferGeometry[] = [];
  for (const [key, shard] of pieces) {
    const name = rockOf(key);
    const rock = rocks.get(name);
    if (rock === undefined) {
      continue;
    }
    let group = groups.get(name);
    if (group === undefined) {
      group = new THREE.Group();
      group.name = `rock_${name}`;
      group.position.copy(rock.position);
      group.quaternion.copy(rock.quaternion);
      groups.set(name, group);
      root.add(group);
    }
    const inPlace = stageGeometry(shard, rock.look);
    // Its texture is laid out in the rock; only then is it moved to its own centre.
    const geometry = skin.geometry(new THREE.Mesh(inPlace)).clone().translate(-shard.origin[0], -shard.origin[1], -shard.origin[2]);
    made.push(inPlace, geometry);
    const piece = new THREE.Mesh(geometry, skin.material);
    piece.name = pieceName(key);
    piece.position.set(...shard.origin);
    piece.userData = pieceExtras(shard);
    group.add(piece);
  }
  if (cliff.length > 0) {
    const group = new THREE.Group();
    group.name = 'mined_cliff';
    cliff.forEach((mesh, index) => {
      const geometry = skin.geometry(mesh);
      const part = new THREE.Mesh(geometry, skin.material);
      part.name = `cliff_${index}`;
      mesh.updateWorldMatrix(true, false);
      mesh.matrixWorld.decompose(part.position, part.quaternion, part.scale);
      group.add(part);
    });
    root.add(group);
  }
  return {
    root,
    dispose: () => {
      made.forEach((geometry) => geometry.dispose());
      skin.dispose();
    }
  };
}

export async function exportBroken(
  pieces: ReadonlyMap<string, RockShard>,
  rocks: ReadonlyMap<string, BrokenRock>,
  surface: StoneSurfaceTexture | undefined,
  cliff: readonly THREE.Mesh[] = []
): Promise<ArrayBuffer> {
  const { root, dispose } = brokenRocks(pieces, rocks, surface, cliff);
  try {
    if (root.children.length === 0) {
      throw new Error('Break a rock first; its pieces are what is exported.');
    }
    return await writeGlb([root]);
  } finally {
    dispose();
  }
}
