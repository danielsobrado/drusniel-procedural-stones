import * as THREE from 'three';
import { MINING_CONFIG, miningLook } from '../config/miningConfig';
import type { Solid } from '../mining/MiningTypes';
import { meshInPlace } from '../mining/ShardMesh';
import { fingerprintMesh, type StoneMeshData } from '../world/stones/StoneGeometry';

/** What every vertex of a rock on stage shares, so that its pieces look like it. */
export interface RockLook {
  readonly constants: Readonly<Record<string, readonly number[]>>;
  /** Mean colour of the skin. */
  readonly skin: readonly [number, number, number];
}

export interface StageSolid {
  readonly solid: Solid;
  readonly look: RockLook;
}

const CONSTANTS = ['stoneBedding', 'stoneGrowthSeed', 'stoneMossColor', 'stoneLichenColor', 'vein'] as const;
/** Fresh faces bear neither moss nor snow. */
const BARE = -3;
const SCAN = 3;

function stream(geometry: THREE.BufferGeometry, name: string, size: number, scale = 1): Float32Array {
  const found = geometry.getAttribute(name) as THREE.BufferAttribute | undefined;
  const count = geometry.getAttribute('position').count;
  if (found === undefined) {
    return new Float32Array(count * size);
  }
  return Float32Array.from(found.array, (value) => value * scale);
}

/**
 * A rock on stage as a solid to break. Whatever made it, what its shader reads
 * travels in the streams of the mesh, so the pieces carry the very same skin.
 */
export function solidFromStage(stone: THREE.Mesh, material: string, seed: number): StageSolid {
  const geometry = stone.geometry as THREE.BufferGeometry;
  const positions = stream(geometry, 'position', 3, stone.scale.x);
  const count = positions.length / 3;
  const colors = stream(geometry, 'color', 3);
  const tones = stream(geometry, 'stoneWet', 1);
  const box = new THREE.Box3().setFromArray(positions as unknown as number[]);
  const width = Math.max(box.max.x - box.min.x, box.max.z - box.min.z);
  const height = box.max.y - box.min.y;
  const indices = (geometry.getIndex()?.array.slice() ?? Uint32Array.from({ length: count }, (_, index) => index)) as Uint16Array;
  const mesh: StoneMeshData = {
    positions,
    normals: stream(geometry, 'normal', 3),
    tones,
    wears: stream(geometry, 'stoneEdge', 1),
    bounces: new Float32Array(count),
    mosses: stream(geometry, 'stoneMoss', 1),
    minerals: stream(geometry, 'stoneLichen', 1),
    weatherings: stream(geometry, 'stoneWeathering', 1),
    cavities: new Float32Array(count),
    indices,
    scanGains: stream(geometry, 'stoneGrowthPosition', 3),
    scanColors: colors,
    metrics: {
      vertexCount: count,
      triangleCount: indices.length / 3,
      height,
      contactRadius: width / 2,
      footprintRadius: width / 2,
      materialHeight: height,
      materialFootprintRadius: width / 2,
      embed: 0,
      bedding: 0,
      silhouetteVariant: 'weathered',
      fractureAzimuth: 0,
      contactOffsetX: 0,
      contactOffsetZ: 0,
      fingerprint: fingerprintMesh(positions, tones)
    }
  };
  const skin: [number, number, number] = [0, 0, 0];
  colors.forEach((value, at) => {
    skin[at % 3] += value / count;
  });
  const constants = Object.fromEntries(
    CONSTANTS.flatMap((name) => {
      const attribute = geometry.getAttribute(name) as THREE.BufferAttribute | undefined;
      return attribute === undefined ? [] : [[name, Array.from({ length: attribute.itemSize }, (_, axis) => attribute.getComponent(0, axis))]];
    })
  );
  const baked = geometry.getAttribute('stoneOcclusion') as THREE.BufferAttribute | undefined;
  return {
    solid: { mesh, material, seed, generation: 0, ...(baked && { occlusion: Float32Array.from(baked.array) }) },
    look: { constants, skin }
  };
}

/** Distances and arrivals of cracks, by vertex. */
export interface CrackStreams {
  readonly distance: Float32Array;
  readonly arrival: Float32Array;
}

