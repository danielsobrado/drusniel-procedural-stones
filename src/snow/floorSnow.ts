import { SNOW_CONFIG } from '../config/snowConfig';
import { SNOW_COMMON } from './snowShader';
import { TRACK_PART } from './SnowTracks';

/** Snow on the floor: its relief, the marks in it, slush, and loose snow that blows over it. */
export const FLOOR_SNOW_COMMON = `
#ifdef FLOOR_SNOW
${SNOW_COMMON}
/** Whether the ground, and the surface around the stones, are snow. */
uniform vec2 uFloorIsSnow;
/** Strength of the ridges the wind cut, and their size. */
uniform vec2 uSnowCarve;
uniform sampler2D uTrackMap;
uniform sampler2D uTrackTiles;
uniform vec4 uTrackArea;
/** Middle of the area. */
uniform vec2 uTrackMiddle;
uniform float uTrackSlush;
uniform vec3 uTrackSlushColor;
uniform vec3 uTrackSoil;
uniform float uTrackMelt;
uniform vec3 uTrackMush;
uniform vec3 uTrackMud;
uniform float uTrackPart;

const float TRACK_CLUMPS = ${TRACK_PART.clumps.toFixed(1)};
/** Steps towards the sun through the map of marks. */
const int TRACK_MARCH = 9;

/** Metres to the middle of the area, along the farther axis. */
float trackAway(vec2 place) {
  vec2 away = abs(place - uTrackMiddle);
  return max(away.x, away.y);
}

vec2 trackSpot(vec2 place) {
  return (place - uTrackMiddle) / (2.0 * uTrackArea.x) + 0.5;
}

vec2 trackAt(vec2 place) {
  return texture2D(uTrackMap, trackSpot(place)).rg;
}

bool isFineGround(vec2 place) {
  return texelFetch(uTrackTiles, ivec2(floor(trackSpot(place) * uTrackArea.z)), 0).r > 0.5;
}

/** Leaves the coarse ground open where fine ground takes its place, but for a seam under its edge. */
void openTracks(vec2 place) {
  const vec2 SEAM = vec2(0.025, -0.025);
  if (uTrackArea.x > 0.0 && uTrackPart < 0.5 && trackAway(place) < uTrackArea.x - SEAM.x &&
    isFineGround(place + SEAM.xx) && isFineGround(place + SEAM.xy) && isFineGround(place + SEAM.yx) && isFineGround(place + SEAM.yy)) {
    discard;
  }
}

/** Slope of the ridges that wind cuts into packed snow, along x and z, and their height about 0. */
vec3 snowRidges(vec2 place, float pixel) {
  vec2 wind = uSnowWind.xy;
  vec2 side = vec2(wind.y, -wind.x);
  vec2 local = vec2(dot(place, wind) * 0.3, dot(place, side)) / uSnowCarve.y;
  vec2 bent = local + (vec2(snowNoise(vec3(local * 0.4, 5.0)).x, snowNoise(vec3(local * 0.4, 11.0)).x) - 0.5) * vec2(0.8, 1.5);
  vec2 slope = vec2(0.0);
  float height = 0.0;
  float often = 1.0;
  float strength = 1.0;
  for (int layer = 0; layer < 3; layer += 1) {
    float shown = 1.0 - smoothstep(0.12, 0.4, pixel * often / uSnowCarve.y);
    if (shown <= 0.0) {
      break;
    }
    vec4 wave = snowNoise(vec3(bent * often, 30.0 + float(layer) * 9.0));
    // A blunt edge to windward and a long tail: the ridge is steep on one side only.
    float edge = smoothstep(0.22, 0.74, wave.x);
    float turn = 6.0 * sqrt(edge * (1.0 - edge)) * edge * 1.2;
    slope += wave.yz * often * turn * strength * shown * 0.25;
    height += (edge - 0.5) * strength * shown;
    often *= 2.6;
    strength *= 0.36;
  }
  vec2 there = (wind * slope.x * 0.3 + side * slope.y) * 0.14;
  float patches = smoothstep(0.3, 0.6, snowNoise(vec3(place * 0.11, 3.0)).x);
  return vec3(there, height) * mix(0.35, 1.0, patches);
}

/** Loose snow running over the ground in long thin streams. */
float snowStream(vec2 place, float pixel) {
  vec2 wind = uSnowWind.xy;
  vec2 local = vec2(dot(place, wind) - uSnowWind.z, dot(place, vec2(wind.y, -wind.x)));
  local.y += (snowNoise(vec3(local * vec2(0.12, 0.2), 2.0)).x - 0.5) * 3.0;
  float gust = smoothstep(0.35, 0.7, snowNoise(vec3(local * vec2(0.07, 0.1) + 7.0, uSnowWind.z * 0.05)).x);
  float thread = snowNoise(vec3(local * vec2(0.45, 2.6), uSnowWind.z * 0.12)).x * 0.6 +
    snowNoise(vec3(local * vec2(1.1, 7.0), 4.0 + uSnowWind.z * 0.2)).x * 0.4;
  return smoothstep(0.42, 0.8, thread) * gust * uSnowBody.w;
}
float snowVeil = 0.0;
uniform float uFloorSand;
float sandVeil = 0.0;
/** Standing water, which mirrors the sky. */
float snowPool = 0.0;
#endif
`;

