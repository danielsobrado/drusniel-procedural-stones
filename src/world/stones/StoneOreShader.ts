import * as THREE from 'three';
import { MINERAL_HABITS, type MaterialLook } from '../../config/materialConfig';
import { OWN_TEXTURE_COMMON, ownTextureDefines, ownTextureUniforms, type OwnSurface } from './StoneOwnTextureShader';
import { patternCode, patternKey, patternUniforms, STONE_PATTERN_COMMON } from './StonePatternShader';
import { ACROSS, EDGE, FAR, PINCH, type VeinShape } from '../../mining/VeinField';

/** Ore in the rock, and the raw inside that fresh faces show. */
export interface StoneOre {
  readonly look: MaterialLook;
  /** Rock around the ore; without one the material is the rock itself. */
  readonly host?: MaterialLook;
  readonly vein?: VeinShape;
  /** How far weather has dulled the ore, relative to its material. */
  readonly tarnish: number;
  /** Images of the host's own over all of this. */
  readonly own?: OwnSurface;
}

export const STONE_ORE_VERTEX_COMMON = `
/**
 * Place of the rock in the vein field, and what the body is: 2 rock, 3 ore through and through. Geometry without it reads 1, no ore.
 * Half of how fresh the face is, from 0 on the weathered skin to 1, is added to that, as a program has room for 16 attributes.
 */
attribute vec4 vein;
varying vec4 vOrePoint;
varying vec3 vOreEye;
varying vec3 vOreNormal;
varying float vOreFresh;
`;

export const STONE_ORE_VERTEX = `
{
  float oreScale = length(modelMatrix[0].xyz);
  vOrePoint = vec4(position * oreScale + vein.xyz, floor(vein.w) - 1.0);
  vOreEye = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz * oreScale - position * oreScale;
  vOreNormal = objectNormal;
  vOreFresh = fract(vein.w) * 2.0;
}
`;

const FIELD = `
/** The field of src/mining/VeinField.ts; change both together. */
float oreDepth(vec3 point, float inner) {
  vec3 p = point / uVeinSize.x;
  vec3 q = p + (vec3(stoneNoise3(p * 0.9 + 3.1), stoneNoise3(p * 0.9 + 17.7), stoneNoise3(p * 0.9 + 41.3)) - 0.5) * uVeinHabit.x;
  float rich = smoothstep(0.78 - 0.66 * uVeinHabit.y, 1.06 - 0.66 * uVeinHabit.y, stoneNoise3(p * 0.55 + 23.0));
  float width = rich * (0.35 + 1.3 * stoneNoise3(p * 2.1 + 57.0)) * mix(uVeinHabit.w, 1.0, inner);
  float reach = ${FAR} * uVeinSize.x;
  float inside = -reach;
  if (uVeinSize.y > 0.0) {
    inside = max(inside, uVeinSize.y * width - ${PINCH} - abs(fract(dot(q, uVeinNormal)) - 0.5) * uVeinSize.x);
    inside = max(inside, uVeinSize.y * ${ACROSS} * width - ${PINCH} - abs(fract(dot(q, uVeinAcross)) - 0.5) * uVeinSize.x);
  }
  if (uVeinSize.z > 0.0) {
    inside = max(inside, uVeinSize.z * width - ${PINCH} - abs(stoneNoise3(q * 1.9 + 71.0) - 0.5) * uVeinSize.x * 0.45);
  }
  if (uVeinSize.w > 0.0) {
    vec3 base = floor(q - 0.5);
    float lumps = (stoneNoise3(p * 6.1 + 5.0) - 0.5) * 0.5;
    for (int corner = 0; corner < 8; corner += 1) {
      vec3 cell = base + vec3(float(corner & 1), float((corner >> 1) & 1), float((corner >> 2) & 1));
      vec3 centre = cell + 0.25 + 0.5 * vec3(stoneHash3(cell + 17.0), stoneHash3(cell + 31.0), stoneHash3(cell + 53.0));
      float radius = uVeinSize.w * width * (0.35 + 0.65 * stoneHash3(cell + 71.0)) * (1.0 + lumps) - ${PINCH};
      inside = max(inside, radius - length(q - centre) * uVeinSize.x);
    }
  }
  float gangue = stoneNoise3(p * 8.3 + 91.0) - 0.32 - 0.6 * uVeinHabit.z;
  return max(-reach, min(inside, -gangue * uVeinSize.x * 0.12));
}
`;

