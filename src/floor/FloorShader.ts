import { DUNE_SHADER } from './Dunes';
import { FLOOR_SNOW_COLOR, FLOOR_SNOW_COMMON, FLOOR_SNOW_START } from '../snow/floorSnow';

/** Floor surface: anti-tiled maps, a second surface around stones, wetness and snow. */

export const FLOOR_VERTEX_COMMON = `
varying vec3 vFloorPosition;
varying vec3 vFloorNormal;
`;

export const FLOOR_VERTEX = `
vFloorPosition = (modelMatrix * vec4(transformed, 1.0)).xyz;
vFloorNormal = normalize(mat3(modelMatrix) * objectNormal);
`;

export const FLOOR_FRAGMENT_COMMON = `
uniform sampler2D uFloorField;
uniform sampler2D uFloorColor;
uniform sampler2D uFloorNormal;
uniform sampler2D uFloorArm;
uniform sampler2D uFloorApronColor;
uniform sampler2D uFloorApronNormal;
uniform sampler2D uFloorApronArm;
uniform float uFloorExtent;
uniform float uFloorTile;
uniform float uFloorNormalStrength;
uniform float uFloorWetness;
uniform float uFloorOcclusion;
uniform float uFloorSnow;
uniform float uFloorVariation;
uniform float uFloorBrightness;
/** Amount, start and end radius, and the darkest share of light. */
uniform vec4 uFloorShade;
uniform float uFloorWear;
/** Colour cast and its amount. */
uniform vec4 uFloorTint;
/** Depth, spacing and wind direction. */
uniform vec4 uFloorRipples;
/** Depth of the crust the wind carves. */
uniform float uFloorCrust;
/** Whether there is water, and its level. */
uniform vec2 uFloorShore;
varying vec3 vFloorPosition;
varying vec3 vFloorNormal;

float floorRoughness = 0.95;
vec3 floorTilt = vec3(0.0);
float floorBankWet = 0.0;

float floorHash(vec2 p) {
  vec3 q = fract(p.xyx * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float floorNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(floorHash(i), floorHash(i + vec2(1.0, 0.0)), u.x),
    mix(floorHash(i + vec2(0.0, 1.0)), floorHash(i + vec2(1.0)), u.x),
    u.y
  );
}

/** One train of ripples: slope along its own direction, and height about 0. */
vec2 rippleTrain(float phase) {
  // Two pixels or more to a ripple, or none at all.
  float sharp = 1.0 - smoothstep(0.12, 0.42, fwidth(phase));
  float turn = phase * 6.28318;
  // The lee side is the steeper one.
  float bent = turn + 0.55 * sin(turn);
  return vec2(cos(bent) * (1.0 + 0.55 * cos(turn)), sin(bent)) * sharp;
}

/**
 * Wind ripples: slope along x and z, and height. Two trains at a slight angle, each
 * strong where the other is weak, so that crests fork, end and start again.
 */
vec3 floorRipples(vec2 point) {
  vec2 wind = uFloorRipples.zw;
  vec2 side = vec2(wind.y, -wind.x);
  vec2 local = vec2(dot(point, wind), dot(point, side)) / uFloorRipples.y;
  // The wind turns, and drops, round the ground's own bumps.
  float wander = floorNoise(local * vec2(0.035, 0.022) + 4.0) * 5.0 + floorNoise(local * vec2(0.13, 0.08)) * 1.7;
  float share = smoothstep(0.35, 0.65, floorNoise(local * vec2(0.17, 0.055) + 17.0));
  vec2 lean = vec2(0.97, 0.24);
  vec2 first = rippleTrain(local.x + wander);
  vec2 second = rippleTrain(dot(local, vec2(lean.x, -lean.y)) * 0.83 + wander * 1.15 + 0.4);
  float calm = smoothstep(0.22, 0.6, floorNoise(local * vec2(0.05, 0.03) + 41.0));
  float broken = 0.45 + 0.55 * smoothstep(0.3, 0.6, floorNoise(local * vec2(0.6, 0.12) + 7.0));
  float depth = (0.15 + 0.85 * calm) * broken;
  vec2 along = wind * first.x * (1.0 - share) + (wind * lean.x - side * lean.y) * second.x * share;
  return vec3(along * 0.2, mix(first.y, second.y, share)) * depth;
}

float crustHeight(vec2 place) {
  float plates = floorNoise(place) * 0.6 + floorNoise(place * 2.3 + 5.0) * 0.4;
  float low = floorNoise(place * 0.4 + 60.0);
  return smoothstep(0.0, 0.34, plates - 0.25) * 0.4 + smoothstep(0.0, 0.2, plates - 0.45) * 0.3 + low * 0.3;
}

${DUNE_SHADER}
/** Slope of the dunes along x and z. */
vec2 duneSlope(vec2 point) {
  float reach = clamp(length(fwidth(point)) * 0.5, 0.05, 1.0);
  float here = duneHeight(point);
  return vec2(
    duneHeight(point + vec2(reach, 0.0)) - here,
    duneHeight(point + vec2(0.0, reach)) - here
  ) / reach;
}

const vec3 FLOOR_SNOW_WHITE = vec3(0.8, 0.86, 0.92);
${FLOOR_SNOW_COMMON}`;

