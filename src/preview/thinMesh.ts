import * as THREE from 'three';
import type { MeshoptSimplifier } from 'meshoptimizer/simplifier';
import { DRESSING_CONFIG } from '../config/dressingConfig';

export type Simplifier = typeof MeshoptSimplifier;

let loading: Promise<Simplifier> | null = null;

export function loadSimplifier(): Promise<Simplifier> {
  loading ??= import('meshoptimizer/simplifier').then(async ({ MeshoptSimplifier: simplifier }) => {
    await simplifier.ready;
    return simplifier;
  });
  // A later try starts again.
  loading.catch(() => {
    loading = null;
  });
  return loading;
}

/** Leave out the vertices that no triangle uses. */
function compact(geometry: THREE.BufferGeometry, indices: Uint32Array): THREE.BufferGeometry {
  const count = geometry.getAttribute('position').count;
  const places = new Int32Array(count).fill(-1);
  const kept: number[] = [];
  const index = new (count > 65535 ? Uint32Array : Uint16Array)(indices.length);
  indices.forEach((vertex, corner) => {
    if (places[vertex] < 0) {
      places[vertex] = kept.push(vertex) - 1;
    }
    index[corner] = places[vertex];
  });
  const result = new THREE.BufferGeometry();
  for (const [name, { array, itemSize }] of Object.entries(geometry.attributes)) {
    const values = new Float32Array(kept.length * itemSize);
    kept.forEach((vertex, at) => {
      for (let axis = 0; axis < itemSize; axis += 1) {
        values[at * itemSize + axis] = array[vertex * itemSize + axis];
      }
    });
    result.setAttribute(name, new THREE.BufferAttribute(values, itemSize));
  }
  result.setIndex(new THREE.BufferAttribute(index, 1));
  return result;
}

/** Drop the triangles that a surface can spare without moving farther than `tolerance`, in metres; broken edges stay. */
export function thinGeometry(geometry: THREE.BufferGeometry, tolerance: number, simplifier: Simplifier): THREE.BufferGeometry {
  const position = geometry.getAttribute('position');
  const index = geometry.getIndex();
  if (index === null || !(position.array instanceof Float32Array)) {
    return geometry;
  }
  const kept = Object.entries(DRESSING_CONFIG.thinning.keeps).flatMap(([name, weight]) => {
    const attribute = geometry.getAttribute(name);
    return attribute === undefined ? [] : [{ attribute, weight }];
  });
  const width = kept.reduce((sum, { attribute }) => sum + attribute.itemSize, 0);
  const values = new Float32Array(position.count * width);
  let start = 0;
  for (const { attribute } of kept) {
    for (let vertex = 0; vertex < position.count; vertex += 1) {
      for (let axis = 0; axis < attribute.itemSize; axis += 1) {
        values[vertex * width + start + axis] = attribute.getComponent(vertex, axis);
      }
    }
    start += attribute.itemSize;
  }
  const weights = kept.flatMap(({ attribute, weight }) => new Array<number>(attribute.itemSize).fill(weight));
  const [indices] = simplifier.simplifyWithAttributes(
    Uint32Array.from(index.array), position.array, 3, values, width, weights, null, 0, tolerance, ['ErrorAbsolute']
  );
  return compact(geometry, indices);
}