const COMMON = `
varying vec4 vOrePoint;
varying vec3 vOreEye;
varying vec3 vOreNormal;
varying float vOreFresh;
uniform vec3 uOreColors[3];
/** Shares of the second and the dark mineral, grain in metres, roughness. */
uniform vec4 uOreGrain;
/** Metalness, translucency, sparkle and glow. */
uniform vec4 uOreLight;
uniform vec3 uOreSkin;
/** Cover, coat and stain. */
uniform vec3 uOreWeather;
float oreMetal = 0.0;
float oreShine = 0.0;
float oreClear = 0.0;
float orePixel = 0.0;
#ifdef STONE_ORE_HOST
uniform vec3 uHostColors[3];
uniform vec4 uHostGrain;
uniform float uHostSparkle;
uniform vec4 uVeinSize;
uniform vec4 uVeinHabit;
uniform vec3 uVeinNormal;
uniform vec3 uVeinAcross;
${FIELD}
#endif

vec3 oreHash(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}

/** Grains packed in space: distance to the seam with the next one, and three rolls of the grain. */
vec4 oreCells(vec3 point) {
  vec3 base = floor(point - 0.5);
  float near = 9.0;
  float next = 9.0;
  vec3 rolls = vec3(0.0);
  for (int corner = 0; corner < 8; corner += 1) {
    vec3 cell = base + vec3(float(corner & 1), float((corner >> 1) & 1), float((corner >> 2) & 1));
    vec3 roll = oreHash(cell + 13.0);
    float away = length(point - cell - 0.2 - 0.6 * roll);
    if (away < near) {
      next = near;
      near = away;
      rolls = roll.zxy;
    } else if (away < next) {
      next = away;
    }
  }
  return vec4(next - near, rolls);
}

struct OreFace {
  vec3 color;
  vec3 tilt;
  float height;
  float rough;
  float glint;
};

vec3 oreMix(vec3 colors[3], vec4 grain, float roll) {
  return roll < grain.y ? colors[2] : roll < grain.x + grain.y ? colors[1] : colors[0];
}

/** Broken rock: packed grains near by that settle into their mean colour with distance. */
OreFace oreGrains(vec3 point, vec3 colors[3], vec4 grain, float sparkle) {
  float near = 1.0 - smoothstep(0.3, 1.1, orePixel / grain.z);
  float broad = stoneNoise3(point * 3.1 + 7.0) * 0.6 + stoneNoise3(point * 9.7 + 19.0) * 0.4;
  float coarse = stoneNoise3(point / max(grain.z * 5.0, orePixel * 2.0));
  vec3 mean = mix(mix(colors[0], colors[1], grain.x), colors[2], grain.y);
  // Clumps of like minerals still show where single grains no longer do.
  float speck = mix(0.5, stoneNoise3(point * 41.0) * 0.6 + stoneNoise3(point * 83.0 + 3.0) * 0.4, 1.0 - smoothstep(0.008, 0.03, orePixel));
  OreFace face = OreFace(mean * mix(0.8, 1.2, coarse) * mix(0.62, 1.38, speck), vec3(0.0), 0.0, grain.w, 0.0);
  if (near > 0.0) {
    vec4 cell = oreCells(point / grain.z);
    vec4 large = oreCells(point / (grain.z * 2.6) + 31.0);
    vec3 crystal = oreMix(colors, grain, large.y < 0.3 ? large.z : cell.z) * mix(0.82, 1.16, cell.w);
    face.color = mix(face.color, crystal, near);
    face.tilt = (cell.yzw - 0.5) * 0.55 * near;
    face.height = (cell.w - 0.5) * grain.z * 0.12 * near;
    face.glint = step(0.93, cell.y) * near * sparkle;
    face.rough = mix(grain.w, 0.12, face.glint);
  }
  face.color *= mix(0.78, 1.18, smoothstep(0.25, 0.75, broad));
  return face;
}

/** A face of the ore itself, by its habit. */
OreFace oreFace(vec3 point) {
#if STONE_ORE_HABIT == 0
  return oreGrains(point, uOreColors, uOreGrain, uOreLight.z);
#else
  float near = 1.0 - smoothstep(0.3, 1.1, orePixel / uOreGrain.z);
  OreFace face = OreFace(vec3(0.0), vec3(0.0), 0.0, uOreGrain.w, 0.0);
  vec3 bent = point + (vec3(stoneNoise3(point * 7.0), stoneNoise3(point * 7.0 + 9.0), stoneNoise3(point * 7.0 + 21.0)) - 0.5) * uOreGrain.z * 0.8;
  #if STONE_ORE_HABIT == 1
    // Crystals: each a plane of its own, split by thin seams.
    vec4 cell = oreCells(bent / uOreGrain.z);
    vec4 fine = oreCells(bent / (uOreGrain.z * 0.41) + 17.0);
    face.color = mix(oreMix(uOreColors, uOreGrain, cell.z), oreMix(uOreColors, uOreGrain, fine.z), 0.35) * mix(0.72, 1.22, cell.w) * mix(0.9, 1.08, fine.y);
    float seam = 1.0 - smoothstep(0.02, 0.1 + orePixel / uOreGrain.z, cell.x);
    face.color *= 1.0 - seam * 0.45 * near;
    face.tilt = ((cell.yzw - 0.5) * 0.85 + (fine.yzw - 0.5) * 0.3) * near * (1.0 - 0.45 * uOreLight.x);
    face.height = ((cell.w - 0.5) * 0.16 - seam * 0.05) * uOreGrain.z * near;
    face.glint = step(0.8, fine.y) * uOreLight.z * near;
    vec3 mean = mix(mix(uOreColors[0], uOreColors[1], uOreGrain.x), uOreColors[2], uOreGrain.y);
    face.color = mix(mean * mix(0.75, 1.2, stoneNoise3(point / max(uOreGrain.z * 3.0, orePixel * 2.0))), face.color, max(near, 0.25));
  #elif STONE_ORE_HABIT == 2
    // Glass: shells that ripple out from where each flake sprang off.
    vec4 cell = oreCells(bent / uOreGrain.z);
    vec3 origin = point - (cell.yzw - 0.5) * uOreGrain.z * 1.6;
    vec3 spring = fract(origin / uOreGrain.z + 0.5) - 0.5;
    float away = length(spring) + 0.06 * stoneNoise3(point * 14.0);
    float ripple = sin(away * 34.0) * exp(-away * 3.2) * smoothstep(0.16, 0.42, away);
    float flow = stoneNoise3(vec3(bent.x * 2.0, bent.y * 11.0, bent.z * 2.0) / (uOreGrain.z * 5.0));
    face.color = mix(uOreColors[0], uOreColors[1], smoothstep(0.55, 0.8, flow) * min(1.0, uOreGrain.x * 2.0));
    face.color = mix(face.color, uOreColors[2], smoothstep(0.45, 0.2, flow) * min(1.0, uOreGrain.y * 2.0));
    face.tilt = ((cell.yzw - 0.5) * 0.4 + normalize(spring + 1e-4) * ripple * 0.32) * near;
    face.height = ripple * uOreGrain.z * 0.006 * near;
    face.glint = step(0.96, cell.y) * uOreLight.z;
  #else
    // Cubes: square steps at two sizes.
    vec3 frame = vec3(point.x * 0.96 + point.z * 0.28, point.y, point.z * 0.96 - point.x * 0.28) / uOreGrain.z;
    vec3 large = floor(frame);
    vec3 small = floor(frame * 3.0 + 0.5);
    vec3 roll = oreHash(large + 5.0);
    vec3 part = oreHash(small + 41.0);
    float split = step(0.68, roll.y) * (1.0 - smoothstep(0.1, 0.35, orePixel / uOreGrain.z));
    vec3 within = abs(fract(split > 0.5 ? frame * 3.0 + 0.5 : frame) - 0.5);
    vec3 facing = abs(vOreNormal);
    // The edge that lies in the face itself is no seam.
    within = mix(within, vec3(0.0), step(max(facing.yzx, facing.zxy), facing));
    float edge = max(within.x, max(within.y, within.z));
    float line = smoothstep(0.46 - orePixel / uOreGrain.z, 0.5, edge) * near * near;
    float tone = mix(roll.x, part.x, split);
    face.color = oreMix(uOreColors, uOreGrain, mix(roll.z, part.z, split * 0.6)) * mix(0.84, 1.1, tone) * (1.0 - line * 0.16);
    face.tilt = (mix(roll, part, split) - 0.5) * 0.22 * near;
    face.height = (tone * 0.05 - line * 0.015) * uOreGrain.z * near;
    face.glint = step(0.85, part.y) * uOreLight.z * near;
  #endif
  face.rough = mix(uOreGrain.w, 0.06, face.glint);
  return face;
#endif
}

/** Colour from inside a clear body: planes and flaws that shift behind the face as the eye moves. */
vec3 oreInside(vec3 point, vec3 surface) {
#ifdef STONE_ORE_CLEAR
  vec3 eye = normalize(vOreEye);
  vec3 outward = normalize(vOreNormal);
  vec3 ray = refract(-eye, outward, 0.68);
  float thin = pow(1.0 - clamp(dot(eye, outward), 0.0, 1.0), 2.5);
  float light = 0.0;
  float flaw = 0.0;
  for (int layer = 1; layer <= 2; layer += 1) {
    vec3 inner = point + ray * uOreGrain.z * (float(layer) * 1.15 - 0.55);
    vec4 cell = oreCells(inner / (uOreGrain.z * 1.45) + float(layer) * 11.0);
    float dim = 1.0 - 0.35 * float(layer - 1);
    light += (cell.w - 0.35) * dim * 0.8;
    flaw += (1.0 - smoothstep(0.0, 0.05 + orePixel / uOreGrain.z, cell.x)) * step(0.45, cell.y) * dim * 0.5;
    // Specks and bubbles caught in the body.
    vec4 speck = oreCells(inner / (uOreGrain.z * 0.3) + 53.0);
    light -= step(0.9, speck.y) * smoothstep(0.1, 0.4, speck.x) * 0.55 * dim;
  }
  float tone = clamp(0.42 + light * 0.75 + thin * 0.5, 0.0, 1.0);
  vec3 body = mix(uOreColors[2], uOreColors[0], smoothstep(0.0, 0.55, tone));
  body = mix(body, uOreColors[1], smoothstep(0.55, 1.0, tone));
  body = mix(body, uOreColors[1] * 1.15, clamp(flaw, 0.0, 1.0) * 0.55);
  return mix(surface, body, uOreLight.y * 0.85);
#else
  return surface;
#endif
}
`;

