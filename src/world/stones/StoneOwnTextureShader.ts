import * as THREE from 'three';
import { type PartTextures, type TexturedPart } from '../../config/materialConfig';

/** Images of a material brought to one size, a layer for each part that wears some. */
export interface OwnImages {
  readonly parts: readonly TexturedPart[];
  /** Colour, with height in alpha. */
  readonly color: THREE.DataArrayTexture;
  /** Normal in red and green, roughness, occlusion. */
  readonly relief: THREE.DataArrayTexture;
  /** Glow, with metalness in alpha; only for images that have either. */
  readonly light?: THREE.DataArrayTexture;
  /** By layer: mean colour, width over height, and whether colour, normal, roughness and metalness are there. */
  readonly means: readonly THREE.Vector3[];
  readonly aspects: number[];
  readonly present: readonly THREE.Vector4[];
}

/** A material's own images and how each part wears them. */
export interface OwnSurface {
  readonly images: OwnImages;
  readonly settings: Readonly<Partial<Record<TexturedPart, PartTextures>>>;
  /** Project from the nearest side alone, for parts that allow it. */
  readonly plain: boolean;
}

const RADIAN = Math.PI / 180;
const layersOf = ({ images, settings }: OwnSurface): PartTextures[] => images.parts.map((part) => settings[part] as PartTextures);
const isSingle = (own: OwnSurface): boolean => own.plain && layersOf(own).every(({ projections }) => projections < 2);

export function ownTextureDefines(own: OwnSurface): string[] {
  return [
    `#define STONE_OWN ${own.images.parts.length}`,
    ...own.images.parts.map((part, layer) => `#define STONE_OWN_${part.toUpperCase()} ${layer}`),
    own.images.light ? '#define STONE_OWN_LIGHT' : '',
    isSingle(own) ? '#define STONE_OWN_SINGLE' : ''
  ];
}

