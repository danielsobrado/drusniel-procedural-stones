import type * as THREE from 'three';
import { DRESSING_CONFIG } from '../../config/dressingConfig';
import { STONE_MOSS_FIELD, type StoneMossGrowth } from './StoneMossField';
import { STONE_SHEETS_COMMON, type StoneSheeting } from './StoneSheeting';

/** Age written on the rock itself: stains, rust, drips, crust and cavities. */
export interface StonePatina {
  readonly stain: number;
  readonly iron: number;
  readonly streaks: number;
  readonly crust: number;
  readonly cavity: number;
  /** Broad areas of pale lichen sheets, dark water stains and clean rock. */
  readonly zones: number;
  /** Crystals and pits, kept sharp at every distance. */
  readonly grit: number;
  /** Hairline cracks at two sizes. */
  readonly cracks: number;
  /** Size of the broadest stains, relative to two metres. */
  readonly scale: number;
}

export interface StoneMossColors {
  readonly deep: THREE.Color;
  readonly mid: THREE.Color;
  readonly fresh: THREE.Color;
  readonly dry: THREE.Color;
}

/** A moss carpet with height, and lichen rosettes. */
export interface StoneCarpet extends StoneMossGrowth {
  readonly thickness: number;
  /** Frond size, larger in drawn looks. */
  readonly frondScale: number;
  readonly mossColors: StoneMossColors;
  readonly lichen: number;
  readonly rosetteSize: number;
  readonly lichenColors: readonly THREE.Color[];
}

export const STONE_PATINA_COMMON = `
varying float vStoneOcclusion;
#define MOSS_CUSHION ${DRESSING_CONFIG.moss.cushionSize.toFixed(4)}
/** Light left in the gaps between fronds; drawn looks keep them soft. */
#ifdef STONE_PHYSICAL
  #define MOSS_GAP_SHADE 0.42
  #define MOSS_RELIEF 0.25
  #define MOSS_HALO 0.55
#else
  #define MOSS_GAP_SHADE 0.8
  #define MOSS_RELIEF 0.04
  #define MOSS_HALO 0.12
#endif
/** Surface height in metres; the normal follows its slope. */
float stoneHeight = 0.0;
float stoneOpen = 1.0;
float stonePixel = 0.0;
float stoneMossCover = 0.0;

/** Worn-back step below a sheet joint. */
float stoneLedge = 0.0;
#ifdef STONE_SHEETS
${STONE_SHEETS_COMMON}
#endif

#ifdef STONE_PATINA
uniform vec4 uStonePatina;
uniform vec4 uStonePatinaCavity;
uniform float uStoneZones;

/** Grain a few pixels wide whatever the distance, blended between octaves. */
float stoneGrit(vec3 point) {
  float level = max(log2(max(stonePixel, 1e-5) * 1.3), -8.5);
  float frequency = exp2(-floor(level));
  float fine = stoneNoise3(point * frequency);
  float middle = stoneNoise3(point * frequency * 0.5 + 7.0);
  float broad = stoneNoise3(point * frequency * 0.25 + 13.0);
  float share = fract(level);
  return mix(fine * 0.55 + middle * 0.45, middle * 0.55 + broad * 0.45, share);
}

/** Thin broken lines, longer than high; 1 in the crack. */
float stoneHairline(vec3 point, float scale) {
  vec3 p = point * scale * vec3(0.32, 2.1, 0.32);
  float bend = stoneNoise3(p * 2.1 + 5.0) * 0.55;
  float ridge = abs(stoneNoise3(p + bend) - 0.5);
  float width = 0.018 + stonePixel * scale * 0.9;
  float broken = smoothstep(0.45, 0.62, stoneNoise3(p * 0.7 + 31.0));
  return (1.0 - smoothstep(width * 0.4, width, ridge)) * broken *
    (1.0 - smoothstep(0.12, 0.4, stonePixel * scale));
}
#endif
float stoneGrain0 = 0.5;
#ifdef STONE_CARPET
uniform vec4 uStoneMossGrowth;
uniform vec2 uStoneMossHabit;
uniform vec3 uStoneMossDeep;
uniform vec3 uStoneMossMid;
uniform vec3 uStoneMossFresh;
uniform vec2 uStoneLichen;
uniform vec3 uStoneLichenColors[4];
${STONE_MOSS_FIELD}

vec3 stoneHash33(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}

/**
 * Discs of growth cut from spheres scattered in space, so they never show a
 * projection seam. Returns distance over radius, a colour roll and coverage.
 */
vec3 stoneRosettes(vec3 point, float density, float lobes) {
  vec3 base = floor(point - 0.5);
  vec3 best = vec3(9.0, 0.0, 0.0);
  for (int index = 0; index < 8; index += 1) {
    vec3 cell = base + vec3(
      float(index & 1), float((index >> 1) & 1), float((index >> 2) & 1)
    );
    vec3 roll = stoneHash33(cell + 17.0);
    if (roll.x > density) continue;
    vec3 centre = cell + 0.5 + (roll.yzx - 0.5) * 0.95;
    float radius = mix(0.16, 0.5, roll.z * roll.z);
    float reach = length(point - centre) / radius + lobes;
    if (reach < best.x) best = vec3(reach, fract(roll.y * 7.31 + roll.z * 3.7), radius);
  }
  return best;
}
#endif
`;

