import { markFresh } from '../library/three/StoneGeometryAdapter';
import * as THREE from 'three';
import { MINING_CONFIG, miningLook } from '../config/miningConfig';
import type { CrackField } from '../mining/crackField';
import type { Point, RockShard, Solid } from '../mining/MiningTypes';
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

/** One value for a whole rock; the mining material takes all but the last as uniforms, as attributes are few. */
export const ROCK_CONSTANTS = ['stoneBedding', 'stoneGrowthSeed', 'stoneMossColor', 'stoneLichenColor', 'vein'] as const;
/** Fresh faces bear neither moss nor snow. */
const BARE = -3;
const SCAN = 3;
const ICE = 'ice';

function stream(geometry: THREE.BufferGeometry, name: string, size: number, scale = 1): Float32Array {
  const found = geometry.getAttribute(name) as THREE.BufferAttribute | undefined;
  const count = geometry.getAttribute('position').count;
  if (found === undefined) {
    return new Float32Array(count * size);
  }
  // An attribute may carry more than is asked for.
  return found.itemSize === size
    ? Float32Array.from(found.array, (value) => value * scale)
    : Float32Array.from({ length: count * size }, (_, at) => found.getComponent(Math.floor(at / size), at % size) * scale);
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
    ...(geometry.getAttribute('ice') && { ice: stream(geometry, 'ice', 2) }),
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
    ROCK_CONSTANTS.flatMap((name) => {
      const attribute = geometry.getAttribute(name) as THREE.BufferAttribute | undefined;
      return attribute === undefined ? [] : [[name, Array.from({ length: attribute.itemSize }, (_, axis) => attribute.getComponent(0, axis))]];
    })
  );
  if (constants.vein !== undefined) {
    // How fresh the first vertex is, which is told beside the kind, is its own.
    constants.vein[3] = Math.floor(constants.vein[3]);
  }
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

const PLACE = 1e4;
/** Farther from a crack than anything drawn beside it. */
const FAR = 1;

const placeKey = (positions: Float32Array, vertex: number, [x, y, z]: Point): string =>
  `${Math.round((positions[vertex * 3] + x) * PLACE)},${Math.round((positions[vertex * 3 + 1] + y) * PLACE)},${Math.round((positions[vertex * 3 + 2] + z) * PLACE)}`;

const linesOf = new WeakMap<CrackField, ReadonlyMap<string, readonly [number, number]>>();

/** Cracks by place, once for all pieces. */
function crackLines(field: CrackField): ReadonlyMap<string, readonly [number, number]> {
  let lines = linesOf.get(field);
  if (lines === undefined) {
    lines = new Map(Array.from(field.distance, (distance, vertex) => [placeKey(field.mesh.positions, vertex, [0, 0, 0]), [distance, field.arrival[vertex]]]));
    linesOf.set(field, lines);
  }
  return lines;
}

/** The cracks of a rock on one of its pieces, so that nothing changes in the frame it comes apart. */
export function rimCracks({ mesh, fresh, center }: RockShard, field: CrackField): CrackStreams {
  const lines = crackLines(field);
  const distance = new Float32Array(fresh.length).fill(FAR);
  const arrival = new Float32Array(fresh.length).fill(1);
  fresh.forEach((value, vertex) => {
    const found = value > 0.5 ? undefined : lines.get(placeKey(mesh.positions, vertex, center));
    if (found !== undefined) {
      [distance[vertex], arrival[vertex]] = found;
    }
  });
  return { distance, arrival };
}

/** Clusters of crystals and lumps that stand on a rock, each given to the piece it grows on. */
export function sharedCrystals(crystals: THREE.Mesh, pieces: readonly Pick<Solid, 'mesh' | 'origin'>[]): (THREE.BufferGeometry | undefined)[] {
  const source = crystals.geometry as THREE.BufferGeometry;
  const position = source.getAttribute('position');
  const size = crystals.scale.x;
  const corners = source.getIndex()?.array ?? Uint32Array.from({ length: position.count }, (_, at) => at);
  const own: number[][] = pieces.map(() => []);
  const skins = pieces.map(({ mesh: { positions }, origin = [0, 0, 0] }) => ({ positions, origin }));
  const known = new Map<string, number>();
  for (let at = 0; at < corners.length; at += 3) {
    const middle = [0, 1, 2].map((axis) => ([0, 1, 2].reduce((sum, step) => sum + position.getComponent(corners[at + step], axis), 0) / 3) * size);
    // Triangles of one cluster lie together, so a coarse cell stands for them all.
    const key = middle.map((value) => Math.round(value / 0.12)).join();
    let nearest = known.get(key);
    if (nearest === undefined) {
      let least = Infinity;
      nearest = 0;
      skins.forEach(({ positions, origin }, piece) => {
        for (let vertex = 0; vertex < positions.length; vertex += 3) {
          const far = (positions[vertex] + origin[0] - middle[0]) ** 2 + (positions[vertex + 1] + origin[1] - middle[1]) ** 2 + (positions[vertex + 2] + origin[2] - middle[2]) ** 2;
          if (far < least) {
            [least, nearest] = [far, piece];
          }
        }
      });
      known.set(key, nearest!);
    }
    own[nearest!].push(corners[at], corners[at + 1], corners[at + 2]);
  }
  return own.map((list) => {
    if (list.length === 0) {
      return undefined;
    }
    const geometry = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(source.attributes) as [string, THREE.BufferAttribute][]) {
      const scale = name === 'position' ? size : 1;
      const values = new Float32Array(list.length * attribute.itemSize);
      list.forEach((vertex, index) => {
        for (let axis = 0; axis < attribute.itemSize; axis += 1) {
          values[index * attribute.itemSize + axis] = attribute.getComponent(vertex, axis) * scale;
        }
      });
      geometry.setAttribute(name, new THREE.BufferAttribute(values, attribute.itemSize));
    }
    geometry.setAttribute('crack', new THREE.BufferAttribute(new Float32Array(list.length * 2).fill(FAR), 2));
    geometry.computeBoundingSphere();
    return geometry;
  });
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
  if (mesh.ice !== undefined || solid.material === ICE) {
    set('ice', mesh.ice ?? Float32Array.from({ length: count * 2 }, (_, at) => (at % 2 === 0 ? 0 : fresh[at >> 1])), 2);
  }
  set('stoneOcclusion', solid.occlusion ?? new Float32Array(count), 1);
  for (const [name, values] of Object.entries(look.constants)) {
    set(name, Float32Array.from({ length: count * values.length }, (_, at) => values[at % values.length]), values.length);
  }
  markFresh(geometry, fresh);
  if (cracks !== undefined) {
    set('crack', Float32Array.from({ length: count * 2 }, (_, at) => (at % 2 === 0 ? cracks.distance : cracks.arrival)[at >> 1]), 2);
  }
  geometry.setIndex(new THREE.BufferAttribute(mesh.indices, 1));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}
