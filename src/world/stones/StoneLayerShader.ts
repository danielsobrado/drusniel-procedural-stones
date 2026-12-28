import type * as THREE from 'three';
import type { StoneSheeting } from './StoneSheeting';
import { STONE_PATINA_COMMON, stonePatinaUniforms, type StoneCarpet, type StonePatina } from './StonePatinaShader';
import { stoneOreDefines, stoneOreUniforms, type StoneOre } from './StoneOreShader';
import { isPhysicalStyle, type StoneStyle } from './StoneStyle';
import { SNOW_COMMON } from '../../snow/snowShader';

export { isPhysicalStyle, STONE_STYLES, type StoneStyle } from './StoneStyle';

export const STONE_DEBUG_VIEWS = [
  { id: 'none', label: 'Final' },
  { id: 'albedo', label: 'Albedo' },
  { id: 'normal', label: 'Normals' },
  { id: 'roughness', label: 'Roughness' },
  { id: 'relief', label: 'Relief height' },
  { id: 'growth', label: 'Moss and lichen' },
  { id: 'weathering', label: 'Weathering' },
  { id: 'cover', label: 'Snow and dust' },
  { id: 'contact', label: 'Floor contact' },
  { id: 'slope', label: 'Walkable slope' }
] as const;

export type StoneDebugView = (typeof STONE_DEBUG_VIEWS)[number]['id'];

export interface StoneFissures {
  readonly count: number;
  readonly width: number;
  readonly depth: number;
  readonly length: number;
  readonly wander: number;
  readonly branches: number;
  readonly pits: number;
}

export interface StonePaint {
  readonly gradient: number;
  readonly warmth: number;
  readonly brush: number;
  readonly facets: number;
  /** Strength of the edge light already mixed into the colour. */
  readonly edges: number;
  readonly mottle: number;
  readonly chips: number;
  readonly scratches: number;
  /** How often the light along an edge is interrupted. */
  readonly breaks: number;
  /** Upright tool marks. */
  readonly tooling: number;
}

export interface StoneVeins {
  readonly amount: number;
  readonly scale: number;
  readonly width: number;
  readonly glow: number;
  readonly color: THREE.Color;
}

export interface StoneIce {
  readonly amount: number;
  /** How far the eye reaches into the block. */
  readonly depth: number;
  readonly cracks: number;
  /** Paleness of thin edges. */
  readonly rim: number;
  /** Share of dark rock frozen in. */
  readonly rock: number;
  readonly color: THREE.Color;
}

export interface StoneDust {
  readonly amount: number;
  readonly coverage: number;
}

export interface StoneSnow {
  readonly amount: number;
  readonly skirt: number;
  readonly thickness: number;
  /** Direction the wind blows towards, on the floor plane. */
  readonly wind: THREE.Vector2;
  /** How far wind has torn the cover into patches; 0 leaves smooth caps. */
  readonly tatter: number;
  /** Size of a patch in metres. */
  readonly patchSize: number;
  /** Hold of cracks, hollows and joints. */
  readonly cling: number;
  /** Fine snow that sifts over slopes and down cracks. */
  readonly dust: number;
}

/** Optional layers over the palette surface; each costs nothing while absent. */
export interface StoneLayers {
  readonly style: StoneStyle;
  /** Light steps of the toon style. */
  readonly bands: number;
  readonly debugView: StoneDebugView;
  /** Steepest walkable slope in degrees, for the slope view. */
  readonly maxSlope: number;
  /** Compile the finest surface layers too. */
  readonly rich?: boolean;
  readonly patina?: StonePatina;
  /** Joints that the mesh was stepped along. */
  readonly sheets?: StoneSheeting;
  readonly carpet?: StoneCarpet;
  readonly fissures?: StoneFissures;
  readonly paint?: StonePaint;
  readonly veins?: StoneVeins;
  readonly ice?: StoneIce;
  readonly dust?: StoneDust;
  readonly snow?: StoneSnow;
  /** Uniforms of snow with a light and grain of its own; matte white when absent. */
  readonly snowLight?: Readonly<Record<string, THREE.IUniform>>;
  readonly ore?: StoneOre;
  /** Uniforms shared with the floor the stone stands on. */
  readonly floor?: Readonly<Record<string, THREE.IUniform>>;
}

export const STONE_LAYER_VERTEX_COMMON = `
varying vec3 vStoneTexturePosition;
attribute float stoneOcclusion;
varying float vStoneOcclusion;
varying vec3 vStoneTextureNormal;
#ifdef STONE_SNOW
uniform float uStoneSnowAmount;
uniform float uStoneSnowThickness;
#endif
/** Wear of the edges, and how far the slope is steeper than the normal tells: together, as a program has room for 16 attributes. */
attribute vec2 stoneEdge;
#ifdef STONE_PAINT
varying float vStoneEdge;
#endif
`;

/** Snow has volume: ledges that hold it are lifted a little. */
export const STONE_LAYER_VERTEX_LIFT = `
#ifdef STONE_SNOW
transformed.y += smoothstep(0.45, 0.9, objectNormal.y) *
  uStoneSnowAmount * uStoneSnowThickness;
#endif
#ifdef STONE_PAINT
vStoneEdge = stoneEdge.x;
#endif
`;

