/** Cracks, bruises and the glow of pickups, laid over the finished stone shader. */

export const MOST_MARKS = 8;
/** Spots along a cut that still glow. */
export const MOST_HOT = 8;

export const MINE_VERTEX_COMMON = `
uniform mat4 uMineHome;
/** How far the pieces have come out of the dark that the whole rock stood in, 0 to 1. */
uniform float uMineOpen;
/** Distance to the nearest crack, and when it gets there. */
attribute vec2 crack;
varying vec2 vMineCrack;
varying vec3 vMinePoint;
varying vec3 vMineWorld;
`;

/** Growth and grain are laid out over the world, so they are read where the rock first stood. */
export const MINE_VERTEX = `
vMineCrack = crack;
vMinePoint = position;
vMineWorld = (uMineHome * vec4(position, 1.0)).xyz;
vStoneWorldNormal = mat3(uMineHome) * objectNormal;
// The foot of a rock was baked as dark as the ground it lay on.
#ifdef USE_COLOR
  vColor.rgb *= 1.0 + 0.75 * uMineOpen * clamp(vStoneOcclusion, 0.0, 1.0);
#endif
vStoneOcclusion *= 1.0 - 0.9 * uMineOpen;
`;

export const MINE_FRAGMENT_COMMON = `
#define STONE_MINED
/** How far cracks have run, their half width, how much of them shows, and hairlines. */
uniform vec4 uMineCrack;
/** Grit at the lips and depth. */
uniform vec2 uMineLip;
/** Place and radius of the last blows; a radius below zero is a burn. */
uniform vec4 uMineMarks[${MOST_MARKS}];
uniform vec3 uMineDust;
uniform vec4 uMineGlow;
/** Where the beam bites, and how hot it is. */
uniform vec4 uMineHeat[${MOST_HOT}];
varying vec2 vMineCrack;
varying vec3 vMinePoint;
varying vec3 vMineWorld;

float mineHash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float mineNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(mineHash(i), mineHash(i + vec3(1, 0, 0)), f.x), mix(mineHash(i + vec3(0, 1, 0)), mineHash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(mineHash(i + vec3(0, 0, 1)), mineHash(i + vec3(1, 0, 1)), f.x), mix(mineHash(i + vec3(0, 1, 1)), mineHash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z
  );
}
`;

