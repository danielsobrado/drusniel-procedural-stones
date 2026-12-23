import * as THREE from 'three';
import { LIBRARY_CONFIG } from '../../config/libraryConfig';
import type { SurfaceMaps } from '../../stones/TextureSource';

const HASH = [374761393, 668265263, 1274126177] as const;

export interface GeneratedSurface extends SurfaceMaps {
  readonly meanLinear: readonly [number, number, number];
}

function lattice(x: number, y: number, octave: number): number {
  let hash = Math.imul(x, HASH[0]) ^ Math.imul(y, HASH[1]) ^ Math.imul(octave + 1, HASH[2]);
  hash = Math.imul(hash ^ (hash >>> 13), HASH[2]);
  return ((hash ^ (hash >>> 16)) >>> 0) / 0xffffffff;
}

/** Smooth noise that repeats after `cells` lattice steps. */
function tileNoise(u: number, v: number, cells: number, octave: number): number {
  const [x, y] = [u * cells, v * cells];
  const [column, row] = [Math.floor(x), Math.floor(y)];
  const ease = (t: number): number => t * t * (3 - 2 * t);
  const [s, t] = [ease(x - column), ease(y - row)];
  const at = (dx: number, dy: number): number =>
    lattice((column + dx) % cells, (row + dy) % cells, octave);
  return (
    (at(0, 0) * (1 - s) + at(1, 0) * s) * (1 - t) + (at(0, 1) * (1 - s) + at(1, 1) * s) * t
  );
}

/** Ridged relief of a weathered face, from 0 to 1, repeating at the edges. */
function reliefMap(resolution: number): Float32Array {
  const { cells, gain } = LIBRARY_CONFIG.generatedSurface;
  const heights = new Float32Array(resolution * resolution);
  const total = cells.reduce((sum, _, octave) => sum + gain ** octave, 0);
  for (let index = 0; index < heights.length; index += 1) {
    const u = (index % resolution) / resolution;
    const v = Math.floor(index / resolution) / resolution;
    heights[index] =
      cells.reduce((sum, count, octave) => {
        const noise = tileNoise(u, v, count, octave);
        const shaped = octave % 2 === 0 ? noise : 1 - Math.abs(noise * 2 - 1);
        return sum + shaped * gain ** octave;
      }, 0) / total;
  }
  return heights;
}

function createMap(name: string, data: Uint8Array, resolution: number): THREE.DataTexture {
  const texture = new THREE.DataTexture(data, resolution, resolution);
  texture.name = `generated-rock-${name}`;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

/** A plain rock surface made in code, standing in for a scan the host does not supply. */
export function createGeneratedSurface(): GeneratedSurface {
  const { resolution, relief, base, range } = LIBRARY_CONFIG.generatedSurface;
  const heights = reliefMap(resolution);
  const [color, normal, arm] = [0, 1, 2].map(() => new Uint8Array(heights.length * 4).fill(255));
  const at = (x: number, y: number): number =>
    heights[((y + resolution) % resolution) * resolution + ((x + resolution) % resolution)];
  let sum = 0;
  for (let index = 0; index < heights.length; index += 1) {
    const x = index % resolution;
    const y = Math.floor(index / resolution);
    const height = heights[index];
    const shade = base + (height - 0.5) * 2 * range;
    sum += shade;
    const slope = new THREE.Vector3(
      (at(x - 1, y) - at(x + 1, y)) * relief,
      (at(x, y - 1) - at(x, y + 1)) * relief,
      1
    ).normalize();
    const offset = index * 4;
    color.fill(Math.round(shade * 255), offset, offset + 3);
    normal.set([slope.x, slope.y, slope.z].map((value) => Math.round((value * 0.5 + 0.5) * 255)), offset);
    arm.set([0.72 + height * 0.28, 0.95 - height * 0.12, height].map((value) => Math.round(value * 255)), offset);
  }
  const mean = sum / heights.length;
  return {
    color: createMap('color', color, resolution),
    normal: createMap('normal', normal, resolution),
    arm: createMap('arm', arm, resolution),
    meanLinear: [mean, mean, mean]
  };
}
