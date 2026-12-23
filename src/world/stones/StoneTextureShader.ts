import type * as THREE from 'three';

/** A scanned surface and how strongly it acts on the palette colour. */
export interface StoneSurfaceTexture {
  readonly color: THREE.Texture;
  readonly normal: THREE.Texture;
  /** Occlusion, roughness and height. */
  readonly arm: THREE.Texture;
  readonly meanLinear: readonly [number, number, number];
  readonly contrast: number;
  readonly strength: number;
  readonly tint: number;
  readonly normalStrength: number;
  /** Repeat period in metres. */
  readonly size: number;
}

/**
 * Projected in body space so a scan stays fixed to a stone that turns, scaled
 * to metres and shifted per body so neighbours show different patches.
 */
export const STONE_TEXTURE_VERTEX = `
vStoneTexturePosition =
  transformed * length(modelMatrix[0].xyz) +
  stoneGrowthSeed * vec3(17.3, 9.1, 23.7);
vStoneTextureNormal = objectNormal;
`;

export const STONE_TEXTURE_FRAGMENT_COMMON = `
uniform sampler2D uStoneTextureColor;
uniform sampler2D uStoneTextureNormal;
uniform sampler2D uStoneTextureArm;
uniform vec3 uStoneTextureMean;
uniform float uStoneTextureContrast;
uniform float uStoneTextureStrength;
uniform float uStoneTextureTint;
uniform float uStoneTextureNormalStrength;
uniform float uStoneTextureScale;
const vec2 STONE_DETAIL_RANGE = vec2(0.3, 2.2);
`;

export const STONE_TEXTURE_COLOR = `
vec3 stoneTextureNormal = normalize(vStoneTextureNormal);
vec3 stoneTextureSign = mix(vec3(-1.0), vec3(1.0), step(0.0, stoneTextureNormal));
vec3 stoneTextureBlend = pow(abs(stoneTextureNormal), vec3(4.0));
stoneTextureBlend /= stoneTextureBlend.x + stoneTextureBlend.y + stoneTextureBlend.z;
vec3 stoneTexturePoint = vStoneTexturePosition * uStoneTextureScale;
vec2 stoneTextureUvX = vec2(-stoneTextureSign.x * stoneTexturePoint.z, stoneTexturePoint.y);
vec2 stoneTextureUvY = vec2(stoneTexturePoint.x, -stoneTextureSign.y * stoneTexturePoint.z);
vec2 stoneTextureUvZ = vec2(stoneTextureSign.z * stoneTexturePoint.x, stoneTexturePoint.y);
vec3 stoneTexel =
  texture2D(uStoneTextureColor, stoneTextureUvX).rgb * stoneTextureBlend.x +
  texture2D(uStoneTextureColor, stoneTextureUvY).rgb * stoneTextureBlend.y +
  texture2D(uStoneTextureColor, stoneTextureUvZ).rgb * stoneTextureBlend.z;
vec3 stoneTextureDetail = mix(
  vec3(dot(stoneTexel, STONE_LUMA) / dot(uStoneTextureMean, STONE_LUMA)),
  stoneTexel / uStoneTextureMean,
  uStoneTextureTint
);
stoneTextureDetail = clamp(
  pow(max(stoneTextureDetail, vec3(1e-4)), vec3(uStoneTextureContrast)),
  STONE_DETAIL_RANGE.x,
  STONE_DETAIL_RANGE.y
);
float stoneTextureFade = 1.0 - smoothstep(
  uStoneGrowthDetailFadeSquared.x,
  uStoneGrowthDetailFadeSquared.y,
  dot(cameraPosition - vStoneWorldPosition, cameraPosition - vStoneWorldPosition)
);
vec3 stoneArm =
  texture2D(uStoneTextureArm, stoneTextureUvX).rgb * stoneTextureBlend.x +
  texture2D(uStoneTextureArm, stoneTextureUvY).rgb * stoneTextureBlend.y +
  texture2D(uStoneTextureArm, stoneTextureUvZ).rgb * stoneTextureBlend.z;
float stoneTextureAmount = uStoneTextureStrength * stoneTextureFade;
diffuseColor.rgb *= mix(vec3(1.0), stoneTextureDetail, stoneTextureAmount);
diffuseColor.rgb *= mix(1.0, stoneArm.r, min(1.0, stoneTextureAmount));
stoneRoughness = mix(stoneRoughness, stoneArm.g, min(1.0, stoneTextureAmount));
stoneRelief = mix(0.5, stoneArm.b, stoneTextureFade);

vec2 stoneSlopeX = texture2D(uStoneTextureNormal, stoneTextureUvX).xy * 2.0 - 1.0;
vec2 stoneSlopeY = texture2D(uStoneTextureNormal, stoneTextureUvY).xy * 2.0 - 1.0;
vec2 stoneSlopeZ = texture2D(uStoneTextureNormal, stoneTextureUvZ).xy * 2.0 - 1.0;
stoneTilt = (
  vec3(0.0, stoneSlopeX.y, -stoneTextureSign.x * stoneSlopeX.x) * stoneTextureBlend.x +
  vec3(stoneSlopeY.x, 0.0, -stoneTextureSign.y * stoneSlopeY.y) * stoneTextureBlend.y +
  vec3(stoneTextureSign.z * stoneSlopeZ.x, stoneSlopeZ.y, 0.0) * stoneTextureBlend.z
) * uStoneTextureNormalStrength * stoneTextureFade;
stoneUp += stoneTilt.y;
`;

export function stoneTextureUniforms(
  surface: StoneSurfaceTexture
): Record<string, THREE.IUniform> {
  return {
    uStoneTextureColor: { value: surface.color },
    uStoneTextureNormal: { value: surface.normal },
    uStoneTextureArm: { value: surface.arm },
    uStoneTextureMean: { value: surface.meanLinear },
    uStoneTextureContrast: { value: surface.contrast },
    uStoneTextureStrength: { value: surface.strength },
    uStoneTextureTint: { value: surface.tint },
    uStoneTextureNormalStrength: { value: surface.normalStrength },
    uStoneTextureScale: { value: 1 / surface.size }
  };
}
