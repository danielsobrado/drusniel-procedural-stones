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
varying vec3 vFloorPosition;
varying vec3 vFloorNormal;

float floorRoughness = 0.95;
vec3 floorTilt = vec3(0.0);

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

const vec3 FLOOR_SNOW_COLOR = vec3(0.8, 0.86, 0.92);
`;

export const FLOOR_COLOR = `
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
floorColor = mix(floorColor, FLOOR_SNOW_COLOR, floorSnow);
floorRoughness = mix(floorRoughness, 0.75, floorSnow);
floorSlope *= 1.0 - floorSnow * 0.8;

floorColor *= mix(1.0, floorArm.r, 0.85 * (1.0 - floorSnow));
floorColor *= 1.0 - floorField.g * uFloorOcclusion * 0.75;
floorTilt = vec3(floorSlope.x, 0.0, -floorSlope.y) * uFloorNormalStrength;
float floorAway = smoothstep(uFloorShade.y, uFloorShade.z, length(vFloorPosition.xz));
diffuseColor.rgb = floorColor * uFloorBrightness *
  (1.0 - uFloorShade.x * floorAway * (1.0 - uFloorShade.w));
`;

export const FLOOR_NORMAL = `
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