export const STONE_LAYER_FRAGMENT_COMMON = `
uniform mat3 normalMatrix;
varying vec3 vStoneTexturePosition;
varying vec3 vStoneTextureNormal;

const vec3 STONE_LUMA = vec3(0.2126, 0.7152, 0.0722);
const float STONE_BASE_ROUGHNESS = 0.88;

float stoneRoughness = STONE_BASE_ROUGHNESS;
float stoneRelief = 0.5;
float stoneUp = 0.0;
float stoneCover = 0.0;
float stoneContact = 0.0;
vec3 stoneTilt = vec3(0.0);
vec3 stoneGlow = vec3(0.0);

float stoneHash3(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

float stoneNoise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(
      mix(stoneHash3(i), stoneHash3(i + vec3(1.0, 0.0, 0.0)), u.x),
      mix(stoneHash3(i + vec3(0.0, 1.0, 0.0)), stoneHash3(i + vec3(1.0, 1.0, 0.0)), u.x),
      u.y
    ),
    mix(
      mix(stoneHash3(i + vec3(0.0, 0.0, 1.0)), stoneHash3(i + vec3(1.0, 0.0, 1.0)), u.x),
      mix(stoneHash3(i + vec3(0.0, 1.0, 1.0)), stoneHash3(i + vec3(1.0)), u.x),
      u.y
    ),
    u.z
  );
}
${STONE_PATINA_COMMON}
#ifdef STONE_FISSURES
uniform int uStoneFissureCount;
uniform float uStoneFissureWidth;
uniform float uStoneFissureDepth;
uniform float uStoneFissureLength;
uniform float uStoneFissureWander;
uniform float uStoneFissureBranches;
uniform float uStoneFissurePits;

float stoneHash1(float value) {
  return fract(sin(value * 91.345) * 47453.545);
}

/** Straight runs with sharp turns, as a crack travels. */
float stoneZigzag(float along, float key) {
  float cell = floor(along);
  float from = stoneHash1(cell + key * 17.1) - 0.5;
  float to = stoneHash1(cell + 1.0 + key * 17.1) - 0.5;
  return mix(from, to, along - cell);
}
#endif
#ifdef STONE_PAINT
uniform vec4 uStonePaint;
uniform vec4 uStonePaintWear;
uniform vec2 uStonePaintMarks;
varying float vStoneEdge;
#endif
#ifdef STONE_TOON
uniform float uStoneBands;
#endif
#ifdef STONE_VEINS
uniform float uStoneVeinAmount;
uniform float uStoneVeinScale;
uniform float uStoneVeinWidth;
uniform float uStoneVeinGlow;
uniform vec3 uStoneVeinColor;
#endif
#ifdef STONE_ICE
/** Amount, depth, cracks and rim. */
uniform vec4 uStoneIce;
uniform float uStoneIceRock;
uniform vec3 uStoneIceColor;
#endif
#ifdef STONE_DUST
uniform float uStoneDustAmount;
uniform float uStoneDustCoverage;
#endif
#ifdef STONE_SNOW
uniform float uStoneSnowAmount;
uniform float uStoneSnowSkirt;
uniform vec2 uStoneSnowWind;
#ifdef STONE_SNOW_TATTER
uniform float uStoneSnowThickness;
/** Tatter, patches per metre, cling and dust. */
uniform vec4 uStoneSnowHabit;
#endif
const vec3 STONE_SNOW_COLOR = vec3(0.82, 0.87, 0.92);
#endif
#ifdef STONE_FLOOR
uniform sampler2D uFloorField;
uniform sampler2D uFloorColor;
uniform float uFloorExtent;
uniform vec2 uFloorOrigin;
uniform float uFloorTile;
uniform float uFloorBlendHeight;
uniform float uFloorBlendStrength;
uniform float uFloorOcclusion;
uniform float uFloorBrightness;
uniform vec4 uFloorTint;

vec3 stoneFloorColor() {
  vec3 floorTone = texture2D(uFloorColor, vStoneWorldPosition.xz / uFloorTile).rgb * uFloorBrightness;
  return mix(floorTone, dot(floorTone, vec3(0.2126, 0.7152, 0.0722)) * uFloorTint.rgb, uFloorTint.a);
}
#endif
#if STONE_DEBUG == 9
uniform float uStoneWalkableUp;
#endif
#ifdef STONE_SNOW_LIGHT
${SNOW_COMMON}
uniform vec2 uFloorIsSnow;
vec3 stoneSnowTilt = vec3(0.0);
#endif
`;

/** Runs before any surface colour, so later layers can rely on these values. */
export const STONE_LAYER_SETUP = `
stoneUp = normalize(vStoneWorldNormal).y;
`;

/** Veins belong to the rock itself: growth, dust and snow all lie over them. */
export const STONE_VEIN_COLOR = `
#ifdef STONE_VEINS
{
  vec3 veinPoint = vStoneTexturePosition * uStoneVeinScale;
  vec3 veinWarp = vec3(
    stoneNoise3(veinPoint * 0.9 + 3.1),
    stoneNoise3(veinPoint * 0.9 + 17.7),
    stoneNoise3(veinPoint * 0.9 + 41.3)
  );
  vec3 veinWarped = veinPoint + veinWarp * 1.6;
  float veinRidge = abs(stoneNoise3(veinWarped) - 0.5) * 2.0;
  float veinFine = abs(stoneNoise3(veinWarped * 2.3 + 9.0) - 0.5) * 2.0;
  float veinPatch = smoothstep(
    1.0 - uStoneVeinAmount,
    1.25 - uStoneVeinAmount,
    stoneNoise3(veinPoint * 0.45 + 23.0) * 0.8 + 0.2
  );
  float vein = max(
    1.0 - smoothstep(uStoneVeinWidth * 0.35, uStoneVeinWidth, veinRidge),
    (1.0 - smoothstep(uStoneVeinWidth * 0.2, uStoneVeinWidth * 0.6, veinFine)) * 0.6
  ) * veinPatch;
  diffuseColor.rgb = mix(diffuseColor.rgb, uStoneVeinColor, vein * 0.9);
  stoneRoughness = mix(stoneRoughness, 0.32, vein);
  stoneGlow = uStoneVeinColor * uStoneVeinGlow * vein;
}
#endif
`;

