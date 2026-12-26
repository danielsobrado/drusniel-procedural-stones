import * as THREE from 'three';
import type { SprigShape } from '../config/dressingConfig';
import { sprigGeometry } from './SprigGeometry';
import { sprigTexture } from './SprigTexture';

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
  readonly castShadow?: boolean;
  /** Snow lying on boughs, 0 to 1. */
  readonly snow?: number;
  /** Part of a scene rather than ground cover, so that a model of it holds this too. */
  readonly standing?: boolean;
  /** Floor uniforms and the share of colour taken from the ground. */
  readonly ground?: {
    readonly uniforms: Readonly<Record<string, THREE.IUniform>>;
    readonly tint: number;
  };
}

const VERTEX_COMMON = `
attribute float rise;
attribute vec2 sprigUv;
varying vec2 vSprigUv;
varying float vSprigGlow;
varying float vSprigRise;
attribute vec4 sprigRoot;
attribute vec4 sprigNormal;
attribute vec4 sprigDirection;
attribute vec3 sprigColor;
varying vec3 vSprigColor;
#ifdef SPRIG_GROUND
uniform sampler2D uFloorColor;
uniform float uFloorTile;
uniform float uFloorBrightness;
uniform vec4 uFloorTint;
uniform float uSprigTint;
#endif
#ifdef SPRIG_STONE
varying vec3 vSprigPlace;
#endif
`;

const VERTEX_FRAME = `
vec3 sprigUp = sprigNormal.xyz;
vec3 sprigAlong = sprigDirection.xyz;
vec3 sprigAcross = cross(sprigUp, sprigAlong);
vSprigUv = sprigUv;
`;

const VERTEX_NORMAL = `
${VERTEX_FRAME}
#ifdef SPRIG_SOLID
  #ifdef SPRIG_FACED
    vec3 sprigFacing = normalize(normal);
  #else
    vec3 sprigFacing = normalize(position - vec3(0.0, 0.12, 0.0) + 1e-4);
  #endif
  objectNormal = normalize(
    sprigAcross * sprigFacing.x + sprigUp * sprigFacing.y + sprigAlong * sprigFacing.z
  );
#else
  objectNormal = normalize(
    sprigUp * 0.9 + sprigAcross * position.x * 0.9 + sprigAlong * (sprigDirection.w - 0.35) * 0.7
  );
#endif
`;

const VERTEX_PLACE = `
transformed = sprigRoot.xyz + (
  sprigAcross * position.x + sprigUp * position.y + sprigAlong * position.z
) * sprigRoot.w;
`;

const VERTEX_POSITION = `
${VERTEX_PLACE}
vec3 sprigBase = sprigColor;
#ifdef SPRIG_GROUND
  vec3 sprigGround = textureLod(uFloorColor, sprigRoot.xz / uFloorTile, 5.0).rgb * uFloorBrightness;
  sprigGround = mix(sprigGround, dot(sprigGround, vec3(0.2126, 0.7152, 0.0722)) * uFloorTint.rgb, uFloorTint.a);
  sprigBase = mix(sprigBase, sprigGround * (0.75 + sprigDirection.w * 0.6), uSprigTint);
#endif
vSprigRise = rise;
vSprigGlow = rise * rise * sprigNormal.w;
#ifdef SPRIG_STONE
vSprigGlow = 0.0;
vSprigPlace = transformed;
#endif
#if defined(SPRIG_CARD) && !defined(SPRIG_SNOWY)
// Tips yellow and brown at random.
sprigBase = mix(
  sprigBase, sprigBase * vec3(1.5, 1.05, 0.6), rise * smoothstep(0.55, 1.0, fract(sprigDirection.w * 7.31))
);
#endif
vSprigColor = sprigBase * mix(SPRIG_ROOT_SHADE, 1.18, rise) * mix(SPRIG_SHUT_SHADE, 1.0, sprigNormal.w);
`;