/** Where in the shader own images are laid on, or what they gave is used. */
type WornPlace = 'bed' | 'whole' | 'face' | 'done' | 'rock' | 'inside' | 'lit' | 'chips';

/** Code that only some materials need; the others compile without it. */
interface Extras {
  /** Functions that give a face of the ore and of the rock around it. */
  readonly ore: string;
  readonly host: string;
  /** Lays own images of a part over the face at hand, or is empty. */
  readonly wear: (part: 'skin' | 'inside' | 'vein', place: WornPlace) => string;
  readonly patterned: boolean;
  readonly soft: boolean;
}

const skinCode = ({ ore, wear, patterned }: Extras): string => `
orePixel = length(fwidth(vOrePoint.xyz));
if (vOrePoint.w > 0.5 && vOreFresh < 0.995) {
  vec3 point = vOrePoint.xyz;
  float ragged = stoneNoise3(point * 43.0) * 0.6 + stoneNoise3(point * 117.0) * 0.4;
  float share = 1.0;
#ifdef STONE_ORE_HOST${wear('skin', 'bed')}
  if (vOrePoint.w < 1.5) {
    // Weather eats into the edge of a vein unevenly.
    float eaten = stoneNoise3(point * 11.0 + 3.0) * 0.6 + stoneNoise3(point * 27.0 + 8.0) * 0.4 - 0.5;
    float depth = oreDepth(point, 0.0) + (ragged - 0.5) * 0.014 + eaten * uVeinSize.x * 0.045;
    float soft = max(${EDGE}, orePixel * 0.75);
    share = smoothstep(-soft, soft, depth);
    // Weather carries the ore's colour out into the rock, and down it.
    float runs = stoneNoise3(vec3(point.x * 9.0, point.y * 1.1, point.z * 9.0) + 13.0) * 0.6 + stoneNoise3(point * 5.0 + 29.0) * 0.4;
    float halo = exp(min(depth, 0.0) * mix(34.0, 9.0, smoothstep(0.4, 0.75, runs))) * smoothstep(0.28, 0.62, runs) * uOreWeather.z;
    float luma = dot(diffuseColor.rgb, STONE_LUMA);
    diffuseColor.rgb = mix(diffuseColor.rgb, uOreSkin * (0.35 + 1.9 * luma), halo * 0.8);
    float rim = smoothstep(-0.02 - soft, -0.002, depth) * (1.0 - share);
    diffuseColor.rgb *= 1.0 - 0.5 * rim;
    stoneHeight -= rim * 0.004;
    stoneGlow += uOreColors[0] * uOreLight.w * 0.22 * exp(min(depth, 0.0) * 26.0) * (1.0 - share);
  }
#else
  if (vOrePoint.w < 1.5) {
    float bare = stoneNoise3(point * 1.7 + 3.0) * 0.55 + stoneNoise3(point * 6.3 + 7.0) * 0.3 + ragged * 0.15;
    share = smoothstep(0.98 - uOreWeather.y, 1.08 - uOreWeather.y, bare + 0.06) * step(0.001, uOreWeather.y);
  }
#endif
  if (share > 0.001) {
    OreFace face = ${ore}(point);
    vec3 color = oreInside(point, face.color);${wear('vein', 'face')}
    float sheltered = (1.0 - stoneOpen) * 0.5 + (0.5 - stoneRelief) * 0.35;
    float dull = stoneNoise3(point * 5.7 + 61.0) * 0.45 + stoneNoise3(point * 19.0 + 5.0) * 0.3 + ragged * 0.25 + sheltered;
    float tarnish = smoothstep(0.86 - 0.8 * uOreWeather.x, 1.04 - 0.8 * uOreWeather.x, dull + 0.12) * step(0.001, uOreWeather.x);
    color = mix(color, uOreSkin * mix(0.55, 1.3, ragged) * mix(0.45, 1.35, smoothstep(0.25, 0.75, stoneNoise3(point * 3.3 + 37.0) * 0.6 + stoneNoise3(point * 12.0 + 11.0) * 0.4)) * mix(0.85, 1.15, face.color.r), tarnish * ${patterned ? 0.55 : 0.94});${patterned ? '\n    color = mix(color, color * 0.5 + uOreSkin * 0.1, oreMark * tarnish * 0.6);\n    stoneGlow += oreLit * share * (1.0 - tarnish * 0.4);' : ''}
    // The grain of the skin's own scan ties ore and rock together.
    color *= mix(1.0, 0.62 + 0.76 * stoneRelief, 0.6 * (1.0 - uOreLight.y * 0.7));
    diffuseColor.rgb = mix(diffuseColor.rgb, color, share);
    stoneRoughness = mix(stoneRoughness, mix(face.rough + 0.1, 0.86, tarnish), share);
    oreMetal = uOreLight.x * share * (1.0 - tarnish);
    oreShine = share * (1.0 - tarnish * 0.85);
    oreClear = uOreLight.y * share * (1.0 - tarnish * 0.7);
    // Clean faces are smoother than the rock that the scan and the grit were made for.
    float polished = (1.0 - tarnish) * share * (STONE_ORE_HABIT == 0 ? 0.4 : 0.92);
    stoneTilt = mix(stoneTilt * (1.0 - polished), face.tilt * (1.0 - tarnish * 0.6) + stoneTilt * 0.35 * (1.0 - polished), share);
    stoneHeight = stoneHeight * (1.0 - polished) + (face.height + 0.004 + ragged * 0.004 * (1.0 - polished)) * share;
    stoneGlow += color * uOreLight.w * share * (1.0 - tarnish * 0.8) * mix(0.3, 1.1, dot(color, STONE_LUMA));${wear('vein', 'done')}
  }${wear('skin', 'whole')}
}
`;