/** Reads the marks at a place: slope of their walls, how pressed and deep they are, and whether the sun gets in. */
const READ_MARKS = `
    vec2 mark = trackAt(place);
    float reach = max(uTrackArea.y, snowPixel * 0.5);
    cut = vec2(
      trackAt(place + vec2(reach, 0.0)).x - trackAt(place - vec2(reach, 0.0)).x,
      trackAt(place + vec2(0.0, reach)).x - trackAt(place - vec2(0.0, reach)).x
    ) / (2.0 * reach);
    // Coarse views would only sparkle on the finest edges.
    cut *= 1.0 / (1.0 + length(cut) * 0.25);
    float around = textureLod(uTrackMap, trackSpot(place), 4.5).r;
    snowPress = mark.y;
    snowPit = clamp((around - mark.x) / (uTrackArea.w * 0.7) + mark.y * 0.25, 0.0, 1.0);
    #if NUM_DIR_LIGHTS > 0
      vec3 towards = inverseTransformDirection(directionalLights[0].direction, viewMatrix);
      float level = max(length(towards.xz), 0.05);
      float climb = towards.y / level;
      float stride = min(uTrackArea.w * 1.7 / max(climb, 0.12), 1.1) / float(TRACK_MARCH);
      float hidden = 0.0;
      for (int step = 1; step <= TRACK_MARCH; step += 1) {
        float gone = stride * float(step);
        float over = trackAt(place + towards.xz / level * gone).x - (mark.x + gone * climb);
        hidden = max(hidden, over / (0.012 + gone * 0.09));
      }
      snowSun = 1.0 - clamp(hidden, 0.0, 1.0);
    #endif
`;

export const FLOOR_SNOW_START = `
#ifdef FLOOR_SNOW
openTracks(vFloorPosition.xz);
#endif
`;