/** Ice is lit from within: what lies behind a face shifts as the eye moves past it. */
export const STONE_ICE_COLOR = `
#ifdef STONE_ICE
{
  vec3 iceNormal = normalize(vStoneWorldNormal);
  vec3 iceView = normalize(cameraPosition - vStoneWorldPosition);
  float iceFacing = clamp(dot(iceNormal, iceView), 0.0, 1.0);
  vec3 iceRay = refract(-iceView, iceNormal, 0.76);
  float icePixel = length(fwidth(vStoneWorldPosition));
  float iceMilk = stoneNoise3(vStoneTexturePosition * vec3(0.9, 0.5, 0.9) + 5.0) * 0.6 +
    stoneNoise3(vStoneTexturePosition * vec3(2.6, 1.4, 2.6) + 17.0) * 0.4;
  float iceCrack = 0.0;
  float iceDark = 0.0;
  for (int layer = 1; layer <= 3; layer += 1) {
    float level = float(layer);
    vec3 inner = vStoneTexturePosition + iceRay * uStoneIce.y * 0.3 * level;
    vec3 bent = inner + (vec3(stoneNoise3(inner * 1.7 + 3.0), stoneNoise3(inner * 1.7 + 11.0), stoneNoise3(inner * 1.7 + 29.0)) - 0.5) * 0.7;
    float sheet = abs(stoneNoise3(bent * vec3(0.75, 0.42, 0.75) + level * 7.0) - 0.5);
    float line = 1.0 - smoothstep(0.004, 0.012 + 0.006 * level + icePixel * 0.8, sheet);
    iceCrack = max(iceCrack, line * (1.0 - 0.27 * level) * smoothstep(0.35, 0.6, stoneNoise3(inner * 0.8 + 43.0)));
    iceDark += (stoneNoise3(inner * vec3(0.8, 0.55, 0.8) + 71.0) - 0.5) * 0.6;
  }
  float iceThin = pow(1.0 - iceFacing, 2.0);
  vec3 icePale = mix(uStoneIceColor, vec3(0.82, 0.93, 0.98), 0.72);
  // Faces differ in tone as a whole, and air trapped near the top whitens them.
  float iceFace = dot(iceNormal, vec3(0.42, 0.3, 0.24)) * 0.5;
  float iceTone = clamp(0.36 + iceFace + iceDark * 0.6 + (iceMilk - 0.5) * 0.4 + 0.16 * vStoneGrowthPosition.y, 0.0, 1.0);
  vec3 iceBody = mix(uStoneIceColor * vec3(0.16, 0.3, 0.42), uStoneIceColor, smoothstep(0.1, 0.6, iceTone));
  iceBody = mix(iceBody, icePale, smoothstep(0.55, 1.0, iceTone) * 0.7);
  iceBody = mix(iceBody, icePale, iceThin * uStoneIce.w);
  iceBody = mix(iceBody, vec3(0.86, 0.95, 1.0), iceCrack * uStoneIce.z);
  float iceGrain = clamp(dot(diffuseColor.rgb, STONE_LUMA) * 2.4 + 0.45, 0.6, 1.35);
  float frozen = smoothstep(uStoneIceRock - 0.06, uStoneIceRock + 0.05,
    stoneNoise3(vStoneTexturePosition * vec3(0.55, 0.8, 0.55) + 91.0) * 0.75 + iceMilk * 0.25 + 0.12) + step(uStoneIceRock, 0.001);
  float iceShare = uStoneIce.x * clamp(frozen, 0.0, 1.0);
  diffuseColor.rgb = mix(diffuseColor.rgb, iceBody * iceGrain, iceShare);
  stoneRoughness = mix(stoneRoughness, mix(0.16, 0.5, iceMilk), iceShare);
  // Light that entered elsewhere leaves through the thin parts.
  stoneGlow += uStoneIceColor * (0.05 + 0.2 * iceThin + 0.12 * iceTone) * iceShare * 0.55;
}
#endif
`;