/** Shared inputs of every layer below. */
export const STONE_PATINA_SETUP = `
stoneOpen = 1.0 - clamp(vStoneOcclusion, 0.0, 1.0);
stonePixel = length(fwidth(vStoneTexturePosition));
`;

export const STONE_PATINA_COLOR = `
#ifdef STONE_SHEETS
{
  vec3 sheetPoint = vStoneTexturePosition - vStoneGrowthSeed * vec3(17.3, 9.1, 23.7);
  vec4 sheet = stoneSheets(sheetPoint, uStoneSheets);
  float sheetPixel = stonePixel / uStoneSheets.x;
  // Lines keep a width of one or two pixels far away and fade in strength instead.
  float sheetWidth = max(0.05, sheetPixel * 1.1);
  float sheetRough = 0.6 + 0.8 * stoneNoise3(sheetPoint * 4.3);
  sheetWidth *= sheetRough;
  // Fallen blocks have left their bed; a negative bedding marks them.
  float sheetBed = step(-0.5, vStoneBedding);
  float sheetLine = (1.0 - smoothstep(sheetWidth * 0.3, sheetWidth * 1.3, sheet.w)) * sheetBed *
    smoothstep(0.25, 0.6, stoneNoise3(sheetPoint * vec3(0.9, 2.0, 0.9) + 5.0));
  float sheetShade = (1.0 - smoothstep(0.0, 0.3, sheet.y)) * sheet.z * sheetBed;
  stoneLedge = clamp(sheet.x * 1.3, 0.0, 1.0) * sheetBed;
  diffuseColor.rgb *= mix(1.0, 0.3, sheetLine) * mix(1.0, 0.8, sheetShade);
  stoneOpen *= 1.0 - sheetLine * 0.7;
  stoneHeight -= sheetLine * 0.02;
}
#endif
#ifdef STONE_PATINA
{
  vec3 stainPoint = vStoneTexturePosition * uStonePatinaCavity.y;
  float stainSteep = 1.0 - abs(stoneUp);
  float stainBroad = stoneNoise3(stainPoint * 0.5) * 0.6 + stoneNoise3(stainPoint * 1.7 + 5.0) * 0.4;
  float stainFine = stoneNoise3(stainPoint * 6.1 + 11.0);
  stoneGrain0 = stoneGrit(vStoneTexturePosition);
  float grit = (stoneGrain0 - 0.5) * uStonePatinaCavity.z;
  float stainMix = stainBroad * 0.75 + stainFine * 0.25 + grit * 0.3;

  vec3 stainTone = mix(vec3(0.44, 0.41, 0.38), vec3(1.3, 1.25, 1.14), smoothstep(0.28, 0.72, stainMix));
  diffuseColor.rgb *= mix(vec3(1.0), stainTone, uStonePatina.x);

  diffuseColor.rgb *= clamp(1.0 + grit * 1.9, 0.3, 1.7);
  float pits = smoothstep(0.16, 0.3, -grit);
  diffuseColor.rgb *= 1.0 - pits * 0.35;
  stoneHeight += grit * clamp(stonePixel * 1.1, 0.0004, 0.01);
  stoneRoughness = mix(stoneRoughness, 0.96, uStonePatinaCavity.z);
  if (uStonePatinaCavity.w > 0.0) {
    float hairline = max(
      stoneHairline(vStoneTexturePosition, 1.6 * uStonePatinaCavity.y),
      stoneHairline(vStoneTexturePosition + 9.0, 3.9 * uStonePatinaCavity.y) * 0.8
    ) * uStonePatinaCavity.w;
    diffuseColor.rgb *= 1.0 - hairline * 0.8;
    stoneHeight -= hairline * 0.004;
  }

  if (uStoneZones > 0.0) {
    vec3 zonePoint = vStoneTexturePosition * vec3(1.0, 0.75, 1.0) * uStonePatinaCavity.y;
    float zoneEdge = (stainFine - 0.5) * 0.12 + (stoneNoise3(zonePoint * 14.0) - 0.5) * 0.14 + grit * 0.16;
    float zoneLichen = smoothstep(0.5, 0.66,
      stoneNoise3(zonePoint * 0.62 + 83.0) * 0.6 + stoneNoise3(zonePoint * 2.1 + 61.0) * 0.4 + zoneEdge);
    float zoneWater = smoothstep(0.52, 0.76,
      stoneNoise3(vec3(zonePoint.x * 0.9, zonePoint.y * 0.28, zonePoint.z * 0.9) + 29.0) * 0.7 +
      stoneNoise3(vec3(zonePoint.x * 3.7, zonePoint.y * 0.7, zonePoint.z * 3.7) + 7.0) * 0.3 +
      zoneEdge * 0.7 + stoneLedge * 0.08);
    float zoneLuma = dot(diffuseColor.rgb, STONE_LUMA);
    diffuseColor.rgb = mix(
      diffuseColor.rgb, vec3(0.93, 0.98, 0.9) * (zoneLuma * 0.6 + 0.2), zoneLichen * uStoneZones * 0.6
    );
    diffuseColor.rgb *= mix(vec3(1.0), vec3(0.46, 0.46, 0.46), zoneWater * (1.0 - zoneLichen * 0.6) * uStoneZones);
  }

  float rust = smoothstep(0.52, 0.74, stoneNoise3(stainPoint * 0.9 + 31.0) * 0.65 + stainFine * 0.35);
  diffuseColor.rgb *= mix(vec3(1.0), vec3(1.16, 0.78, 0.5), rust * uStonePatina.y);

  float crust = smoothstep(
    0.0, 0.1,
    stoneNoise3(stainPoint * 1.3 + 53.0) * 0.55 + stainFine * 0.25 +
      stoneNoise3(stainPoint * 17.0) * 0.2 - 0.74 + uStonePatina.w * 0.3 + max(stoneUp, 0.0) * 0.06 + grit * 0.35
  ) * step(0.001, uStonePatina.w);
  float crustLuma = dot(diffuseColor.rgb, STONE_LUMA);
  diffuseColor.rgb = mix(
    diffuseColor.rgb,
    vec3(0.88, 0.94, 0.83) * (crustLuma * 0.75 + 0.13),
    crust * 0.62
  );
  stoneHeight += crust * 0.0015;

  float dripPath = stoneNoise3(vec3(stainPoint.x * 5.3, stainPoint.y * 0.45, stainPoint.z * 5.3));
  float dripFine = stoneNoise3(vec3(stainPoint.x * 17.0, stainPoint.y * 0.9, stainPoint.z * 17.0));
  float drip = smoothstep(0.5, 0.8, dripPath * 0.68 + dripFine * 0.32 + (stainBroad - 0.5) * 0.7 + grit * 0.4);
  drip *= smoothstep(0.35, 0.8, stainSteep) * uStonePatina.z;
  diffuseColor.rgb *= mix(vec3(1.0), vec3(0.3, 0.29, 0.28), drip);

  float hollow = smoothstep(0.5, 0.12, stoneRelief);
  float shade = clamp((1.0 - stoneOpen) * 0.85 + hollow * 0.4, 0.0, 1.0) * uStonePatinaCavity.x;
  diffuseColor.rgb *= mix(vec3(1.0), vec3(0.36, 0.33, 0.3), min(shade, 0.95));
}
#endif
`;