const FRAGMENT_NORMAL = `
float faceDirection = 1.0;
vec3 normal = normalize(vNormal);
vec3 nonPerturbedNormal = normal;
`;

const FRAGMENT_COMMON = `
varying vec3 vSprigColor;
varying vec2 vSprigUv;
varying float vSprigGlow;
varying float vSprigRise;
uniform sampler2D uSprigMap;
uniform float uSprigSnow;
#ifdef SPRIG_STONE
varying vec3 vSprigPlace;

float sprigHash(vec3 p) {
  p = fract(p * vec3(0.1031, 0.11369, 0.13787));
  p += dot(p, p.yzx + 19.19);
  return fract((p.x + p.y) * p.z);
}

float sprigNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec2 o = vec2(0.0, 1.0);
  return mix(
    mix(mix(sprigHash(i), sprigHash(i + o.yxx), f.x), mix(sprigHash(i + o.xyx), sprigHash(i + o.yyx), f.x), f.y),
    mix(mix(sprigHash(i + o.xxy), sprigHash(i + o.yxy), f.x), mix(sprigHash(i + o.xyy), sprigHash(i + o.yyy), f.x), f.y),
    f.z
  );
}
#endif
`;

const FRAGMENT_COLOR = `
diffuseColor.rgb = vSprigColor;
#ifdef SPRIG_CARD
  vec4 sprigTexel = texture2D(uSprigMap, vSprigUv);
  #ifdef SPRIG_SNOWY
    diffuseColor.rgb *= sprigTexel.r * 1.28;
    float sprigSnow = smoothstep(0.0, 0.25, sprigTexel.b - 1.0 + uSprigSnow) * step(0.001, uSprigSnow);
    vec3 sprigLying = vec3(0.78, 0.84, 0.92) * mix(0.62, 1.0, sprigTexel.b);
    #ifdef SPRIG_NEAR
      // Boughs above keep the snow by the stem in blue shade.
      float sprigOpen = smoothstep(0.2, 0.9, vSprigRise);
      sprigLying *= mix(vec3(0.3, 0.37, 0.5), vec3(1.0), sprigOpen) * mix(0.55, 1.0, smoothstep(0.55, 0.95, sprigTexel.b));
      diffuseColor.rgb *= mix(0.45, 1.25, sprigOpen);
    #endif
    // Snow lies on top; from below only the shaded needles show.
    diffuseColor.rgb = gl_FrontFacing
      ? mix(diffuseColor.rgb, sprigLying, sprigSnow)
      : diffuseColor.rgb * 0.6;
  #else
  diffuseColor.rgb *= sprigTexel.rgb * 1.28;
  #endif
  diffuseColor.a = sprigTexel.a;
#endif
#ifdef SPRIG_STONE
  // Grain and bedding, so broken pieces match the rock they fell from.
  diffuseColor.rgb *= mix(0.3, 1.6,
    sprigNoise(vSprigPlace * 9.0) * 0.45 + sprigNoise(vSprigPlace * 34.0) * 0.3 +
    sprigNoise(vSprigPlace * vec3(2.0, 26.0, 2.0)) * 0.25);
#endif
`;

/** Leaves are matte; grazing reflections would veil them in grey. */
const FRAGMENT_MATTE = `
material.specularColor = vec3(0.0);
material.specularColorBlended = vec3(0.0);
material.specularF90 = 0.0;
`;

/** Sunlight seeping through thin tips. */
const FRAGMENT_GLOW = `
#if NUM_DIR_LIGHTS > 0
  outgoingLight += diffuseColor.rgb * vec3(1.1, 1.0, 0.45) * directionalLights[0].color * vSprigGlow * 0.035;
#endif
`;

/** Shapes broken from the rock. */
const STONE_SHAPES: ReadonlySet<SprigShape> = new Set(['slab', 'block']);
const CARD_CUTOFF = 0.42;