/** Crack lines cut through anchors scattered over the body, measured in metres. */
export const STONE_FISSURE_COLOR = `
#ifdef STONE_FISSURES
{
  vec3 crackPoint = vStoneTexturePosition - vStoneGrowthSeed * vec3(17.3, 9.1, 23.7);
  float crackHeight = crackPoint.y / max(vStoneGrowthPosition.y, 0.01);
  float crackRadius = length(crackPoint.xz) / max(length(vStoneGrowthPosition.xz), 0.01) * 0.5;
  float crackReach = uStoneFissureLength * max(crackRadius, crackHeight * 0.5) * 1.5;
  // Interpolation jitters the seed; rounding restores the exact stone number.
  float crackStone = mod(floor(vStoneGrowthSeed * 104729.0 + 0.5), 251.0);
  float crackPixel = length(fwidth(vStoneWorldPosition)) * 0.6;
  float crackGroove = 0.0;
  float crackLip = 0.0;
  vec3 crackTilt = vec3(0.0);
  for (int index = 0; index < 8; index += 1) {
    if (index >= uStoneFissureCount) break;
    float key = float(index) * 3.7 + crackStone * 1.13;
    float azimuth = float(index) * 2.399 + stoneHash1(key) * 1.6;
    float level = mix(0.3, 0.86, stoneHash1(key + 1.3));
    vec3 outward = vec3(cos(azimuth), 0.0, sin(azimuth));
    vec3 anchor = outward * crackRadius * 0.75 + vec3(0.0, level * crackHeight, 0.0);
    float turn = (stoneHash1(key + 2.1) - 0.5) * 2.2;
    vec3 sideways = vec3(-outward.z, 0.0, outward.x);
    vec3 across = vec3(0.0, cos(turn), 0.0) + sideways * sin(turn);
    vec3 along = cross(outward, across);
    vec3 offset = crackPoint - anchor;
    float reach = crackReach * mix(0.55, 1.0, stoneHash1(key + 4.9));
    float travelled = dot(offset, along);
    float inside = 1.0 - smoothstep(0.55, 1.0, length(offset) / reach);
    if (inside <= 0.0 || dot(offset + outward * reach * 0.35, outward) < 0.0) continue;

    float bend = reach * uStoneFissureWander * 0.5;
    float height = dot(offset, across);
    float mainLine = height - stoneZigzag(travelled / reach * 3.2, key) * bend;
    float forkStart = (stoneHash1(key + 6.2) - 0.5) * reach * 0.6;
    float forkSide = stoneHash1(key + 7.7) > 0.5 ? 1.0 : -1.0;
    float forkRun = (travelled - forkStart) * forkSide;
    float forkLine = height -
      stoneZigzag(forkStart / reach * 3.2, key) * bend -
      forkRun * mix(0.6, 1.5, stoneHash1(key + 8.4)) -
      stoneZigzag(forkRun / reach * 5.0, key + 5.0) * bend * 0.4;
    bool forked = stoneHash1(key + 9.1) < uStoneFissureBranches && forkRun > 0.0 &&
      forkRun < reach * 0.34;
    float line = forked && abs(forkLine) < abs(mainLine) ? forkLine : mainLine;

    float width = uStoneFissureWidth * mix(0.35, 1.0, inside) * clamp(crackReach, 0.35, 1.4);
    float soft = max(crackPixel, width * 0.35);
    float groove = 1.0 - smoothstep(width - soft, width + soft, abs(line));
    float lip = (1.0 - smoothstep(width * 1.6, width * 3.6, abs(line))) * (1.0 - groove);
    crackGroove = max(crackGroove, groove * step(0.001, inside));
    crackLip = max(crackLip, lip * inside);
    crackTilt += across * sign(line) * lip * -0.6 * inside;
  }

  vec3 pitCell = crackPoint * 4.2;
  vec3 pitId = floor(pitCell);
  float pitRoll = stoneHash3(pitId + 5.0);
  vec3 pitCentre = vec3(0.5) + (vec3(
    stoneHash3(pitId + 11.0), stoneHash3(pitId + 23.0), stoneHash3(pitId + 37.0)
  ) - 0.5) * 0.5;
  float pitSize = mix(0.08, 0.2, stoneHash3(pitId + 51.0));
  float pitDistance = length(fract(pitCell) - pitCentre) / pitSize;
  float pit = (1.0 - smoothstep(0.55, 1.0, pitDistance)) * step(1.0 - uStoneFissurePits * 0.4, pitRoll);

  float carved = clamp(max(crackGroove, pit * 0.55) * uStoneFissureDepth, 0.0, 1.0);
  diffuseColor.rgb *= mix(vec3(1.0), vec3(0.3, 0.25, 0.24), carved);
  diffuseColor.rgb *= 1.0 + crackLip * 0.22 * min(uStoneFissureDepth, 1.0);
  stoneTilt += crackTilt * uStoneFissureDepth;
  stoneRoughness = mix(stoneRoughness, 1.0, carved);
  stoneRelief = mix(stoneRelief, 0.0, carved);
}
#endif
`;