export const FLOOR_COLOR = `
${FLOOR_SNOW_START}
vec2 floorUv = vFloorPosition.xz / uFloorTile;
vec2 floorFieldUv = vFloorPosition.xz / (2.0 * uFloorExtent) + 0.5;
float floorInside = step(max(abs(floorFieldUv.x - 0.5), abs(floorFieldUv.y - 0.5)), 0.5);
vec4 floorField = texture2D(uFloorField, floorFieldUv) * floorInside;

vec3 floorColor = texture2D(uFloorColor, floorUv).rgb;
vec3 floorArm = texture2D(uFloorArm, floorUv).rgb;
vec2 floorSlope = texture2D(uFloorNormal, floorUv).xy * 2.0 - 1.0;

// A turned, larger copy takes over with distance, where the repeat would show.
float floorFar = smoothstep(4.0, 30.0, distance(cameraPosition, vFloorPosition) / uFloorTile * 2.0);
vec2 floorWideUv = mat2(0.8, 0.6, -0.6, 0.8) * floorUv * 0.23;
vec3 floorWide = texture2D(uFloorColor, floorWideUv).rgb;
vec3 floorMean = textureLod(uFloorColor, floorUv, 9.0).rgb;
floorColor = mix(floorColor, mix(floorWide, floorMean, 0.45), floorFar * uFloorVariation);
// Drawn ripples take the place of those in the map.
float floorDrawn = min(uFloorRipples.x * 3.0, 1.0);
floorColor = mix(floorColor, floorMean, floorDrawn);
floorSlope *= 1.0 - floorDrawn;
float floorLand = floorNoise(vFloorPosition.xz * 0.043 + 3.0) * 0.6 + floorNoise(vFloorPosition.xz * 0.13) * 0.4;
floorColor *= mix(
  vec3(1.0),
  mix(vec3(0.66, 0.66, 0.5), vec3(1.25, 1.08, 0.8), smoothstep(0.25, 0.75, floorLand)),
  uFloorVariation * (0.35 + 0.65 * floorFar)
);

// Grazed turf: straw and moss tones in patches, worn through in places.
float floorPatch = floorNoise(vFloorPosition.xz * 0.55 + 11.0) * 0.5 +
  floorNoise(vFloorPosition.xz * 1.9) * 0.3 + floorNoise(vFloorPosition.xz * 6.7) * 0.2;
// Cropped tussocks: lit crowns over dark gaps.
float floorTussock = floorNoise(vFloorPosition.xz * 3.3) * 0.55 + floorNoise(vFloorPosition.xz * 9.1) * 0.45;
floorColor *= mix(1.0, mix(0.45, 1.3, smoothstep(0.25, 0.65, floorTussock)), uFloorWear);
float floorTone = dot(floorColor, vec3(0.3, 0.6, 0.1));
floorColor = mix(
  floorColor,
  floorTone * mix(vec3(1.0, 1.02, 0.42), vec3(1.65, 1.45, 0.72), smoothstep(0.38, 0.66, floorPatch)),
  uFloorWear * 0.85
);

float floorMacro = floorNoise(vFloorPosition.xz * 0.23) * 0.6 +
  floorNoise(vFloorPosition.xz * 0.71 + 7.3) * 0.4;
floorColor *= mix(1.0, mix(0.8, 1.18, floorMacro), uFloorVariation);

// Banks are seen face on, where a map laid from above would smear.
float floorSteep = smoothstep(0.12, 0.4, 1.0 - vFloorNormal.y) * uFloorVariation;
float floorClump = floorNoise(vFloorPosition.xz * 5.3 + vFloorPosition.y * 4.1);
if (floorSteep > 0.0) {
  // The bank is backdrop: soft masses of growth and litter, as if out of focus.
  float floorMass = floorNoise(vec2(vFloorPosition.x + vFloorPosition.z * 0.4, vFloorPosition.y * 1.6) * 1.1) * 0.6 +
    floorNoise(vec2(vFloorPosition.x - vFloorPosition.z * 0.6, vFloorPosition.y) * 2.7 + 9.0) * 0.4;
  vec3 floorLitter = textureLod(uFloorApronColor, floorUv, 9.0).rgb;
  vec3 floorBank = mix(floorLitter * 0.5, floorMean, 0.35 + 0.4 * floorMass) *
    mix(0.45, 0.95, smoothstep(0.2, 0.8, floorMass));
  floorColor = mix(floorColor, floorBank, floorSteep);
  floorArm = mix(floorArm, vec3(1.0, 1.0, 0.5), floorSteep);
  floorSlope *= 1.0 - floorSteep;
}

// Under dense shaded growth the map is only the gaps between plants.
floorColor = mix(floorColor, floorMean * mix(0.3, 1.05, floorClump), uFloorShade.x * 0.8 * (1.0 - floorSteep));

vec3 floorApronArm = texture2D(uFloorApronArm, floorUv).rgb;
float floorBare = smoothstep(0.62, 0.8, floorLand * 0.5 + floorNoise(vFloorPosition.xz * 0.9) * 0.5) *
  0.45 * uFloorVariation * step(0.01, uFloorShade.x + uFloorWear);
float floorApronEdge = max(floorField.b * 1.5, floorBare * 1.6) - 0.35 +
  (floorNoise(vFloorPosition.xz * 2.7) - 0.5) * 0.7 +
  (floorApronArm.b - floorArm.b) * 0.5;
float floorApron = smoothstep(0.0, 0.22 + uFloorWear * 0.5, floorApronEdge) * step(0.001, floorField.b + floorBare);
floorColor = mix(floorColor, texture2D(uFloorApronColor, floorUv).rgb, floorApron);
floorArm = mix(floorArm, floorApronArm, floorApron);
floorSlope = mix(
  floorSlope,
  texture2D(uFloorApronNormal, floorUv).xy * 2.0 - 1.0,
  floorApron
);

float floorPuddle = smoothstep(
  0.0,
  0.18,
  uFloorWetness * 1.15 - floorArm.b * 0.55 - floorMacro * 0.6
) * step(0.001, uFloorWetness);
floorColor *= mix(1.0, 0.5, max(floorPuddle, uFloorWetness * 0.6));
floorRoughness = mix(floorArm.g, 0.06, floorPuddle);
floorRoughness = mix(floorRoughness, floorRoughness * 0.7, uFloorWetness);
floorSlope *= 1.0 - floorPuddle * 0.95;

float floorSnow = smoothstep(
  0.0,
  0.2,
  uFloorSnow * 1.45 - floorArm.b * 0.35 - floorMacro * 0.45 - (1.0 - vFloorNormal.y) * 1.4
) * step(0.001, uFloorSnow);
floorColor = mix(floorColor, FLOOR_SNOW_WHITE, floorSnow);
floorRoughness = mix(floorRoughness, 0.75, floorSnow);
floorSlope *= 1.0 - floorSnow * 0.8;

vec3 floorRipple = vec3(0.0);
if (uFloorRipples.x > 0.0) {
  vec3 ripple = floorRipples(vFloorPosition.xz);
  float rippleDepth = uFloorRipples.x * (1.0 - floorApron) * smoothstep(0.6, 0.85, vFloorNormal.y);
  floorRipple = vec3(ripple.x, 0.0, ripple.y) * -rippleDepth;
  floorColor *= 1.0 + ripple.z * 0.2 * rippleDepth;
}
if (uFloorCrust > 0.0) {
  // Plates of packed snow or sand: a cut edge to windward, a long smooth tail behind.
  vec2 crustWind = uFloorRipples.zw;
  vec2 crustPlace = vec2(dot(vFloorPosition.xz, crustWind) * 0.55, dot(vFloorPosition.xz, vec2(crustWind.y, -crustWind.x)) * 1.7);
  crustPlace.y += floorNoise(crustPlace * 0.6 + 31.0) * 1.6;
  float crustReach = max(length(fwidth(vFloorPosition.xz)), 0.03);
  float crustHere = crustHeight(crustPlace);
  vec2 crustSlope = vec2(
    crustHeight(crustPlace + vec2(crustReach * 0.55, 0.0)) - crustHere,
    crustHeight(crustPlace + vec2(0.0, crustReach * 1.7)) - crustHere
  ) / crustReach;
  float crustFade = uFloorCrust / (1.0 + crustReach * 6.0);
  floorRipple -= (vec3(crustWind.x, 0.0, crustWind.y) * crustSlope.x +
    vec3(crustWind.y, 0.0, -crustWind.x) * crustSlope.y) * 0.16 * crustFade;
  float crustGrain = floorNoise(vFloorPosition.xz * 38.0) * 0.5 + floorNoise(vFloorPosition.xz * 91.0) * 0.5 - 0.5;
  floorColor *= 1.0 + ((crustHere - 0.5) * 0.16 + crustGrain * 0.12 * exp(-crustReach * 40.0)) * uFloorCrust;
}
floorColor = mix(floorColor, dot(floorColor, vec3(0.2126, 0.7152, 0.0722)) * uFloorTint.rgb, uFloorTint.a * (1.0 - floorSnow));

floorColor *= mix(1.0, floorArm.r, 0.85 * (1.0 - floorSnow));
floorColor *= 1.0 - floorField.g * uFloorOcclusion * 0.75;
if (uFloorShore.x > 0.0) {
  // Water keeps a dark band of the bank bare.
  float shoreRise = vFloorPosition.y - uFloorShore.y + (floorNoise(vFloorPosition.xz * 1.7) - 0.5) * 0.16 +
    (floorNoise(vFloorPosition.xz * 7.0) - 0.5) * 0.06;
  float shoreWet = 1.0 - smoothstep(0.05, 0.17, shoreRise);
  vec3 shoreBed = vec3(0.05, 0.06, 0.065) * (0.6 + 0.8 * floorNoise(vFloorPosition.xz * vec2(9.0, 14.0)));
  floorColor = mix(floorColor, shoreBed, shoreWet * 0.92);
  floorRoughness = mix(floorRoughness, 0.45, shoreWet);
  floorBankWet = shoreWet;
}
floorTilt = vec3(floorSlope.x, 0.0, -floorSlope.y) * uFloorNormalStrength + floorRipple;
float floorAway = smoothstep(uFloorShade.y, uFloorShade.z, length(vFloorPosition.xz));
diffuseColor.rgb = floorColor * uFloorBrightness *
  (1.0 - uFloorShade.x * floorAway * (1.0 - uFloorShade.w));
${FLOOR_SNOW_COLOR}`;

export const FLOOR_NORMAL = `
if (uFloorDunes.x > 0.0) {
  vec2 floorDune = duneSlope(vFloorPosition.xz);
  vec3 floorDuneNormal = normalize(vec3(-floorDune.x, 1.0, -floorDune.y));
  float floorDuneShare = smoothstep(1.2, 2.4, length(vFloorPosition.xz) / uFloorStage);
  normal = normalize(mix(normal, (viewMatrix * vec4(floorDuneNormal, 0.0)).xyz, floorDuneShare));
}
normal = normalize(normal + (viewMatrix * vec4(floorTilt, 0.0)).xyz);
`;

/** Dry ground does not mirror the sky; puddles and wet soil do. */
export const FLOOR_MATTE = `
{
  float floorSheen = clamp(0.15 + uFloorWetness + floorPuddle, 0.0, 1.0);
  material.specularColor *= floorSheen;
  material.specularColorBlended *= floorSheen;
  material.specularF90 *= floorSheen;
}
`;

export const FLOOR_ROUGHNESS = `
roughnessFactor = floorRoughness;
`;