/** Colour of a broken face: the material's own, with a touch of the rock it came from. */
export function freshColor(material: string, { skin }: RockLook): readonly [number, number, number] {
  const { fresh } = miningLook(material);
  const light = (color: readonly number[]): number => color[0] * 0.2126 + color[1] * 0.7152 + color[2] * 0.0722;
  // Only the hue of the skin, as weathering makes it darker or paler than the inside.
  const match = light(fresh) / Math.max(light(skin), 1e-4);
  return fresh.map((value, axis) => value + (skin[axis] * match - value) * MINING_CONFIG.kin) as [number, number, number];
}

/** Geometry the stone material reads, for a solid at its place in the rock. */
export function stageGeometry(
  solid: Pick<Solid, 'mesh' | 'origin' | 'fresh' | 'occlusion' | 'material'>,
  look: RockLook,
  cracks?: CrackStreams
): THREE.BufferGeometry {
  const mesh = meshInPlace(solid);
  const count = mesh.tones.length;
  const fresh = solid.fresh ?? new Float32Array(count);
  const raw = freshColor(solid.material, look);
  const colors = Float32Array.from(mesh.scanColors ?? new Float32Array(count * SCAN));
  const [wet, moss, lichen] = [Float32Array.from(mesh.tones), Float32Array.from(mesh.mosses), Float32Array.from(mesh.minerals)];
  for (let vertex = 0; vertex < count; vertex += 1) {
    if (fresh[vertex] > 0.5) {
      const shade = (0.55 + 0.5 * mesh.tones[vertex]) * (1 + 0.22 * mesh.wears[vertex]) * (1 - 0.7 * mesh.cavities[vertex]);
      for (let axis = 0; axis < 3; axis += 1) {
        colors[vertex * 3 + axis] = raw[axis] * shade;
      }
      wet[vertex] = 0;
      lichen[vertex] = 0;
      moss[vertex] = BARE;
    }
  }
  const geometry = new THREE.BufferGeometry();
  const set = (name: string, values: Float32Array, size: number): void => {
    geometry.setAttribute(name, new THREE.BufferAttribute(values, size));
  };
  set('position', mesh.positions, 3);
  set('normal', mesh.normals, 3);
  set('color', colors, 3);
  set('stoneEdge', mesh.wears, 1);
  set('stoneWet', wet, 1);
  set('stoneWeathering', mesh.weatherings, 1);
  set('stoneMoss', moss, 1);
  set('stoneLichen', lichen, 1);
  set('stoneGrowthPosition', mesh.scanGains ?? new Float32Array(count * 3), 3);
  set('fresh', fresh, 1);
  set('stoneOcclusion', solid.occlusion ?? new Float32Array(count), 1);
  for (const [name, values] of Object.entries(look.constants)) {
    set(name, Float32Array.from({ length: count * values.length }, (_, at) => values[at % values.length]), values.length);
  }
  if (cracks !== undefined) {
    set('crackDistance', cracks.distance, 1);
    set('crackArrival', cracks.arrival, 1);
  }
  geometry.setIndex(new THREE.BufferAttribute(mesh.indices, 1));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

const HULL_CORNERS = 48;

/** Corners of a small convex hull round points: the furthest one in each of many directions. */
export function hullCorners(positions: ArrayLike<number>): Float32Array {
  const corners = new Set<number>();
  for (let index = 0; index < HULL_CORNERS; index += 1) {
    const y = 1 - ((index + 0.5) / HULL_CORNERS) * 2;
    const [level, turn] = [Math.sqrt(1 - y * y), index * 2.399963];
    const [x, z] = [Math.cos(turn) * level, Math.sin(turn) * level];
    let [furthest, most] = [0, -Infinity];
    for (let at = 0; at < positions.length; at += 3) {
      const reach = positions[at] * x + positions[at + 1] * y + positions[at + 2] * z;
      if (reach > most) {
        [furthest, most] = [at, reach];
      }
    }
    corners.add(furthest);
  }
  return Float32Array.from([...corners].flatMap((at) => [positions[at], positions[at + 1], positions[at + 2]]));
}
