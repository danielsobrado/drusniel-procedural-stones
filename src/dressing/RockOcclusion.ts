import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { DRESSING_CONFIG } from '../config/dressingConfig';

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
/** Vertices handled between two chances to yield. */
const BATCH = 200;
const LIFT = 0.012;

export interface OcclusionSource {
  readonly geometry: THREE.BufferGeometry;
  readonly matrix: THREE.Matrix4;
}

export interface OcclusionOptions {
  readonly rays: number;
  readonly reach: number;
  readonly groundAt: (x: number, z: number) => number;
}

function mergeWorld(sources: readonly OcclusionSource[]): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];
  const point = new THREE.Vector3();
  for (const { geometry, matrix } of sources) {
    const start = positions.length / 3;
    const position = geometry.getAttribute('position');
    for (let vertex = 0; vertex < position.count; vertex += 1) {
      point.fromBufferAttribute(position, vertex).applyMatrix4(matrix);
      positions.push(point.x, point.y, point.z);
    }
    const index = geometry.getIndex();
    const count = index?.count ?? position.count;
    for (let corner = 0; corner < count; corner += 1) {
      indices.push(start + (index?.getX(corner) ?? corner));
    }
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  merged.setIndex(indices);
  return merged;
}

/** Tangent directions of a normal. */
function basis(normal: THREE.Vector3): [THREE.Vector3, THREE.Vector3] {
  const helper = Math.abs(normal.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const tangent = helper.cross(normal).normalize();
  return [tangent, normal.clone().cross(tangent)];
}

/**
 * Share of the sky each vertex cannot see, counting every stone in the scene and
 * the ground. Yields regularly so a caller can spread the work over frames.
 */
export function* bakeOcclusion(
  sources: readonly OcclusionSource[],
  { rays, reach, groundAt }: OcclusionOptions
): Generator<void, Float32Array[]> {
  const total = sources.reduce(
    (sum, { geometry }) => sum + geometry.getAttribute('position').count,
    0
  );
  const [fewest, most] = DRESSING_CONFIG.occlusion.raysPerVertex;
  const perVertex = Math.min(most, Math.max(fewest, Math.floor(rays / Math.max(total, 1))));
  const merged = mergeWorld(sources);
  const bvh = new MeshBVH(merged);
  yield;

  const ray = new THREE.Ray();
  const normal = new THREE.Vector3();
  const origin = new THREE.Vector3();
  const results: Float32Array[] = [];
  let handled = 0;
  for (const { geometry, matrix } of sources) {
    const position = geometry.getAttribute('position');
    const normals = geometry.getAttribute('normal');
    const occlusion = new Float32Array(position.count);
    for (let vertex = 0; vertex < position.count; vertex += 1) {
      handled += 1;
      if (handled % BATCH === 0) {
        yield;
      }
      normal.fromBufferAttribute(normals, vertex).transformDirection(matrix);
      origin
        .fromBufferAttribute(position, vertex)
        .applyMatrix4(matrix)
        .addScaledVector(normal, LIFT);
      const [tangent, bitangent] = basis(normal);
      const turn = vertex * 0.7548776662;
      let hidden = 0;
      for (let index = 0; index < perVertex; index += 1) {
        // Cosine-weighted, so plain counting gives diffuse occlusion.
        const radius = Math.sqrt((index + 0.5) / perVertex);
        const angle = index * GOLDEN_ANGLE + turn * Math.PI * 2;
        ray.origin.copy(origin);
        ray.direction
          .copy(normal)
          .multiplyScalar(Math.sqrt(1 - radius * radius))
          .addScaledVector(tangent, radius * Math.cos(angle))
          .addScaledVector(bitangent, radius * Math.sin(angle));
        const hit = bvh.raycastFirst(ray, THREE.DoubleSide, 0, reach);
        const rock = hit === null ? 0 : 1 - (hit.distance / reach) ** 2;
        hidden += Math.max(rock, groundShade(ray, reach, groundAt));
      }
      occlusion[vertex] = hidden / perVertex;
    }
    results.push(occlusion);
  }
  merged.dispose();
  return results;
}

function groundShade(
  { origin, direction }: THREE.Ray,
  reach: number,
  groundAt: (x: number, z: number) => number
): number {
  const above = origin.y - groundAt(origin.x, origin.z);
  if (above <= 0) {
    return 1;
  }
  if (direction.y >= 0) {
    return 0;
  }
  const distance = above / -direction.y;
  return distance > reach
    ? 0
    : (1 - (distance / reach) ** 2) * (1 - DRESSING_CONFIG.occlusion.groundBounce);
}