/** Runs after the floor has its colour, slope and roughness, and lays snow over them. */
export const FLOOR_SNOW_COLOR = `
#ifdef FLOOR_SNOW
snowShare = max(mix(uFloorIsSnow.x, uFloorIsSnow.y, floorApron), floorSnow) * (1.0 - floorBankWet);
if (snowShare > 0.0) {
  snowPlace = vFloorPosition;
  float snowPixel = max(length(dFdx(vFloorPosition)), length(dFdy(vFloorPosition)));
  vec2 place = vFloorPosition.xz;
  vec2 cut = vec2(0.0);
  float wet = 0.0;
  float mush = 0.0;
  float pool = 0.0;
  if (uTrackArea.x > 0.0 && uTrackPart < TRACK_CLUMPS && trackAway(place) < uTrackArea.x - 0.1) {
${READ_MARKS}    float soaked = snowNoise(vec3(place * 1.1, 6.0)).x * 0.6 + snowNoise(vec3(place * 4.3, 8.0)).x * 0.4;
    wet = smoothstep(0.0, 0.16, mark.y * 0.9 - 1.0 + uTrackSlush * 0.75 + (soaked - 0.5) * 0.9) * step(0.001, uTrackSlush);
    if (uTrackMelt > 0.0) {
      float sunk = clamp(-mark.x / uTrackArea.w, 0.0, 1.5);
      float damp = mark.y * 0.5 + sunk * 0.6 + (soaked - 0.5) * 0.7 - 1.0 + uTrackSlush;
      mush = smoothstep(-0.12, 0.55, damp) * uTrackMelt;
      pool = smoothstep(0.5, 0.58, damp + (snowNoise(vec3(place * 9.0, 21.0)).x - 0.5) * 0.12) * uTrackMelt;
      wet *= 1.0 - uTrackMelt;
    }
    snowPit *= 1.0 - max(wet, mush);
  }
  vec3 grain = snowSlope(vFloorPosition, snowPixel);
  vec3 snowTilt = -grain;
  if (uTrackPart < TRACK_CLUMPS) {
    snowTilt = -vec3(grain.x, 0.0, grain.z) * (1.0 - 0.45 * snowPress);
    if (uSnowCarve.x > 0.0) {
      vec3 ridges = snowRidges(place, snowPixel);
      snowTilt -= vec3(ridges.x, 0.0, ridges.y) * uSnowCarve.x * 3.2 * (1.0 - snowPress);
      snowPit = max(snowPit, clamp(-ridges.z * uSnowCarve.x * 0.5, 0.0, 0.4));
    }
  }
  if (uSnowBody.w > 0.0) {
    snowVeil = snowStream(place, snowPixel) * (1.0 - 0.6 * snowPit);
    snowTilt *= 1.0 - 0.8 * snowVeil;
  }
  snowTilt -= vec3(cut.x, 0.0, cut.y);
  vec3 lying = snowColor(vFloorPosition) * (1.0 - floorField.g * uFloorOcclusion * 0.35);
  float glazed = uSnowBody.z * smoothstep(0.35, 0.65, snowNoise(vFloorPosition * 1.7 + 40.0).x);
  float snowRough = mix(0.86, 0.34, max(glazed, snowPress * 0.35));
  // Slush lies level and shows the ground where it is thinnest.
  float bare = smoothstep(0.45, 1.0, wet) * smoothstep(0.42, 0.62, snowNoise(vec3(place * 2.3, 14.0)).x);
  lying = mix(lying, mix(uTrackSlushColor, uTrackSoil, bare), wet);
  snowRough = mix(snowRough, 0.13, wet);
  snowTilt *= 1.0 - 0.82 * wet;
  if (mush > 0.0) {
    // Snow turns to grey mush that mud is stirred into, and water stands where it is deepest.
    float stirred = smoothstep(0.4, 0.68, snowNoise(vec3(place * 3.1, 14.0)).x * 0.6 + snowNoise(vec3(place * 13.0, 17.0)).x * 0.4);
    float crumbs = snowNoise(vec3(place * 47.0, 25.0)).x;
    vec3 soft = mix(uTrackMush * mix(0.75, 1.2, crumbs), uTrackMud, stirred * smoothstep(0.15, 0.8, mush));
    lying = mix(lying, soft, mush * 0.9);
    snowRough = mix(snowRough, 0.42, mush);
    lying = mix(lying, uTrackMud * 0.45, pool);
    snowRough = mix(snowRough, 0.045, pool);
    snowTilt *= 1.0 - 0.97 * pool;
    wet = max(wet, max(mush * 0.75, pool));
    snowPool = pool;
  }
  floorPuddle = max(floorPuddle, max(wet, glazed * 0.5));
  diffuseColor.rgb = mix(diffuseColor.rgb, lying, snowShare);
  floorRoughness = mix(floorRoughness, snowRough, snowShare);
  floorTilt = mix(floorTilt, floorRipple + snowTilt, snowShare);
  snowShare *= 1.0 - wet;
}
if (uFloorSand > 0.0) {
  // Sand keeps the look of the floor; marks, shade in them and the blown stream are laid over it.
  float sandy = uFloorSand * (1.0 - snowShare) * (1.0 - floorBankWet);
  float snowPixel = max(length(dFdx(vFloorPosition)), length(dFdy(vFloorPosition)));
  vec2 place = vFloorPosition.xz;
  vec2 cut = vec2(0.0);
  if (uTrackArea.x > 0.0 && trackAway(place) < uTrackArea.x - 0.1) {
${READ_MARKS}
    diffuseColor.rgb *= mix(1.0, (1.0 - ${SNOW_CONFIG.sand.packed.toFixed(3)} * snowPress) * mix(0.5, 1.0, snowSun), sandy);
    // Ripples are trodden flat.
    floorTilt = mix(floorTilt, floorTilt * (1.0 - 0.8 * snowPress), sandy) - vec3(cut.x, 0.0, cut.y) * sandy;
  }
  if (uSnowBody.w > 0.0) {
    sandVeil = snowStream(place, snowPixel) * (1.0 - 0.6 * snowPit) * sandy;
    diffuseColor.rgb = mix(diffuseColor.rgb, min(diffuseColor.rgb * ${SNOW_CONFIG.sand.stream.toFixed(3)} + 0.03, vec3(1.0)), sandVeil);
    floorTilt *= 1.0 - 0.75 * sandVeil;
  }
}
#endif
`;

/** Runs on the finished light. */
export const FLOOR_SNOW_OUTPUT = `
#if defined(FLOOR_SNOW) && defined(RE_IndirectDiffuse)
if (snowPool > 0.0) {
  float poolFacing = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
  float poolMirror = 0.1 + 0.9 * pow(1.0 - poolFacing, 3.0);
  vec2 poolDrift = vec2(snowNoise(vec3(vFloorPosition.xz * vec2(1.3, 2.1), 33.0)).x, snowNoise(vec3(vFloorPosition.xz * 5.0, 37.0)).x);
  outgoingLight = mix(outgoingLight, irradiance * RECIPROCAL_PI * (0.7 + 0.5 * poolDrift.x + 0.2 * poolDrift.y), poolMirror * snowPool);
}
#endif
#if defined(FLOOR_SNOW) && NUM_DIR_LIGHTS > 0
if (snowVeil > 0.0) {
  float streamHigh = max(inverseTransformDirection(directionalLights[0].direction, viewMatrix).y, 0.0);
  vec3 stream = uSnowDry * (directionalLights[0].color * (0.2 + 0.8 * streamHigh) * snowOpen * RECIPROCAL_PI) + reflectedLight.indirectDiffuse;
  outgoingLight = mix(outgoingLight, stream, snowVeil * snowShare * 0.75);
}
#endif
`;
