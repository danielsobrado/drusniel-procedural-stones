import * as THREE from 'three';
import type { SprigShape } from '../config/dressingConfig';
import { sprigGeometry } from './SprigGeometry';

/** Marks scenery that is not part of the stone, so exports leave it out. */
export const DRESSING_NAME = 'lab-dressing';

const ROOT_FLOATS = 4;

/** Growing list of planted sprigs, ready to upload as instance attributes. */
export class SprigList {
  /** Root position and size. */
  public readonly roots: number[] = [];
  /** Surface normal and how open the spot is to the sky. */
  public readonly normals: number[] = [];
  /** Growing direction along the surface and a random share. */
  public readonly directions: number[] = [];
  public readonly colors: number[] = [];

  public get count(): number {
    return this.roots.length / ROOT_FLOATS;
  }

  public plant(
    root: THREE.Vector3,
    size: number,
    normal: THREE.Vector3,
    open: number,
    direction: THREE.Vector3,
    roll: number,
    color: THREE.Color
  ): void {
    this.roots.push(root.x, root.y, root.z, size);
    this.normals.push(normal.x, normal.y, normal.z, open);
    this.directions.push(direction.x, direction.y, direction.z, roll);
    this.colors.push(color.r, color.g, color.b);
  }
}

export interface SprigStyle {
  readonly shape: SprigShape;
  /** Lit by roughness and the sky map, or as plain matte colour. */
  readonly physical: boolean;
  /** Floor uniforms and the share of colour taken from the ground. */
  readonly ground?: {
    readonly uniforms: Readonly<Record<string, THREE.IUniform>>;
    readonly tint: number;
  };
}

const VERTEX_COMMON = `
attribute float rise;
attribute vec4 sprigRoot;
attribute vec4 sprigNormal;
attribute vec4 sprigDirection;
attribute vec3 sprigColor;
varying vec3 vSprigColor;
#ifdef SPRIG_GROUND
uniform sampler2D uFloorColor;
uniform float uFloorTile;
uniform float uFloorBrightness;
uniform float uSprigTint;
#endif
`;

const VERTEX_NORMAL = `
vec3 sprigUp = sprigNormal.xyz;
vec3 sprigAlong = sprigDirection.xyz;
vec3 sprigAcross = cross(sprigUp, sprigAlong);
#ifdef SPRIG_SOLID
  vec3 sprigFacing = normalize(position - vec3(0.0, SPRIG_CENTRE, 0.0) + 1e-4);
  objectNormal = normalize(
    sprigAcross * sprigFacing.x + sprigUp * sprigFacing.y + sprigAlong * sprigFacing.z
  );
#else
  objectNormal = normalize(
    sprigUp * 0.9 + sprigAcross * position.x * 0.9 + sprigAlong * (sprigDirection.w - 0.35) * 0.7
  );
#endif
`;

const VERTEX_POSITION = `
transformed = sprigRoot.xyz + (
  sprigAcross * position.x + sprigUp * position.y + sprigAlong * position.z
) * sprigRoot.w;
vec3 sprigBase = sprigColor;
#ifdef SPRIG_GROUND
  vec3 sprigGround = textureLod(uFloorColor, sprigRoot.xz / uFloorTile, 5.0).rgb * uFloorBrightness;
  sprigBase = mix(sprigBase, sprigGround * (0.75 + sprigDirection.w * 0.6), uSprigTint);
#endif
vSprigColor = sprigBase * mix(SPRIG_ROOT_SHADE, 1.18, rise) * mix(0.4, 1.0, sprigNormal.w);
`;

const FRAGMENT_NORMAL = `
float faceDirection = 1.0;
vec3 normal = normalize(vNormal);
vec3 nonPerturbedNormal = normal;
`;

/** Shapes lit as rounded bodies, by the height of their middle. */
const SOLID_CENTRES: Partial<Record<SprigShape, string>> = {
  pebble: '0.12',
  bush: '0.35',
  trunk: 'position.y'
};

function createMaterial({ shape, physical, ground }: SprigStyle): THREE.Material {
  const material = physical
    ? new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0 })
    : new THREE.MeshLambertMaterial();
  const centre = SOLID_CENTRES[shape];
  const solid = centre !== undefined;
  material.name = `lab-sprig-${shape}`;
  material.side = shape === 'pebble' ? THREE.FrontSide : THREE.DoubleSide;
  material.defines = {
    ...material.defines,
    SPRIG_ROOT_SHADE: solid ? '0.4' : '0.16',
    ...(solid && { SPRIG_SOLID: '', SPRIG_CENTRE: centre }),
    ...(ground && { SPRIG_GROUND: '' })
  };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, ground?.uniforms, { uSprigTint: { value: ground?.tint ?? 0 } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>${VERTEX_COMMON}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>${VERTEX_NORMAL}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>${VERTEX_POSITION}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSprigColor;')
      .replace('#include <color_fragment>', 'diffuseColor.rgb = vSprigColor;')
      .replace('#include <normal_fragment_begin>', FRAGMENT_NORMAL);
  };
  material.customProgramCacheKey = () => 'lab-sprig-v1';
  return material;
}

/** Draw every planted sprig in one call. */
export function createSprigMesh(list: SprigList, style: SprigStyle): THREE.Mesh {
  const shape = sprigGeometry(style.shape);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([...shape.positions], 3));
  geometry.setAttribute(
    'normal',
    new THREE.Float32BufferAttribute(new Array<number>(shape.positions.length).fill(0), 3)
  );
  geometry.setAttribute('rise', new THREE.Float32BufferAttribute([...shape.rises], 1));
  geometry.setIndex([...shape.indices]);
  const instanced = (values: number[], size: number): THREE.InstancedBufferAttribute =>
    new THREE.InstancedBufferAttribute(new Float32Array(values), size);
  geometry.setAttribute('sprigRoot', instanced(list.roots, ROOT_FLOATS));
  geometry.setAttribute('sprigNormal', instanced(list.normals, 4));
  geometry.setAttribute('sprigDirection', instanced(list.directions, 4));
  geometry.setAttribute('sprigColor', instanced(list.colors, 3));
  geometry.instanceCount = list.count;
  const mesh = new THREE.Mesh(geometry, createMaterial(style));
  mesh.name = DRESSING_NAME;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.raycast = () => undefined;
  return mesh;
}