export const MINE_COLOR = `
float mineHeight = 0.0;
float mineDark = 0.0;
if (uMineCrack.z > 0.0) {
  float mineAway = vMineCrack.x;
  float mineBroad = mineNoise(vMinePoint * 7.0);
  float mineFine = mineNoise(vMinePoint * 46.0);
  float mineOpen = uMineCrack.x - vMineCrack.y + (mineBroad - 0.5) * 0.08;
  float minePixel = length(fwidth(vMinePoint)) * 0.6;
  if (mineOpen > 0.0) {
    float mineAge = clamp(mineOpen * 1.7, 0.0, 1.0);
    float mineWidth = uMineCrack.y * (0.22 + 1.05 * mineAge) * (0.3 + 1.5 * mineBroad * mineBroad + 0.55 * mineFine) *
      smoothstep(0.0, 0.1, mineOpen);
    float mineLine = 1.0 - smoothstep(max(mineWidth - minePixel, 0.0), mineWidth + minePixel, mineAway);
    mineLine *= clamp(mineWidth / minePixel, 0.35, 1.0);
    // Hairlines leave the crack at an angle and die out within a hand's width.
    vec3 mineBent = vMinePoint + (vec3(mineBroad, mineFine, mineNoise(vMinePoint * 11.0 + 7.0)) - 0.5) * 0.05;
    float mineVein = abs(mineNoise(mineBent * 8.5 + 31.0) - 0.5) / 8.5;
    float mineReach = uMineCrack.w * mineAge * smoothstep(0.085, 0.012, mineAway) * smoothstep(0.35, 0.62, mineNoise(vMinePoint * 4.3 + 3.0));
    float mineHair = (1.0 - smoothstep(0.0, 0.0011 + minePixel, mineVein)) * mineReach * clamp(0.0016 / minePixel, 0.3, 1.0);
    mineDark = max(mineLine, mineHair * 0.8) * uMineCrack.z;
    // Crushed grit lies along the lips, thicker where the crack is wide.
    float mineLips = smoothstep(mineWidth * 4.5 + 0.004, mineWidth * 1.1, mineAway) * (1.0 - mineLine);
    float mineGrains = smoothstep(0.42, 0.72, mineNoise(vMinePoint * 150.0) * 0.6 + mineFine * 0.4);
    diffuseColor.rgb = mix(diffuseColor.rgb, uMineDust, mineLips * mineGrains * uMineLip.x * mineAge * uMineCrack.z);
    mineHeight = -(1.0 - smoothstep(0.0, mineWidth * 2.2 + 0.002, mineAway)) * mineWidth * 1.4 * uMineCrack.z;
  }
}
for (int index = 0; index < ${MOST_MARKS}; index += 1) {
  vec4 mineMark = uMineMarks[index];
  float mineSize = abs(mineMark.w);
  if (mineSize > 0.0) {
    float mineFar = length(vMinePoint - mineMark.xyz) / mineSize;
    if (mineFar < 1.6) {
      float mineRough = mineNoise(vMinePoint * 38.0 + float(index));
      float mineSpray = mineNoise(vMinePoint * 120.0);
      float mineInside = 1.0 - smoothstep(0.35, 1.0, mineFar + (mineRough - 0.5) * 0.9);
      float mineRing = (1.0 - smoothstep(0.8, 1.6, mineFar + (mineSpray - 0.5) * 0.8)) * smoothstep(0.5, 0.75, mineSpray);
      if (mineMark.w > 0.0) {
        diffuseColor.rgb = mix(diffuseColor.rgb, uMineDust * (0.62 + 0.6 * mineSpray), max(mineInside * 0.72, mineRing * 0.5));
        mineHeight -= mineInside * mineSize * (0.1 + 0.12 * mineRough);
      } else {
        diffuseColor.rgb *= 1.0 - 0.85 * mineInside;
        mineHeight -= mineInside * mineSize * 0.3;
      }
    }
  }
}
diffuseColor.rgb *= 1.0 - uMineLip.y * mineDark;
#ifdef STANDARD
  roughnessFactor = mix(roughnessFactor, 1.0, mineDark);
#endif
`;

export const MINE_NORMAL = `
{
  vec3 mineX = dFdx(-vViewPosition);
  vec3 mineY = dFdy(-vViewPosition);
  vec3 mineAcross = cross(mineY, normal);
  vec3 mineAlong = cross(normal, mineX);
  float mineArea = dot(mineX, mineAcross);
  vec3 mineSlope = sign(mineArea) * (clamp(dFdx(mineHeight), -0.02, 0.02) * mineAcross + clamp(dFdy(mineHeight), -0.02, 0.02) * mineAlong);
  normal = normalize(abs(mineArea) * normal - mineSlope);
}
#ifndef FLAT_SHADED
  float mineEdge = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 2.0);
#else
  float mineEdge = 0.3;
#endif
totalEmissiveRadiance += uMineGlow.rgb * uMineGlow.a * (0.05 + mineEdge);
for (int index = 0; index < ${MOST_HOT}; index += 1) {
  vec4 mineSpot = uMineHeat[index];
  if (mineSpot.w > 0.002) {
    float mineHot = length(vMinePoint - mineSpot.xyz);
    // From white over orange to a dull red as it cools.
    vec3 mineShade = mix(vec3(1.2, 0.12, 0.01), vec3(4.5, 1.6, 0.4), mineSpot.w * mineSpot.w);
    totalEmissiveRadiance += mineSpot.w * mineShade * exp(-mineHot * mineHot * 1500.0);
    totalEmissiveRadiance += smoothstep(0.9, 1.0, mineSpot.w) * vec3(0.04, 0.25, 0.32) * exp(-mineHot * 16.0);
  }
}
`;