export const STONE_PAINT_COLOR = `
#ifdef STONE_PAINT
{
  float paintLevel = clamp(vStoneGrowthPosition.y, 0.0, 1.0);
  float paintShade = (1.0 - smoothstep(0.0, 0.8, paintLevel)) * uStonePaint.x;
  vec3 paintDark = mix(vec3(0.42), vec3(0.52, 0.37, 0.31), uStonePaint.y);
  diffuseColor.rgb *= mix(vec3(1.0), paintDark, paintShade);

  vec3 paintNormal = normalize(vStoneWorldNormal);
  float paintFacing = paintNormal.y * 0.6 + paintNormal.x * 0.28 - paintNormal.z * 0.12;
  vec3 paintFacet = mix(vec3(0.84, 0.81, 0.82), vec3(1.09, 1.1, 1.1), paintFacing * 0.5 + 0.5);
  diffuseColor.rgb *= mix(vec3(1.0), paintFacet, uStonePaint.w);

  vec3 brushPoint = vStoneTexturePosition * vec3(2.1, 0.9, 2.1);
  float brush = stoneNoise3(brushPoint) * 0.6 + stoneNoise3(brushPoint * 2.7 + 4.0) * 0.4;
  diffuseColor.rgb *= 1.0 + (smoothstep(0.25, 0.75, brush) - 0.5) * 0.3 * uStonePaint.z;

  if (uStonePaintWear.x + uStonePaintWear.y + uStonePaintWear.z > 0.0) {
    vec3 wearPoint = vStoneTexturePosition;
    float wearEdge = clamp(vStoneEdge * uStonePaintWear.w, 0.0, 1.0);
    float wearBroad = stoneNoise3(wearPoint * 1.1 + 11.0);
    float wearMiddle = stoneNoise3(wearPoint * 3.4 + 3.0);
    #ifdef STONE_RICH
      float wearFine = stoneNoise3(wearPoint * 13.0);
    #else
      float wearFine = wearMiddle;
    #endif
    float mottle = (smoothstep(0.2, 0.8, wearBroad) - 0.5) * 0.3 + (wearMiddle - 0.5) * 0.2 +
      (wearFine - 0.5) * 0.09;
    diffuseColor.rgb *= 1.0 + mottle * uStonePaintWear.x;
    diffuseColor.rgb *= mix(vec3(1.0), mix(vec3(0.97, 1.0, 1.03), vec3(1.02, 1.0, 0.97), wearMiddle), uStonePaintWear.x);

    // Bevels stay lit along their length; breaks only move the rim of the light.
    float chipLimit = mix(0.55, 0.22, smoothstep(0.25, 0.75, wearMiddle * 0.6 + wearFine * 0.4));
    float chip = smoothstep(chipLimit, chipLimit + 0.22, wearEdge);
    float edgeBreak = smoothstep(0.4, 0.56, stoneNoise3(wearPoint * 2.7 + 71.0) * 0.7 + wearFine * 0.3);
    chip *= mix(1.0, edgeBreak, uStonePaintMarks.x);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.25 + 0.05, chip * uStonePaintWear.y);
    if (uStonePaintMarks.y > 0.0) {
      float tooled = stoneNoise3(wearPoint * vec3(15.0, 1.3, 15.0)) - 0.5;
      float dent = smoothstep(0.6, 0.72, stoneNoise3(wearPoint * vec3(4.2, 2.6, 4.2) + 19.0));
      diffuseColor.rgb *= 1.0 + (tooled * 0.34 - dent * 0.14) * (1.0 - abs(paintNormal.y)) * uStonePaintMarks.y;
    }

    float pits = smoothstep(0.84, 0.92, stoneNoise3(wearPoint * 17.0 + (wearMiddle - 0.5) * 3.0 + 31.0)) *
      smoothstep(0.45, 0.65, wearBroad);
    vec3 scratchAlong = normalize(cross(paintNormal, vec3(0.43, 0.82, 0.37)));
    vec3 scratchPoint = vec3(dot(wearPoint, scratchAlong) * 2.2, dot(wearPoint, cross(paintNormal, scratchAlong)) * 26.0, 7.0);
    float scratch = smoothstep(0.86, 0.92, stoneNoise3(scratchPoint)) *
      smoothstep(0.68, 0.78, stoneNoise3(wearPoint * 2.1 + 47.0));
    diffuseColor.rgb *= 1.0 - max(pits * 0.35, scratch * 0.25) * uStonePaintWear.z;
  }
}
#endif
`;