const freshCode = ({ ore, host, wear, patterned, soft }: Extras): string => `
{
  float covered = 1.0 - max(stoneMossCover, stoneCover);
  oreMetal *= covered;
  oreShine *= covered;
  oreClear *= covered;
  stoneGlow *= covered;
}
if (vOreFresh > 0.005) {
  vec3 point = vOrePoint.xyz;
  float broken = smoothstep(0.3, 0.7, vOreFresh + (stoneNoise3(point * 61.0) - 0.5) * 0.35);
  float share = 1.0;
#ifdef STONE_ORE_HOST
  OreFace rock = ${host};${wear('inside', 'rock')}
  float depth = oreDepth(point, 1.0) + (stoneNoise3(point * 57.0) - 0.5) * 0.008;
  float soft = max(${EDGE} * 0.6, orePixel * 0.75);
  share = vOrePoint.w > 1.5 ? 1.0 : smoothstep(-soft, soft, depth);
  rock.color = mix(rock.color, uOreSkin * (0.5 + dot(rock.color, STONE_LUMA)), exp(min(depth, 0.0) * 45.0) * uOreWeather.z * 0.4);
  rock.color *= 1.0 - 0.35 * smoothstep(-0.012 - soft, 0.0, depth) * (1.0 - share);
  vec3 color = rock.color;
  vec3 tilt = rock.tilt;
  float height = rock.height;
  float rough = rock.rough;
  float shine = 0.4 + 0.6 * rock.glint;
#else
  vec3 color = vec3(0.0);
  vec3 tilt = vec3(0.0);
  float height = 0.0;
  float rough = 0.5;
  float shine = 0.0;
#endif
  float metal = 0.0;
  float clear = 0.0;
  vec3 glow = vec3(0.0);
  if (share > 0.001) {
    OreFace face = ${ore}(point);
    vec3 inside = oreInside(point, face.color);${wear('vein', 'inside')}${wear('inside', 'inside')}
    color = mix(color, inside, share);
    tilt = mix(tilt, face.tilt, share);
    height = mix(height, face.height, share);
    rough = mix(rough, face.rough, share);
    shine = mix(shine, max(0.4, 1.0 - face.rough), share);
    metal = uOreLight.x * share;
    clear = uOreLight.y * share;
    glow = inside * uOreLight.w * share * mix(0.3, 1.1, dot(inside, STONE_LUMA));${patterned ? '\n    glow += oreLit * share;' : ''}${wear('vein', 'lit')}${wear('inside', 'lit')}
  }
  // Chips: flat facets at two sizes, each sprung off at its own angle.
  vec3 torn = point + (vec3(stoneNoise3(point * 5.0), stoneNoise3(point * 5.0 + 7.0), stoneNoise3(point * 5.0 + 15.0)) - 0.5) * 0.1;
  // Crystals, glass and cubes break in their own way instead.
  float grained = STONE_ORE_HABIT == 0 ? 1.0 : 1.0 - share * 0.75;${soft ? '\n  grained *= uOreChips;' : ''}${wear('inside', 'chips')}
  float chipNear = grained * (1.0 - smoothstep(0.01, 0.05, orePixel));
  vec4 slabs = oreCells(torn * vec3(5.0, 7.5, 5.0));
  vec4 chips = oreCells(torn * vec3(17.0, 24.0, 17.0) + 5.0);
  float ridge = (1.0 - smoothstep(0.0, 0.1, slabs.x)) * 0.6 + (1.0 - smoothstep(0.0, 0.14, chips.x)) * 0.25;
  tilt += ((slabs.yzw - 0.5) * 0.5 + (chips.yzw - 0.5) * 0.32) * chipNear;
  color *= 1.0 + (slabs.w - 0.5) * 0.22 * chipNear;
  // Facets run down to a common level at their seams, or a step there would show as a line of dots.
  float slabLevel = (slabs.z - 0.5) * smoothstep(0.0, max(0.12, orePixel * 14.0), slabs.x) + 0.5;
  float chipLevel = (chips.z - 0.5) * smoothstep(0.0, max(0.16, orePixel * 48.0), chips.x) + 0.5;
  float hackle = (slabLevel * 0.6 + chipLevel * 0.2 + ridge * 0.1 + stoneNoise3(torn * 61.0) * 0.12) * chipNear;
  // Water has crept in along flaws and left its colour.
  color *= mix(vec3(1.0), vec3(0.86, 0.72, 0.56), smoothstep(0.56, 0.8, stoneNoise3(torn * 2.3 + 77.0)) * 0.55 * (1.0 - share));
  diffuseColor.rgb = mix(diffuseColor.rgb, color * mix(0.72, 1.0, stoneOpen), broken);
  stoneRoughness = mix(stoneRoughness, rough, broken);
  stoneTilt = mix(stoneTilt, tilt + stoneTilt * 0.4, broken);
  stoneHeight = mix(stoneHeight, height + hackle * 0.012, broken);
  oreMetal = mix(oreMetal, metal, broken);
  oreShine = mix(oreShine, shine, broken);
  oreClear = mix(oreClear, clear, broken);
  stoneGlow = mix(stoneGlow, glow, broken);
}
`;