export const STONE_CARPET_COLOR = `
#ifdef STONE_CARPET
if (uStoneLichen.x > 0.0) {
  vec3 lichenPoint = vStoneTexturePosition / uStoneLichen.y;
  float lichenSharp = 1.0 - smoothstep(0.12, 0.5, stonePixel / uStoneLichen.y);
  float lichenLobes = (stoneNoise3(lichenPoint * 4.0) - 0.5) * 1.1 + (stoneNoise3(lichenPoint * 11.0) - 0.5) * 0.6;
  float lichenColony = smoothstep(
    0.62 - uStoneLichen.x * 0.5, 0.85 - uStoneLichen.x * 0.4, stoneNoise3(lichenPoint * 0.23 + 71.0)
  );
  float lichenLight = smoothstep(-0.5, 0.15, stoneUp) * (0.4 + 0.6 * stoneOpen);

  float darkCrust = smoothstep(0.5, 0.62,
    stoneNoise3(lichenPoint * 0.6 + 9.0) * 0.55 + stoneNoise3(lichenPoint * 3.1 + 4.0) * 0.45 +
    (uStoneLichen.x - 0.5) * 0.12
  );
  diffuseColor.rgb = mix(
    diffuseColor.rgb, uStoneLichenColors[3], darkCrust * lichenLight * uStoneLichen.x * 0.7
  );

  vec3 rosette = stoneRosettes(lichenPoint, lichenColony * (0.3 + uStoneLichen.x), lichenLobes);
  #ifdef STONE_RICH
    vec3 rosetteYoung = stoneRosettes(lichenPoint * 1.7 + 19.0, lichenColony * uStoneLichen.x, lichenLobes * 1.3);
    if (rosetteYoung.x < rosette.x) rosette = rosetteYoung;
  #endif
  float rosetteSoft = 0.08 + stonePixel / uStoneLichen.y * 2.5;
  float rosetteMask = (1.0 - smoothstep(1.0 - rosetteSoft, 1.0 + rosetteSoft, rosette.x)) *
    lichenLight * mix(0.6, 1.0, lichenSharp);
  vec3 rosetteColor = rosette.y < 0.62 ? uStoneLichenColors[0] : uStoneLichenColors[1];
  float rosetteFolds = abs(stoneNoise3(lichenPoint * 11.0 + lichenLobes * 2.0) - 0.5) * 2.0;
  float rosetteCracks = smoothstep(0.04, 0.34, rosetteFolds) * mix(0.75, 1.0, stoneNoise3(lichenPoint * 31.0));
  float rosetteAge = smoothstep(0.75, 0.15, rosette.x);
  rosetteColor *= mix(1.0, mix(0.4, 1.12, rosetteCracks), lichenSharp * mix(0.45, 1.0, rosetteAge));
  rosetteColor *= mix(1.0, 0.78, rosetteAge);
  diffuseColor.rgb = mix(diffuseColor.rgb, rosetteColor, rosetteMask * 0.94);
  stoneHeight += rosetteMask * (0.35 + rosetteCracks * 0.65) * uStoneLichen.y * 0.035 * lichenSharp;
  stoneRoughness = mix(stoneRoughness, 0.95, rosetteMask);

  #ifdef STONE_RICH
    vec3 dotPoint = lichenPoint * 4.3 + 40.0;
    float dotColony = smoothstep(0.66, 0.82, stoneNoise3(lichenPoint * 0.55 + 23.0));
    vec3 dots = stoneRosettes(dotPoint, dotColony * uStoneLichen.x * 0.6, (stoneNoise3(dotPoint * 3.1) - 0.5) * 1.5);
    float dotMask = (1.0 - smoothstep(0.8, 1.15, dots.x)) * lichenLight *
      (1.0 - smoothstep(0.1, 0.4, stonePixel * 4.3 / uStoneLichen.y));
    diffuseColor.rgb = mix(diffuseColor.rgb, uStoneLichenColors[2] * (0.75 + dots.y * 0.5), dotMask);
    stoneHeight += dotMask * uStoneLichen.y * 0.02;
  #endif
}
if (uStoneMossGrowth.x > 0.0 && vStoneMoss > 0.001) {
  float mossUp = normalize(vStoneWorldNormal).y;
  float mossFine = stoneNoise3(vStoneTexturePosition * 23.0);
  // A mantle already has the height of its pile, so its gaps stay shallow.
  float mossGaps = smoothstep(0.02, 0.045, uStoneMossGrowth.w) * (1.0 - 0.75 * clamp(vStoneMantle, 0.0, 1.0));
  float mossSignal = stoneMossSignal(vStoneTexturePosition, mossUp, clamp(vStoneOcclusion, 0.0, 1.0), stoneLedge, uStoneMossGrowth, uStoneMossHabit) +
    (mossFine - 0.5) * 0.12 + (1.0 - mossGaps) * ((0.5 - stoneRelief) * MOSS_RELIEF + (stoneGrain0 - 0.5) * (0.35 + 0.75 * uStoneMossGrowth.y));
  // A mantle is moss all over; its rim, near the rock, is the thin edge of the pile.
  mossSignal = mix(mossSignal, 0.6, clamp(vStoneMantle, 0.0, 1.0));
  float mossMask = stoneMossAmount(mossSignal) * smoothstep(0.0, 0.05, vStoneMoss);
  float mossHalo = smoothstep(-MOSS_HALO, 0.02, mossSignal) * (1.0 - mossMask);
  diffuseColor.rgb = mix(
    diffuseColor.rgb,
    mix(diffuseColor.rgb * vec3(0.55, 0.52, 0.36), uStoneMossDeep, 0.35),
    mossHalo * 0.85
  );

  float mossNear = 1.0 - smoothstep(0.006, 0.03, stonePixel);
  float mossGrain = mix(0.5, stoneNoise3(vStoneTexturePosition * 71.0), mossNear);
  float mossClump = smoothstep(0.3, 0.68,
    stoneNoise3(vStoneTexturePosition / MOSS_CUSHION + vec3(3.0, 0.0, 3.0)) * 0.62 +
    stoneNoise3(vStoneTexturePosition / (MOSS_CUSHION * 0.37) + vec3(11.0, 0.0, 11.0)) * 0.38);
  float mossTone = stoneNoise3(vStoneTexturePosition * 1.1 / uStoneMossGrowth.z + 13.0);
  float mossDepth = smoothstep(0.0, 0.5, mossSignal);
  vec3 mossColor = mix(uStoneMossDeep, uStoneMossMid, clamp(mossGrain * 0.5 + mossClump * 0.7, 0.0, 1.0));
  mossColor = mix(
    mossColor, uStoneMossFresh,
    smoothstep(0.35, 0.8, mossTone * 0.6 + mossClump * 0.3 + mossUp * 0.2) * (0.35 + mossGrain * 0.6)
  );
  // Thick moss is the shaded inside of the pile that the planted fronds stand on.
  mossColor = mix(mossColor, mossColor * mix(vec3(0.72, 0.68, 0.66), vec3(0.72, 0.6, 0.7), mossGaps), smoothstep(0.4, 0.75, stoneNoise3(vStoneTexturePosition * 2.7 / uStoneMossGrowth.z + 47.0)));
  #ifdef STONE_PHYSICAL
    mossColor *= mix(0.75, 1.05, smoothstep(0.25, 0.75, stoneGrain0)) * mix(1.0, mix(0.45, 1.2, mossClump), mossGaps);
  #endif
  float mossMantle = clamp(vStoneMantle, 0.0, 1.0);
  if (mossMantle > 0.0) {
    // Fine pile: short fibres near by, soft clumps from afar, and shade below the lip.
    float mossFibre = stoneNoise3(vStoneTexturePosition * vec3(190.0, 120.0, 190.0)) - 0.5;
    float mossFibreNear = 1.0 - smoothstep(0.002, 0.012, stonePixel);
    float mossNap = stoneNoise3(vStoneTexturePosition * 34.0) - 0.5;
    mossColor *= 1.0 + mossFibre * 0.9 * mossFibreNear + mossNap * 0.5 * mossNear;
    mossColor *= mix(0.4, 1.15, smoothstep(-0.35, 0.75, mossUp));
  }
  mossColor *= mix(0.45, 1.0, stoneOpen) * mix(0.7, 1.0, mossDepth) * mix(1.0, MOSS_GAP_SHADE, mossGaps);
  diffuseColor.rgb = mix(diffuseColor.rgb, mossColor, mossMask);
  stoneRoughness = mix(stoneRoughness, 1.0, mossMask);
  stoneTilt *= 1.0 - mossMask * 0.85;
  stoneHeight = mix(stoneHeight, 0.0, mossMask) +
    uStoneMossGrowth.w * (sqrt(mossMask) * 0.35 + mossMask * (mossClump * 0.9 + mossGrain * 0.12 * mossNear));
  stoneMossCover = mossMask;
}
#endif
`;