export const STONE_COVER_COLOR = `
#ifdef STONE_DUST
{
  float dustNoise = stoneNoise3(vStoneWorldPosition * 3.1);
  float dustSignal = stoneUp - vStoneBluff + (0.5 - stoneRelief) * 0.7 + (dustNoise - 0.5) * 0.5;
  float dustEdge = mix(1.15, 0.1, uStoneDustCoverage);
  float dust = smoothstep(dustEdge, dustEdge + 0.35, dustSignal) * uStoneDustAmount;
  #ifdef STONE_FLOOR
    vec3 dustColor = stoneFloorColor();
  #else
    vec3 dustColor = vec3(0.24, 0.19, 0.13);
  #endif
  diffuseColor.rgb = mix(diffuseColor.rgb, dustColor, dust * 0.85);
  stoneRoughness = mix(stoneRoughness, 0.96, dust);
  stoneTilt *= 1.0 - dust * 0.6;
  stoneCover = dust;
}
#endif

#ifdef STONE_FLOOR
{
  vec2 floorUv = (vStoneWorldPosition.xz - uFloorOrigin) / (2.0 * uFloorExtent) + 0.5;
  vec4 floorSample = texture2D(uFloorField, floorUv);
  float floorInside = step(max(abs(floorUv.x - 0.5), abs(floorUv.y - 0.5)), 0.49);
  float floorAbove = vStoneWorldPosition.y - floorSample.r;
  float floorNoise = stoneNoise3(vStoneWorldPosition * 5.3) * 0.6 +
    stoneNoise3(vStoneWorldPosition * 13.0) * 0.4;
  float floorEdge = floorAbove + (floorNoise - 0.5) * uFloorBlendHeight * 1.3 +
    (stoneRelief - 0.5) * uFloorBlendHeight * 0.8;
  stoneContact = (1.0 - smoothstep(0.0, max(uFloorBlendHeight, 0.001), floorEdge)) * floorInside;
  stoneContact *= smoothstep(-0.55, 0.1, normalize(vStoneWorldNormal).y);
  float floorCoat = stoneContact * uFloorBlendStrength * (1.0 - stoneMossCover);
  float stoneGrip = clamp(dot(diffuseColor.rgb, STONE_LUMA) * 3.2 + 0.45, 0.72, 1.28);
  diffuseColor.rgb = mix(diffuseColor.rgb, stoneFloorColor() * stoneGrip, floorCoat);
  stoneRoughness = mix(stoneRoughness, 0.95, floorCoat);
  #ifdef STONE_SNOW_LIGHT
    snowShare = floorCoat * uFloorIsSnow.x;
    diffuseColor.rgb = mix(diffuseColor.rgb, snowColor(vStoneWorldPosition), snowShare);
  #endif
  float floorShade = (1.0 - smoothstep(0.0, 0.55, floorAbove)) * floorInside;
  diffuseColor.rgb *= 1.0 - floorShade * uFloorOcclusion * 0.6;
}
#endif

#ifdef STONE_SNOW
{
  // Snow goes by the slope of the place, not of a single face.
  float snowUp = stoneUp - vStoneBluff;
  float snowNoise = stoneNoise3(vStoneWorldPosition * 2.3) * 0.65 +
    stoneNoise3(vStoneWorldPosition * 7.9) * 0.35 - 0.5;
  float snowFacing = dot(normalize(vStoneWorldNormal).xz, uStoneSnowWind);
  float snowLee = clamp(snowFacing, 0.0, 1.0);
  float snowScour = clamp(-snowFacing, 0.0, 1.0);
  float snowHollow = 0.5 - stoneRelief;
  float snowStart = 0.58 + (1.0 - uStoneSnowAmount) * 0.36 - snowLee * 0.1 + snowScour * 0.09;
  float snowSignal = snowUp + snowHollow * 0.45 + snowNoise * 0.38;
  float snowCap = smoothstep(snowStart, snowStart + 0.12, snowSignal) *
    smoothstep(0.02, 0.2, uStoneSnowAmount);
  #ifdef STONE_SNOW_TATTER
  float snowShade = 0.0;
  {
    // Patches are drawn out down the wind and fray into streaks that follow the grain.
    vec3 along = vec3(uStoneSnowWind.x, -0.75, uStoneSnowWind.y) * 0.8;
    vec3 patchPoint = vStoneWorldPosition - along * dot(vStoneWorldPosition, along) * 0.7;
    patchPoint *= uStoneSnowHabit.y;
    patchPoint += (vec3(stoneNoise3(patchPoint * 1.3 + 7.0), stoneNoise3(patchPoint * 1.3 + 19.0), stoneNoise3(patchPoint * 1.3 + 37.0)) - 0.5) * 0.6;
    float broad = stoneNoise3(patchPoint * 1.4) * 0.65 + stoneNoise3(patchPoint * 3.7 + 3.0) * 0.35;
    float streaks = stoneNoise3(patchPoint * 9.0 + 5.0) * 0.6 + stoneNoise3(patchPoint * 21.0 + 11.0) * 0.4;
    // Detail finer than a few pixels would only sparkle.
    float near = 1.0 - smoothstep(0.012, 0.05, stonePixel * uStoneSnowHabit.y);
    float crisp = 1.0 - smoothstep(0.003, 0.012, stonePixel);
    float rough = snowHollow * 0.12 * uStoneSnowHabit.z * crisp;
    float hold = (stoneLedge * 0.42 + (1.0 - stoneOpen) * 0.16) * uStoneSnowHabit.z;
    float torn = smoothstep(-0.05, 1.0, snowUp) + snowScour * 0.06 - snowLee * 0.04 +
      (rough + hold) * smoothstep(0.0, 0.4, snowUp) +
      ((broad - 0.5) * 1.1 + (streaks - 0.5) * 0.3 * near) * uStoneSnowHabit.x;
    float tornEdge = mix(1.5, 0.45, uStoneSnowAmount);
    float inside = torn - tornEdge;
    float soft = mix(0.09, 0.035, near);
    // Grain may fray a patch, but scatters no specks beyond it.
    float calm = torn - rough * smoothstep(0.0, 0.4, snowUp) - (streaks - 0.5) * 0.3 * near * uStoneSnowHabit.x;
    inside = min(inside, calm - tornEdge);
    float lying = smoothstep(0.02, 0.22, snowUp);
    snowCap = smoothstep(-soft, soft, inside) * lying;
    // Thin rime lets the rock show through round every patch.
    snowCap = max(snowCap, smoothstep(-0.22, 0.0, inside) * lying * (0.12 + 0.3 * smoothstep(0.45, 0.7, streaks)));
    if (uStoneSnowHabit.w > 0.0) {
      // Fine snow sifts into every hollow, thick below a drift and drawn out downwards over steep rock.
      float sift = stoneNoise3(vStoneWorldPosition * vec3(5.0, 0.8, 5.0) + 3.0) * 0.6 + stoneNoise3(vStoneWorldPosition * vec3(17.0, 2.6, 17.0)) * 0.4;
      float grains = mix(0.5, stoneNoise3(vStoneWorldPosition * 34.0), crisp);
      float settle = snowUp + (sift - 0.5) * 1.1 + snowHollow * 0.35 * crisp + stoneLedge * 0.3 + (1.0 - stoneOpen) * 0.2 + (grains - 0.5) * 0.1 + smoothstep(-0.5, 0.0, inside) * 0.2;
      snowCap = max(snowCap, smoothstep(0.35, 1.2, settle) * smoothstep(-0.1, 0.25, snowUp) * 0.85 * uStoneSnowHabit.w);
    }
    // The crust stands above the rock: it shades the stone below and is bluer at its own rim.
    snowShade = smoothstep(0.0, soft, inside) * (1.0 - smoothstep(soft, 0.24, inside));
    diffuseColor.rgb *= 1.0 - 0.45 * smoothstep(-0.14, -soft, inside) * lying;
    stoneHeight = mix(stoneHeight, 0.0, snowCap) + uStoneSnowThickness * mix(0.4, 1.0, crisp) * smoothstep(-soft, 0.2, inside) * lying *
      (0.75 + 0.25 * stoneNoise3(vStoneWorldPosition * 3.1));
    float mantle = clamp(-vStoneMantle, 0.0, 1.0) * step(-2.5, vStoneMantle);
    // Where the layer thins out it ends in a frayed line of its own, whatever its triangles.
    float fringe = clamp(-vStoneMantle - 1.0, 0.0, 1.0) * mantle;
    if (fringe > 0.0) {
      float frill = stoneNoise3(vStoneWorldPosition * 3.7 + 11.0) * 0.5 + stoneNoise3(vStoneWorldPosition * 9.0) * 0.32 + stoneNoise3(vStoneWorldPosition * 24.0) * 0.18;
      if (fringe > 0.2 + frill * 0.85) discard;
    }
    snowCap = mix(snowCap, 1.0, mantle);
    snowShade *= 1.0 - mantle;
    stoneHeight = mix(stoneHeight, 0.02 * snowNoise, mantle);
  }
  #endif
  // Feet keep trodden ground clear.
  float snowSheltered = step(vStoneMantle, -5.0);
  float snowTrodden = step(vStoneMantle, -2.5) * (1.0 - snowSheltered);
  snowCap *= 1.0 - snowSheltered;
  #ifdef STONE_SNOW_LIGHT
    // Or, where snow packs down, press it firm.
    snowCap = mix(snowCap, 0.62 + 0.3 * smoothstep(0.3, 0.7, stoneNoise3(vStoneWorldPosition * 1.7)), snowTrodden);
    snowPress = snowTrodden;
  #else
    snowCap *= 1.0 - 0.94 * snowTrodden;
  #endif
  float snowLevel = clamp(vStoneGrowthPosition.y, 0.0, 1.0);
  float snowSkirtTop = max(
    0.001,
    (0.12 + snowLee * 0.26 - snowScour * 0.08) * (1.0 + snowNoise) *
      sqrt(uStoneSnowAmount) * uStoneSnowSkirt
  );
  float snowSkirt = (1.0 - smoothstep(snowSkirtTop - 0.044, snowSkirtTop, snowLevel)) *
    smoothstep(-0.4, 0.2, snowUp) * smoothstep(0.2, 0.5, uStoneSnowAmount);
  float snowCrack = smoothstep(0.3, 0.5, snowHollow) * smoothstep(-0.05, 0.5, snowUp) *
    uStoneSnowAmount * (1.0 - snowScour * 0.42);
  #ifdef STONE_SNOW_TATTER
    snowCrack = 0.0;
  #endif
  float snow = clamp(max(max(snowCap, snowSkirt), snowCrack), 0.0, 1.0) * (1.0 - snowSheltered);
  #ifdef STONE_SNOW_LIGHT
    vec3 snowTone = snowColor(vStoneWorldPosition);
  #else
    vec3 snowTone = STONE_SNOW_COLOR;
  #endif
  #ifdef STONE_SNOW_TATTER
    snowTone *= mix(vec3(1.0), vec3(0.72, 0.79, 0.9), snowShade);
    snowTone *= mix(vec3(0.62, 0.72, 0.88), vec3(1.0), smoothstep(-0.2, 0.6, stoneUp));
  #endif
  diffuseColor.rgb = mix(diffuseColor.rgb, snowTone, snow);
  stoneRoughness = mix(stoneRoughness, 0.72, snow);
  stoneTilt *= 1.0 - snow * 0.85;
  #ifdef STONE_SNOW_LIGHT
    snowShare = max(snowShare, snow);
  #endif
  stoneGlow *= 1.0 - snow;
  stoneCover = max(stoneCover, snow);
}
#endif

#ifdef STONE_SNOW_LIGHT
if (snowShare > 0.0) {
  snowPlace = vStoneWorldPosition;
  snowPit = 0.6 * (1.0 - clamp(stoneOpen, 0.0, 1.0));
  vec3 snowUpright = normalize(vStoneWorldNormal);
  vec3 snowLumps = snowSlope(vStoneWorldPosition, max(length(dFdx(vStoneWorldPosition)), length(dFdy(vStoneWorldPosition))));
  stoneSnowTilt = -(snowLumps - snowUpright * dot(snowLumps, snowUpright)) * snowShare * 0.6;
  stoneRoughness = mix(stoneRoughness, mix(0.86, 0.36, uSnowBody.z), snowShare);
}
#endif

#ifdef STONE_CLAY
diffuseColor.rgb = vec3(0.52, 0.5, 0.48);
stoneRoughness = 0.8;
#endif
`;