const isSoft = ({ chips = 1 }: MaterialLook): boolean => chips < 1;

const plainOutside = (code: string): string => `#ifndef STONE_CLAY\n${code}\n#endif\n`;

/** Calls that lay own images over the look, by the place they are made from. */
function wearCalls({ own, host }: StoneOre): Extras['wear'] {
  const parts = own?.images.parts ?? [];
  const call = (part: string, detail: string, names: string): string => `\n    wearOwn(STONE_OWN_${part.toUpperCase()}, point, ${detail}, ${names});`;
  /** Shade of a drawn colour next to the mean of its minerals. */
  const shade = (color: string, name: 'Ore' | 'Host'): string =>
    `dot(${color}, STONE_LUMA) / max(0.01, dot(mix(mix(u${name}Colors[0], u${name}Colors[1], u${name}Grain.x), u${name}Colors[2], u${name}Grain.y), STONE_LUMA))`;
  const overSkin = `\n    float ownMetalSkin = 0.0;\n    vec3 ownGlowSkin = vec3(0.0);${call('skin', '0.55 + 0.9 * stoneRelief', 'diffuseColor.rgb, stoneTilt, stoneHeight, stoneRoughness, ownMetalSkin, ownGlowSkin')}\n    oreMetal = max(oreMetal, ownMetalSkin);\n    oreShine = max(oreShine, ownMetalSkin);\n    stoneGlow += ownGlowSkin;`;
  return (part, place) => {
    // Rock that bears no veins has no such part to dress.
    if (!parts.includes(part) || (part === 'vein' && host === undefined)) {
      return '';
    }
    if (part === 'skin') {
      return place === (host === undefined ? 'whole' : 'bed') ? `\n  if (vOrePoint.w < 1.5) {${overSkin}\n  }` : '';
    }
    // The inside is the rock around the ore, or the material itself where there is no other rock.
    if (part === 'inside' && host !== undefined && (place === 'inside' || place === 'lit')) {
      return '';
    }
    switch (place) {
      case 'face':
        return `\n    float ownMetal = uOreLight.x;\n    vec3 ownGlow = vec3(0.0);${call(part, shade('color', 'Ore'), 'color, face.tilt, face.height, face.rough, ownMetal, ownGlow')}`;
      case 'done':
        return '\n    oreMetal = ownMetal * share * (1.0 - tarnish);\n    stoneGlow += ownGlow * share;';
      case 'rock':
        return `\n  float ownMetal = 0.0;\n  vec3 ownGlow = vec3(0.0);${call(part, shade('rock.color', 'Host'), 'rock.color, rock.tilt, rock.height, rock.rough, ownMetal, ownGlow')}`;
      case 'inside':
        return `\n    float ownOreMetal = uOreLight.x;\n    vec3 ownOreGlow = vec3(0.0);${call(part, shade('inside', 'Ore'), 'inside, face.tilt, face.height, face.rough, ownOreMetal, ownOreGlow')}`;
      case 'lit':
        return '\n    metal = ownOreMetal * share;\n    glow += ownOreGlow * share;';
      default:
        return `\n  grained *= mix(1.0, 0.35 + 0.65 * uOwnHabit[STONE_OWN_${part.toUpperCase()}].y, uOwnHabit[STONE_OWN_${part.toUpperCase()}].x);`;
    }
  };
}

