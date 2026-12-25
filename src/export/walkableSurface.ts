import * as THREE from 'three';
import { EXPORT_CONFIG } from '../config/exportConfig';
import { CollisionWorld } from '../walk/CollisionWorld';

export interface WalkableSurface {
  readonly geometry: THREE.BufferGeometry;
  /** Square metres. */
  readonly area: number;
}

const WELD = 1e3;
/** Height over the ground from which the room above is felt, in metres. */
const LIFT = 0.15;

/** Triangles that somebody can stand on: flat enough, with room above, in patches of some size. */
export function walkableSurface(solid: THREE.BufferGeometry, maxSlope: number): WalkableSurface | undefined {
  const { headroom, least } = EXPORT_CONFIG.walkable;
  const position = solid.getAttribute('position');
  const index = solid.getIndex()!;
  const upright = Math.cos(THREE.MathUtils.degToRad(maxSlope));
  const world = new CollisionWorld(new THREE.BufferGeometry().setAttribute('position', position).setIndex(index.clone()));
  const names = new Map<string, number>();
  const points: number[] = [];
  const parents: number[] = [];
  const vertexAt = (corner: THREE.Vector3): number => {
    const key = corner.toArray().map((value) => Math.round(value * WELD)).join();
    let vertex = names.get(key);
    if (vertex === undefined) {
      vertex = parents.length;
      names.set(key, vertex);
      parents.push(vertex);
      points.push(...corner.toArray());
    }
    return vertex;
  };
  const rootOf = (vertex: number): number => {
    let root = vertex;
    while (parents[root] !== root) {
      parents[root] = parents[parents[root]];
      root = parents[root];
    }
    return root;
  };
  const triangle = new THREE.Triangle();
  const [normal, middle] = [new THREE.Vector3(), new THREE.Vector3()];
  const faces: { readonly corners: readonly number[]; readonly area: number }[] = [];
  for (let face = 0; face < index.count; face += 3) {
    triangle.setFromAttributeAndIndices(position, index.getX(face), index.getX(face + 1), index.getX(face + 2));
    if (triangle.getNormal(normal).y < upright) {
      continue;
    }
    triangle.getMidpoint(middle);
    if (world.rise(middle.x, middle.y + LIFT, middle.z) < headroom - LIFT) {
      continue;
    }
    const corners = [triangle.a, triangle.b, triangle.c].map(vertexAt);
    parents[rootOf(corners[1])] = rootOf(corners[0]);
    parents[rootOf(corners[2])] = rootOf(corners[0]);
    faces.push({ corners, area: triangle.getArea() });
  }
  const areas = new Map<number, number>();
  faces.forEach(({ corners: [first], area }) => areas.set(rootOf(first), (areas.get(rootOf(first)) ?? 0) + area));
  const kept = faces.filter(({ corners: [first] }) => areas.get(rootOf(first))! >= least);
  if (kept.length === 0) {
    return undefined;
  }
  const places = new Map<number, number>();
  const indices = kept.flatMap(({ corners }) => corners.map((vertex) => places.get(vertex) ?? (places.set(vertex, places.size), places.size - 1)));
  const geometry = new THREE.BufferGeometry()
    .setAttribute('position', new THREE.Float32BufferAttribute([...places.keys()].flatMap((vertex) => points.slice(vertex * 3, vertex * 3 + 3)), 3))
    .setIndex(indices);
  geometry.computeVertexNormals();
  return { geometry, area: kept.reduce((total, { area }) => total + area, 0) };
}