export const STONE_LAYER_NORMAL = `
normal = normalize(normal + normalMatrix * stoneTilt);
#ifdef STONE_SNOW_LIGHT
normal = normalize(normal + mat3(viewMatrix) * stoneSnowTilt);
#endif
`;

export const STONE_LAYER_ROUGHNESS = `
#ifdef STONE_PHYSICAL
roughnessFactor = clamp(mix(stoneRoughness, 0.16, vStoneWet * 0.8), 0.05, 1.0);
#endif
`;

export const STONE_LAYER_OUTPUT = `
#ifdef STONE_TOON
{
  float toonAlbedo = max(dot(diffuseColor.rgb, STONE_LUMA), 0.001);
  float toonLight = dot(outgoingLight, STONE_LUMA) / toonAlbedo;
  float toonStep = clamp(toonLight, 0.0, 1.35) / 1.35 * uStoneBands;
  float toonLevel = floor(toonStep) + smoothstep(0.42, 0.58, fract(toonStep));
  outgoingLight = diffuseColor.rgb * mix(0.3, 1.25, clamp(toonLevel / uStoneBands, 0.0, 1.0));
}
#endif
outgoingLight += stoneGlow;
#if STONE_DEBUG == 1
  outgoingLight = diffuseColor.rgb;
#elif STONE_DEBUG == 2
  outgoingLight = normal * 0.5 + 0.5;
#elif STONE_DEBUG == 3
  outgoingLight = vec3(stoneRoughness);
#elif STONE_DEBUG == 4
  outgoingLight = vec3(stoneRelief);
#elif STONE_DEBUG == 5
  outgoingLight = vec3(vStoneLichen, max(vStoneMoss * 0.3, stoneMossCover), 0.05);
#elif STONE_DEBUG == 6
  outgoingLight = mix(vec3(0.3, 0.12, 0.04), vec3(0.8, 0.75, 0.65), vStoneWeathering);
#elif STONE_DEBUG == 7
  outgoingLight = mix(vec3(0.04), vec3(0.5, 0.75, 1.0), stoneCover);
#elif STONE_DEBUG == 8
  outgoingLight = mix(vec3(0.04), vec3(1.0, 0.55, 0.15), stoneContact);
#elif STONE_DEBUG == 9
  float walkableUp = normalize(vStoneWorldNormal).y;
  vec3 walkableColor = walkableUp > uStoneWalkableUp
    ? mix(vec3(0.75, 0.6, 0.08), vec3(0.05, 0.55, 0.2), smoothstep(uStoneWalkableUp, 1.0, walkableUp))
    : vec3(0.6, 0.06, 0.05);
  outgoingLight = walkableColor * (0.55 + 0.45 * clamp(normal.z, 0.0, 1.0));
#endif
`;