/** Fragment code of a material: what it declares, its weathered skin, and the faces it is broken open on. */
export interface StoneOreCode {
  readonly common: string;
  /** Goes over the rock's own age, under moss, dust and snow. */
  readonly skin: string;
  /** Nothing has grown or settled on fresh faces yet. */
  readonly fresh: string;
}

export function stoneOreCode(ore: StoneOre): StoneOreCode {
  const { look, host, own } = ore;
  const grains = 'oreGrains(point, uHostColors, uHostGrain, uHostSparkle)';
  const drawn = (name: 'Ore' | 'Host', face: string): string => `
OreFace ${name.toLowerCase()}Drawn(vec3 point) {
  OreFace face = ${face};
  draw${name}(point, face);
  return face;
}
`;
  const extras: Extras = {
    ore: look.pattern ? 'oreDrawn' : 'oreFace',
    host: host?.pattern ? 'hostDrawn(point)' : grains,
    wear: wearCalls(ore),
    patterned: look.pattern !== undefined,
    soft: isSoft(look)
  };
  return {
    common: [
      COMMON,
      look.pattern || host?.pattern ? STONE_PATTERN_COMMON : '',
      look.pattern ? patternCode('Ore', look.pattern) + drawn('Ore', 'oreFace(point)') : '',
      host?.pattern ? patternCode('Host', host.pattern) + drawn('Host', grains) : '',
      extras.soft ? 'uniform float uOreChips;\n' : '',
      own ? OWN_TEXTURE_COMMON : ''
    ].join(''),
    skin: plainOutside(skinCode(extras)),
    fresh: plainOutside(freshCode(extras))
  };
}

