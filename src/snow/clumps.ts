import { IcosahedronGeometry, Vector3 } from 'three';
import { SNOW_CONFIG } from '../config/snowConfig';
import { valueNoise3 } from '../world/stones/fractured/RidgedNoise';
import { StoneRandom } from '../world/stones/StoneRandom';
import type { Edge } from './layTracks';

const SEED = 9029;
/** Lumps larger than this share of the range get finer facets. */
const LARGE = 0.35;
const SUNK = 0.35;

export interface ClumpMesh {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly indices: Uint32Array;
}

interface Ball {
  readonly points: readonly Vector3[];
  readonly indices: readonly number[];
}

/** An icosahedron with its corners joined. */
function ball(facets: number): Ball {
  const { array } = new IcosahedronGeometry(1, facets).getAttribute('position');
  const points: Vector3[] = [];
  const places = new Map<string, number>();
  const indices: number[] = [];
  for (let at = 0; at < array.length; at += 3) {
    const point = new Vector3(array[at], array[at + 1], array[at + 2]);
    const key = point.toArray().map((value) => value.toFixed(3)).join();
    let index = places.get(key);
    if (index === undefined) {
      index = points.length;
      places.set(key, index);
      points.push(point.normalize());
    }
    indices.push(index);
  }
  return { points, indices };
}

/** Lumps of snow thrown up along the edges of the marks, as one mesh. */
export function buildClumps(edges: readonly Edge[], count: number, seed: number, heightAt: (x: number, z: number) => number): ClumpMesh {
  const { size, scatter, facets } = SNOW_CONFIG.clumps;
  const random = StoneRandom.fromSeed(SEED + seed);
  const [coarse, fine] = [ball(0), ball(facets)];
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const point = new Vector3();
  const middle = new Vector3();
  for (let made = 0; made < count && edges.length > 0; made += 1) {
    const edge = edges[Math.min(edges.length - 1, Math.floor(random.next() * edges.length))];
    const share = random.next() ** 3.2;
    const radius = size[0] + (size[1] - size[0]) * share;
    // Most lie on the rim, a few have rolled away from it, and some have dropped back in.
    const out = edge.width * (0.55 + random.next() * 0.6) + random.next() ** 2.5 * scatter + 0.05;
    const side = random.next() < 0.5 ? 1 : -1;
    const along = (random.next() - 0.5) * 0.7;
    const x = edge.x + Math.cos(edge.heading) * out * side + Math.sin(edge.heading) * along;
    const z = edge.z - Math.sin(edge.heading) * out * side + Math.cos(edge.heading) * along;
    middle.set(x, heightAt(x, z) + radius * (1 - 2 * SUNK) * 0.7, z);
    const { points, indices: faces } = share > LARGE ? fine : coarse;
    const start = positions.length / 3;
    const turn = random.next() * Math.PI * 2;
    const flat = 0.6 + random.next() * 0.3;
    const long = 0.75 + random.next() * 0.8;
    for (const direction of points) {
      const bump = 0.5 + 0.95 * valueNoise3(direction.x * 2.1 + made * 3.7, direction.y * 2.1, direction.z * 2.1, SEED);
      point.copy(direction).multiplyScalar(bump * radius);
      point.set(point.x * long, point.y * flat, point.z / long);
      const [sin, cos] = [Math.sin(turn), Math.cos(turn)];
      positions.push(middle.x + point.x * cos + point.z * sin, middle.y + point.y, middle.z - point.x * sin + point.z * cos);
      const normal = new Vector3(direction.x / long, direction.y / flat, direction.z * long).normalize();
      normals.push(normal.x * cos + normal.z * sin, normal.y, normal.z * cos - normal.x * sin);
    }
    indices.push(...faces.map((index) => index + start));
  }
  return { positions: Float32Array.from(positions), normals: Float32Array.from(normals), indices: Uint32Array.from(indices) };
}