/** Lean the normal along the slope of the accumulated height. */
export const STONE_HEIGHT_SLOPE = `
{
  vec3 heightAcross = dFdx(-vViewPosition);
  vec3 heightDown = dFdy(-vViewPosition);
  vec3 heightR1 = cross(heightDown, normal);
  vec3 heightR2 = cross(normal, heightAcross);
  float heightArea = dot(heightAcross, heightR1);
  vec3 heightSlope = sign(heightArea) * (dFdx(stoneHeight) * heightR1 + dFdy(stoneHeight) * heightR2);
  float heightLimit = max(abs(heightArea) * 1.6, 1e-9);
  heightSlope *= min(1.0, heightLimit / max(length(heightSlope), 1e-9));
  normal = normalize(abs(heightArea) * normal - heightSlope);
}
`;

export const STONE_HEIGHT_NORMAL = `
#if defined(STONE_CARPET) || defined(STONE_PATINA)${STONE_HEIGHT_SLOPE}#endif
`;

/** Dry stone barely mirrors the sky, and moss not at all; water does. */
export const STONE_MATTE = `
{
  float matte = mix(0.25 * (1.0 - stoneMossCover), 1.0, vStoneWet);
  material.specularColor *= matte;
  material.specularColorBlended *= matte;
  material.specularF90 *= matte;
}
`;