export const STONE_ORE_METAL = `
metalnessFactor = oreMetal;
`;

/** Give back the reflections that dry stone goes without. */
export const STONE_ORE_SHINE = `
{
  float lost = max(mix(0.25 * (1.0 - stoneMossCover), 1.0, vStoneWet), 0.05);
  float given = mix(1.0, 1.0 / lost, oreShine);
  material.specularColor *= given;
  material.specularColorBlended *= given;
  material.specularF90 = mix(material.specularF90, 1.0, oreShine);
}
`;

/** Sunlight that enters a clear body elsewhere leaves through this face. */
export const STONE_ORE_LIGHT = `
#if NUM_DIR_LIGHTS > 0
if (oreClear > 0.0) {
  vec3 sunward = directionalLights[0].direction;
  float through = pow(clamp(dot(normalize(vViewPosition), -sunward), 0.0, 1.0), 3.0);
  float wrap = clamp(dot(normal, sunward) * 0.5 + 0.5, 0.0, 1.0);
  outgoingLight += diffuseColor.rgb * directionalLights[0].color * RECIPROCAL_PI * oreClear * (0.22 * wrap + 0.9 * through);
}
#endif
`;

export function stoneOreDefines({ look, host, own }: StoneOre): string {
  return [
    '#define STONE_ORE',
    `#define STONE_ORE_HABIT ${MINERAL_HABITS.indexOf(look.habit)}`,
    host ? '#define STONE_ORE_HOST' : '',
    look.clear > 0 ? '#define STONE_ORE_CLEAR' : '',
    look.pattern ? `#define STONE_ORE_PATTERN ${patternKey(look.pattern)}` : '',
    host?.pattern ? `#define STONE_HOST_PATTERN ${patternKey(host.pattern)}` : '',
    isSoft(look) ? '#define STONE_ORE_SOFT' : '',
    ...(own ? ownTextureDefines(own) : [])
  ]
    .filter(Boolean)
    .join('\n');
}

