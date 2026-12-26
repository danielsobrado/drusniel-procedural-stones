import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createSprigMesh, SprigList } from '../src/dressing/SprigMesh';
import { treeNodes } from '../src/export/treeNodes';

describe('trees in a model', () => {
  it('stand where they do on stage and share one mesh', () => {
    const list = new SprigList();
    const spots = [[3, 1, -2], [-5, 0.5, 4]] as const;
    for (const [x, y, z] of spots) {
      list.plant(new THREE.Vector3(x, y, z), 8, new THREE.Vector3(0, 1, 0), 1, new THREE.Vector3(0, 0, 1), 0.5, new THREE.Color('#33433a'));
    }
    const cover = new THREE.Group();
    cover.add(createSprigMesh(list, { shape: 'farFir', physical: true, snow: 0.5 }), createSprigMesh(new SprigList(), { shape: 'scrub', physical: true }));
    const nodes = treeNodes(cover, 'camp');
    expect(nodes.length).toBe(2);
    expect(nodes[0].geometry).toBe(nodes[1].geometry);
    expect(nodes.map(({ position }) => position.toArray())).toEqual(spots.map((spot) => [...spot]));
    const box = new THREE.Box3().setFromBufferAttribute(nodes[0].geometry.getAttribute('position') as THREE.BufferAttribute).applyMatrix4(nodes[0].matrix);
    expect(box.max.y - 1).toBeGreaterThan(7);
    expect(nodes[0].matrix.determinant()).toBeGreaterThan(0);
    const { map } = nodes[0].material as THREE.MeshStandardMaterial;
    const pixels = map!.image.data as Uint8Array;
    expect(pixels.some((value, at) => at % 4 === 3 && value === 0)).toBe(true);
    expect(pixels.some((value, at) => at % 4 === 0 && value > 200)).toBe(true);
  });
});