export const OWN_TEXTURE_COMMON = `
uniform sampler2DArray uOwnColor;
uniform sampler2DArray uOwnRelief;
#ifdef STONE_OWN_LIGHT
uniform sampler2DArray uOwnLight;
#endif
/** One over the size, width over height, cosine and sine of the turn. */
uniform vec4 uOwnPlace[STONE_OWN];
/** Tint with brightness, and contrast. */
uniform vec4 uOwnTint[STONE_OWN];
/** Share, blend, strength of the normal and depth of the height. */
uniform vec4 uOwnHabit[STONE_OWN];
uniform vec3 uOwnMean[STONE_OWN];
uniform vec4 uOwnPresent[STONE_OWN];
/** Glow, and the sign of green in the normal. */
uniform vec2 uOwnMore[STONE_OWN];

vec4 ownSample(sampler2DArray map, int layer, vec2 uvs[3], vec3 share, vec4 grads[3]) {
#ifdef STONE_OWN_SINGLE
  int side = share.x > 0.5 ? 0 : share.y > 0.5 ? 1 : 2;
  return textureGrad(map, vec3(uvs[side], float(layer)), grads[side].xy, grads[side].zw);
#else
  vec4 sum = vec4(0.0);
  for (int side = 0; side < 3; side += 1) {
    if (share[side] > 0.004) {
      sum += textureGrad(map, vec3(uvs[side], float(layer)), grads[side].xy, grads[side].zw) * share[side];
    }
  }
  return sum;
#endif
}

/** Lay the images of a layer over a face. \`detail\` is the drawn look's own shade, about 1. */
void wearOwn(int layer, vec3 point, float detail, inout vec3 color, inout vec3 tilt, inout float height, inout float rough, inout float metal, inout vec3 glow) {
  vec4 place = uOwnPlace[layer];
  vec4 habit = uOwnHabit[layer];
  vec4 present = uOwnPresent[layer];
  vec3 facing = normalize(vOreNormal);
  vec3 side = mix(vec3(-1.0), vec3(1.0), step(0.0, facing));
  vec3 share = pow(abs(facing), vec3(6.0));
#ifdef STONE_OWN_SINGLE
  vec3 size = abs(facing);
  share = size.x >= size.y && size.x >= size.z ? vec3(1.0, 0.0, 0.0) : size.y >= size.z ? vec3(0.0, 1.0, 0.0) : vec3(0.0, 0.0, 1.0);
#endif
  share /= share.x + share.y + share.z;
  vec3 at = point * place.x;
  vec2 flat3[3];
  flat3[0] = vec2(-side.x * at.z, at.y);
  flat3[1] = vec2(at.x, -side.y * at.z);
  flat3[2] = vec2(side.z * at.x, at.y);
  mat2 turn = mat2(place.z, -place.w, place.w, place.z);
  vec3 across = dFdx(at);
  vec3 down = dFdy(at);
  vec4 grads[3];
  grads[0] = vec4(-side.x * across.z, across.y, -side.x * down.z, down.y);
  grads[1] = vec4(across.x, -side.y * across.z, down.x, -side.y * down.z);
  grads[2] = vec4(side.z * across.x, across.y, side.z * down.x, down.y);
  for (int axis = 0; axis < 3; axis += 1) {
    flat3[axis] = turn * flat3[axis] * vec2(1.0, place.y);
    grads[axis] = vec4(turn * grads[axis].xy * vec2(1.0, place.y), turn * grads[axis].zw * vec2(1.0, place.y));
  }
  vec4 texel = ownSample(uOwnColor, layer, flat3, share, grads);
  float amount = habit.x;
  vec3 worn = max(vec3(0.0), (texel.rgb - uOwnMean[layer]) * uOwnTint[layer].w + uOwnMean[layer]) * uOwnTint[layer].rgb;
  worn *= mix(1.0, clamp(detail, 0.35, 1.9), habit.y);
  float shown = amount * present.x;
  color = mix(color, worn, shown);
  vec3 slope = vec3(0.0);
  vec4 relief = vec4(0.0);
  for (int axis = 0; axis < 3; axis += 1) {
    if (share[axis] > 0.004) {
      vec4 found = textureGrad(uOwnRelief, vec3(flat3[axis], float(layer)), grads[axis].xy, grads[axis].zw);
      relief += found * share[axis];
      vec2 lean = (found.xy * 2.0 - 1.0) * vec2(1.0, uOwnMore[layer].y);
      lean = lean * turn;
      slope += share[axis] * (axis == 0 ? vec3(0.0, lean.y, -side.x * lean.x) : axis == 1 ? vec3(lean.x, 0.0, -side.y * lean.y) : vec3(side.z * lean.x, lean.y, 0.0));
    }
  }
  tilt = mix(tilt, tilt * habit.y + slope * habit.z * present.y, amount);
  color *= mix(1.0, relief.w, amount);
  rough = mix(rough, relief.z, amount * present.z);
  height = mix(height, height * habit.y + (texel.a - 0.5) * habit.w, amount);
#ifdef STONE_OWN_LIGHT
  vec4 light = ownSample(uOwnLight, layer, flat3, share, grads);
  metal = mix(metal, light.a, amount * present.w);
  glow += light.rgb * uOwnMore[layer].x * amount;
#endif
}
`;

export function ownTextureUniforms(own: OwnSurface): Record<string, THREE.IUniform> {
  const { images } = own;
  const layers = layersOf(own);
  return {
    uOwnColor: { value: images.color },
    uOwnRelief: { value: images.relief },
    ...(images.light && { uOwnLight: { value: images.light } }),
    uOwnPlace: {
      value: layers.map(({ size, turn }, layer) => new THREE.Vector4(1 / size, images.aspects[layer], Math.cos(turn * RADIAN), Math.sin(turn * RADIAN)))
    },
    uOwnTint: {
      value: layers.map(({ tint, brightness, contrast }) => {
        const { r, g, b } = new THREE.Color(tint).multiplyScalar(brightness);
        return new THREE.Vector4(r, g, b, contrast);
      })
    },
    uOwnHabit: { value: layers.map(({ share, blend, normal, height }) => new THREE.Vector4(share, blend, normal, height)) },
    uOwnMean: { value: images.means },
    uOwnPresent: { value: images.present },
    uOwnMore: { value: layers.map(({ glow, flipNormal }) => new THREE.Vector2(glow, flipNormal ? -1 : 1)) }
  };
}