const colorsOf = ({ fresh }: MaterialLook): THREE.Color[] => fresh.map((color) => new THREE.Color(color));
const grainOf = ({ mix: [second, dark], grain, rough }: MaterialLook): number[] => [second, dark, grain, rough];

export function stoneOreUniforms({ look, host, vein, tarnish, own }: StoneOre): Record<string, THREE.IUniform> {
  const { metal, clear, sparkle, glow, cover, coat, stain, skin } = look;
  return {
    uOreColors: { value: colorsOf(look) },
    uOreGrain: { value: grainOf(look) },
    uOreLight: { value: [metal, clear, sparkle, glow] },
    uOreSkin: { value: new THREE.Color(skin) },
    uOreWeather: { value: [Math.min(1, cover * tarnish), coat, stain * tarnish] },
    ...(host && {
      uHostColors: { value: colorsOf(host) },
      uHostGrain: { value: grainOf(host) },
      uHostSparkle: { value: host.sparkle }
    }),
    ...(vein && {
      uVeinSize: { value: [vein.spacing, vein.sheets, vein.web, vein.nodules] },
      uVeinHabit: { value: [vein.wander, vein.amount, vein.richness, vein.exposure] },
      uVeinNormal: { value: vein.normal },
      uVeinAcross: { value: vein.across }
    }),
    ...(look.pattern && patternUniforms('Ore', look.pattern)),
    ...(host?.pattern && patternUniforms('Host', host.pattern)),
    ...(isSoft(look) && { uOreChips: { value: look.chips } }),
    ...(own && ownTextureUniforms(own))
  };
}
