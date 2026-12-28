import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createRockRecipe } from '../src/library/presets';
import { createRockMaterial, veinAttribute } from '../src/library/three';
import { markFresh, veinKind } from '../src/library/three/StoneGeometryAdapter';
import { STONE_PRESETS } from '../src/stones/presets';

/** What WebGL promises, and all that Direct3D has. A program that asks for more draws nothing. */
const MOST = 16;
/** Attributes that three.js declares itself: place, normal, colour and texture coordinates, which take a place even unread. */
const BUILT_IN = 4;

/** Names of the attributes a vertex shader declares under the defines it starts with. */
function declared(source: string): string[] {
  const defines = new Set(Array.from(source.matchAll(/^\s*#define (\w+)/gm), ([, name]) => name));
  const names: string[] = [];
  const open: boolean[] = [];
  for (const line of source.split('\n').map((text) => text.trim())) {
    const [, word, name] = /^#(ifdef|ifndef|if|else|elif|endif)\b\s*(\w*)/.exec(line) ?? [];
    if (word === 'endif') {
      open.pop();
    } else if (word === 'else') {
      open.push(!open.pop());
    } else if (word === 'ifdef' || word === 'ifndef') {
      open.push(defines.has(name) === (word === 'ifdef'));
    } else if (word === 'if') {
      open.push(true);
    }
    const attribute = /^attribute \w+ (\w+);/.exec(line)?.[1];
    if (attribute !== undefined && !open.includes(false)) {
      names.push(attribute);
    }
  }
  return names;
}

describe('vertex attributes of the rock material', () => {
  it.each(STONE_PRESETS.map(({ id }) => id))('leave room in a program for %s', (id) => {
    const material = createRockMaterial(createRockRecipe(id));
    const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
    material.onBeforeCompile(shader as never, undefined as never);
    const names = declared(shader.vertexShader);
    expect(names.length, names.join()).toBeLessThanOrEqual(MOST - BUILT_IN);
    material.dispose();
  });
});

it('tells fresh faces beside the kind of a body, and leaves its place alone', () => {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('vein', veinAttribute({ origin: [1, 2, 3], solid: true }, 3));
  markFresh(geometry, Float32Array.of(1, 0, 0.5));
  markFresh(geometry, Float32Array.of(0, 1, 0.5));
  expect(Array.from(geometry.getAttribute('vein').array)).toEqual([1, 2, 3, 3, 1, 2, 3, 3.5, 1, 2, 3, 3.25]);
  expect(veinKind(geometry)).toBe(3);
  const bare = new THREE.BufferGeometry();
  expect(veinKind(bare)).toBeUndefined();
  markFresh(bare, Float32Array.of(1));
  expect(Array.from(bare.getAttribute('vein').array)).toEqual([0, 0, 0, 1.5]);
});