/** Feature switches, written ahead of both shader stages. */
export function stoneLayerDefines(layers: StoneLayers): string {
  const debug = STONE_DEBUG_VIEWS.findIndex(({ id }) => id === layers.debugView);
  return [
    `#define STONE_DEBUG ${Math.max(0, debug)}`,
    isPhysicalStyle(layers.style) ? '#define STONE_PHYSICAL' : '',
    layers.style === 'toon' ? '#define STONE_TOON' : '',
    layers.style === 'clay' ? '#define STONE_CLAY' : '',
    layers.fissures ? '#define STONE_FISSURES' : '',
    layers.rich ? '#define STONE_RICH' : '',
    layers.patina ? '#define STONE_PATINA' : '',
    layers.sheets ? '#define STONE_SHEETS' : '',
    layers.carpet ? '#define STONE_CARPET' : '',
    layers.paint ? '#define STONE_PAINT' : '',
    layers.veins ? '#define STONE_VEINS' : '',
    layers.ice ? '#define STONE_ICE' : '',
    layers.dust ? '#define STONE_DUST' : '',
    layers.snow ? '#define STONE_SNOW' : '',
    layers.snow && layers.snow.tatter > 0 ? '#define STONE_SNOW_TATTER' : '',
    layers.snowLight && isPhysicalStyle(layers.style) ? '#define STONE_SNOW_LIGHT' : '',
    layers.floor ? '#define STONE_FLOOR' : '',
    layers.ore ? stoneOreDefines(layers.ore) : ''
  ]
    .filter(Boolean)
    .join('\n');
}

export function stoneLayerUniforms(layers: StoneLayers): Record<string, THREE.IUniform> {
  const { fissures, paint, veins, ice, dust, snow, floor, patina, carpet, sheets, ore } = layers;
  return {
    ...stonePatinaUniforms(patina, carpet, sheets),
    uStoneWalkableUp: { value: Math.cos((layers.maxSlope * Math.PI) / 180) },
    uStoneBands: { value: layers.bands },
    ...(fissures && {
      uStoneFissureCount: { value: fissures.count },
      uStoneFissureWidth: { value: fissures.width },
      uStoneFissureDepth: { value: fissures.depth },
      uStoneFissureLength: { value: fissures.length },
      uStoneFissureWander: { value: fissures.wander },
      uStoneFissureBranches: { value: fissures.branches },
      uStoneFissurePits: { value: fissures.pits }
    }),
    ...(paint && {
      uStonePaint: { value: [paint.gradient, paint.warmth, paint.brush, paint.facets] },
      uStonePaintMarks: { value: [paint.breaks, paint.tooling] },
      uStonePaintWear: {
        value: [paint.mottle, paint.chips, paint.scratches, 1 / Math.max(paint.edges, 0.05)]
      }
    }),
    ...(veins && {
      uStoneVeinAmount: { value: veins.amount },
      uStoneVeinScale: { value: veins.scale },
      uStoneVeinWidth: { value: veins.width },
      uStoneVeinGlow: { value: veins.glow },
      uStoneVeinColor: { value: veins.color }
    }),
    ...(ice && {
      uStoneIce: { value: [ice.amount, ice.depth, ice.cracks, ice.rim] },
      uStoneIceRock: { value: ice.rock },
      uStoneIceColor: { value: ice.color }
    }),
    ...(dust && {
      uStoneDustAmount: { value: dust.amount },
      uStoneDustCoverage: { value: dust.coverage }
    }),
    ...(snow && {
      uStoneSnowAmount: { value: snow.amount },
      uStoneSnowSkirt: { value: snow.skirt },
      uStoneSnowThickness: { value: snow.thickness },
      uStoneSnowWind: { value: snow.wind },
      uStoneSnowHabit: { value: [snow.tatter, 1 / snow.patchSize, snow.cling, snow.dust] }
    }),
    ...(ore && stoneOreUniforms(ore)),
    ...layers.snowLight,
    ...floor
  };
}