/** Baked occlusion holds back sky light fully and sunlight not at all. */
export const STONE_OCCLUSION = `
{
  float ambientOpen = mix(0.2, 1.0, clamp(stoneOpen, 0.0, 1.0));
  reflectedLight.indirectDiffuse *= ambientOpen;
  #ifdef STONE_PHYSICAL
    reflectedLight.indirectSpecular *= ambientOpen;
  #endif
}
`;

export function stonePatinaUniforms(
  patina: StonePatina | undefined,
  carpet: StoneCarpet | undefined,
  sheets: StoneSheeting | undefined
): Record<string, THREE.IUniform> {
  return {
    ...(patina && {
      uStonePatina: { value: [patina.stain, patina.iron, patina.streaks, patina.crust] },
      uStonePatinaCavity: { value: [patina.cavity, 1 / patina.scale, patina.grit, patina.cracks] },
      uStoneZones: { value: patina.zones }
    }),
    ...(sheets && {
      uStoneSheets: { value: [sheets.thickness, sheets.wander, sheets.sag, sheets.open] },
      uStoneSheetPlace: { value: [...sheets.centre, ...sheets.tilt] }
    }),
    ...(carpet && {
      uStoneMossGrowth: {
        value: [carpet.cover, carpet.patchiness, carpet.patchSize, carpet.thickness]
      },
      uStoneMossHabit: { value: [carpet.ledges, carpet.layered] },
      uStoneMossDeep: { value: carpet.mossColors.deep },
      uStoneMossMid: { value: carpet.mossColors.mid },
      uStoneMossFresh: { value: carpet.mossColors.fresh },
      uStoneLichen: { value: [carpet.lichen, carpet.rosetteSize] },
      uStoneLichenColors: { value: carpet.lichenColors }
    })
  };
}