/** Shadows of cards follow their leaf outline. */
function createDepthMaterial(texture: THREE.Texture | undefined): THREE.Material {
  const material = new THREE.MeshDepthMaterial();
  material.side = THREE.DoubleSide;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSprigMap = { value: texture ?? null };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>${VERTEX_COMMON}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>${VERTEX_FRAME}${VERTEX_PLACE}`);
    if (texture !== undefined) {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>${FRAGMENT_COMMON}`)
        .replace(
          '#include <map_fragment>',
          `if (texture2D(uSprigMap, vSprigUv).a < ${CARD_CUTOFF}) discard;`
        );
    }
  };
  material.customProgramCacheKey = () => `lab-sprig-depth-${texture !== undefined}`;
  return material;
}

function createMaterial({ shape, physical, ground, snow }: SprigStyle): THREE.Material {
  const material = physical
    ? new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0 })
    : new THREE.MeshLambertMaterial();
  const faced = sprigGeometry(shape).normals !== undefined;
  const solid = shape === 'pebble' || faced;
  const texture = sprigTexture(shape);
  material.name = `lab-sprig-${shape}`;
  material.side = solid && texture === undefined ? THREE.FrontSide : THREE.DoubleSide;
  material.defines = {
    ...material.defines,
    SPRIG_ROOT_SHADE: solid ? '0.4' : physical ? '0.1' : '0.45',
    SPRIG_SHUT_SHADE: physical ? '0.16' : '0.55',
    ...(texture && { SPRIG_CARD: '' }),
    ...(solid && { SPRIG_SOLID: '' }),
    ...(faced && { SPRIG_FACED: '' }),
    ...(STONE_SHAPES.has(shape) && { SPRIG_STONE: '' }),
    ...(snow !== undefined && { SPRIG_SNOWY: '' }),
    ...(shape === 'nearFir' && { SPRIG_NEAR: '' }),
    ...(ground && { SPRIG_GROUND: '' })
  };
  if (texture !== undefined) {
    material.alphaTest = CARD_CUTOFF;
    material.alphaToCoverage = true;
  }
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, ground?.uniforms, {
      uSprigTint: { value: ground?.tint ?? 0 },
      uSprigMap: { value: texture ?? null },
      uSprigSnow: { value: snow ?? 0 }
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>${VERTEX_COMMON}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>${VERTEX_NORMAL}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>${VERTEX_POSITION}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>${FRAGMENT_COMMON}`)
      .replace('#include <color_fragment>', FRAGMENT_COLOR)
      .replace(
        '#include <lights_physical_fragment>',
        `#include <lights_physical_fragment>${FRAGMENT_MATTE}`
      )
      .replace('#include <opaque_fragment>', `${FRAGMENT_GLOW}#include <opaque_fragment>`)
      .replace('#include <normal_fragment_begin>', FRAGMENT_NORMAL);
  };
  material.customProgramCacheKey = () => 'lab-sprig-v4';
  return material;
}

/** Draw every planted sprig in one call. */
export function createSprigMesh(list: SprigList, style: SprigStyle): THREE.Mesh {
  const shape = sprigGeometry(style.shape);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([...shape.positions], 3));
  geometry.setAttribute(
    'normal',
    new THREE.Float32BufferAttribute(
      [...(shape.normals ?? new Array<number>(shape.positions.length).fill(0))],
      3
    )
  );
  geometry.setAttribute('rise', new THREE.Float32BufferAttribute([...shape.rises], 1));
  geometry.setAttribute('sprigUv', new THREE.Float32BufferAttribute([...shape.uvs], 2));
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
  mesh.userData.shape = style.shape;
  mesh.userData.snow = style.snow;
  mesh.userData.standing = style.standing;
  mesh.receiveShadow = true;
  if (style.castShadow) {
    mesh.castShadow = true;
    mesh.customDepthMaterial = createDepthMaterial(sprigTexture(style.shape));
  }
  mesh.frustumCulled = false;
  mesh.raycast = () => undefined;
  return mesh;
}
