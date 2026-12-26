import * as THREE from 'three';
import { LIBRARY_CONFIG } from '../../config/libraryConfig';
import { computeGroundField, type GroundField } from '../../floor/GroundField';
import type { RockGroundSettings } from '../RockRecipe';
import type { GroundHeight } from '../rockScene';
import type { RockCollision } from '../collision';

const CHANNELS = 4;
const IDENTITY = new THREE.Matrix4().elements;

/** What the rock material and the plants know about the ground around a scene. */
export interface GroundContact {
  readonly uniforms: Readonly<Record<string, THREE.IUniform>>;
  /** Metres to the nearest rock, in the scene's own space; 0 beneath one. */
  clearanceAt(x: number, z: number): number;
  dispose(): void;
}

function clearance({ extent, resolution, data }: GroundField, x: number, z: number): number {
  const column = Math.floor(((x + extent) / (2 * extent)) * resolution);
  const row = Math.floor(((z + extent) / (2 * extent)) * resolution);
  return column < 0 || row < 0 || column >= resolution || row >= resolution
    ? Infinity
    : data[(row * resolution + column) * CHANNELS + 3];
}

function fieldAround({ positions, indices }: RockCollision, radius: number, heightAt: GroundHeight): GroundField {
  const { resolution, reach } = LIBRARY_CONFIG.contact;
  return computeGroundField([{ positions, indices, matrix: IDENTITY }], {
    extent: radius * reach, resolution, relief: 0, berm: 0, bermWidth: 1, apronWidth: 0, heightAt
  });
}

/** Metres from places on the ground to the nearest rock, for plants on ground that a host draws itself. */
export function createClearance(rock: RockCollision, radius: number, heightAt: GroundHeight): (x: number, z: number) => number {
  const field = fieldAround(rock, radius, heightAt);
  return (x, z) => clearance(field, x, z);
}

/** Bake the ground around a rock whose origin stands at a point of the world. */
export function createGroundContact(
  rock: RockCollision,
  radius: number,
  map: THREE.Texture,
  settings: RockGroundSettings,
  heightAt: GroundHeight,
  origin: THREE.Vector3
): GroundContact {
  const field = fieldAround(rock, radius, heightAt);
  const { resolution } = field;
  const texels = Uint16Array.from(field.data, (value, index) =>
    THREE.DataUtils.toHalfFloat(index % CHANNELS === 0 ? value + origin.y : value)
  );
  const texture = new THREE.DataTexture(
    texels,
    resolution,
    resolution,
    THREE.RGBAFormat,
    THREE.HalfFloatType
  );
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return {
    uniforms: {
      uFloorField: { value: texture },
      uFloorColor: { value: map },
      uFloorOrigin: { value: new THREE.Vector2(origin.x, origin.z) },
      uFloorExtent: { value: field.extent },
      uFloorTile: { value: settings.tile },
      uFloorBlendHeight: { value: settings.blendHeight },
      uFloorBlendStrength: { value: settings.blendStrength },
      uFloorOcclusion: { value: settings.occlusion },
      uFloorBrightness: { value: settings.brightness }
    },
    clearanceAt: (x, z) => clearance(field, x, z),
    dispose: () => texture.dispose()
  };
}
