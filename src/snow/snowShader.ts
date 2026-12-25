/**
 * Snow for any lit surface. A material sets `snowShare`, and may set how pressed, deep and
 * sunlit it is; light, grain and glints follow. Uniforms are shared, so all snow agrees.
 */
export const SNOW_COMMON = `
/** Fluff, glow, sheen and streaming. */
uniform vec4 uSnowBody;
uniform vec3 uSnowDry;
uniform vec3 uSnowPressed;
/** What is left of white light after a way through snow. */
uniform vec3 uSnowGlow;
/** Strength and frequency of the grain, strength of the pillows, and layers of grain to draw. */
uniform vec4 uSnowRelief;
/** Amount and size of the glints. */
uniform vec2 uSnowSparkle;
/** Direction of the wind, and metres it has blown. */
uniform vec3 uSnowWind;

/** How much of the surface is snow, how pressed it is, how deep in a hollow, and what share of the sun reaches it. */
float snowShare = 0.0;
float snowPress = 0.0;
float snowPit = 0.0;
float snowSun = 1.0;
/** Share of the sun that shadows leave, once it has been lit. */
float snowOpen = 1.0;
/** The same, after the slope has taken its part. */
float snowLit = 1.0;
vec3 snowPlace = vec3(0.0);

float snowHash(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}

vec3 snowHash3(vec3 p) {
  p = fract(p * vec3(0.1031, 0.103, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}

/** Smooth noise about one half, with its slope. */
vec4 snowNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 w = fract(p);
  vec3 u = w * w * w * (w * (w * 6.0 - 15.0) + 10.0);
  vec3 du = 30.0 * w * w * (w * (w - 2.0) + 1.0);
  float a = snowHash(i);
  float b = snowHash(i + vec3(1.0, 0.0, 0.0));
  float c = snowHash(i + vec3(0.0, 1.0, 0.0));
  float d = snowHash(i + vec3(1.0, 1.0, 0.0));
  float e = snowHash(i + vec3(0.0, 0.0, 1.0));
  float f = snowHash(i + vec3(1.0, 0.0, 1.0));
  float g = snowHash(i + vec3(0.0, 1.0, 1.0));
  float h = snowHash(i + vec3(1.0));
  float k1 = b - a;
  float k2 = c - a;
  float k3 = e - a;
  float k4 = a - b - c + d;
  float k5 = a - c - e + g;
  float k6 = a - b - e + f;
  float k7 = -a + b + c - d + e - f - g + h;
  return vec4(
    a + k1 * u.x + k2 * u.y + k3 * u.z + k4 * u.x * u.y + k5 * u.y * u.z + k6 * u.z * u.x + k7 * u.x * u.y * u.z,
    du * vec3(
      k1 + k4 * u.y + k6 * u.z + k7 * u.y * u.z,
      k2 + k5 * u.z + k4 * u.x + k7 * u.z * u.x,
      k3 + k6 * u.x + k5 * u.y + k7 * u.x * u.y
    )
  );
}

/** Turns every layer of noise another way, so that no grid shows through. */
const mat3 SNOW_TURN = mat3(0.36, 0.48, -0.8, -0.8, 0.6, 0.0, 0.48, 0.64, 0.6);

vec4 snowTurned(vec3 place) {
  vec4 noise = snowNoise(SNOW_TURN * place);
  return vec4(noise.x, noise.yzw * SNOW_TURN);
}

/** Slope of pillows and grain at a place, each gone before it is finer than the picture. */
vec3 snowSlope(vec3 place, float pixel) {
  vec4 broad = snowTurned(place * 0.55 + 3.0);
  vec3 slope = (broad.yzw * 0.6 + snowTurned(place.zxy * 1.45 + 9.0).zwy * 0.4) * uSnowRelief.z * 0.22;
  float often = uSnowRelief.y * 0.34;
  // Wind leaves some stretches smoother than others.
  float strength = uSnowRelief.x * 0.36 * mix(0.35, 1.25, smoothstep(0.25, 0.75, broad.x));
  vec3 lumps = vec3(0.0);
  for (float layer = 0.0; layer < 3.0; layer += 1.0) {
    float shown = 1.0 - smoothstep(0.2, 0.6, pixel * often);
    if (layer >= uSnowRelief.w || shown <= 0.0) {
      break;
    }
    lumps += snowTurned(place * often + layer * 17.0).yzw * strength * shown;
    often *= 2.9;
    strength *= 0.8;
  }
  // Loose snow slides before it gets steep, which keeps a low sun from picking out single dents.
  return slope + lumps / (1.0 + 2.4 * length(lumps));
}

vec3 snowColor(vec3 place) {
  float mottle = snowNoise(place * vec3(0.8, 1.6, 0.8) + 21.0).x - 0.5;
  return mix(uSnowDry, uSnowPressed, clamp(snowPress, 0.0, 1.0)) * (1.0 + mottle * 0.07);
}
`;

/** Follows three's physical lighting functions and takes over direct light where there is snow. */
export const SNOW_LIGHTING = `
/** Rough diffuse light that keeps its energy (Portsmouth, Kutz and Hill, EON), relative to a matte surface. */
vec3 snowDiffuse(float light, float view, float between, float rough, vec3 albedo) {
  const float FIRST = 0.287793;
  const float SECOND = 0.072488;
  float s = between - light * view;
  float spread = s > 0.0 ? s / max(max(light, view), 1e-3) : s;
  float once = 1.0 / (1.0 + FIRST * rough);
  vec2 edge = 1.0 - vec2(light, view);
  vec2 lost = edge * (0.0571085289 + edge * (0.491881867 + edge * (-0.332181442 + edge * 0.0714429953)));
  vec2 escaped = (1.0 + rough * lost) * once;
  float mean = once * (1.0 + SECOND * rough);
  vec3 again = albedo * mean / (1.0 - albedo * (1.0 - mean));
  return once * (1.0 + rough * spread) +
    again * max(1.0 - escaped.x, 0.0) * max(1.0 - escaped.y, 0.0) / max(1.0 - mean, 1e-4);
}

/**
 * Glints: one crystal to a cell, at a random spot and angle, that lights up while it mirrors the sun.
 * Cells grow with distance, so a glint stays about a pixel wide.
 */
float snowGlints(vec3 place, vec3 halfway, vec3 normal, float pixel) {
  float level = log2(max(pixel * 5.0 / uSnowSparkle.y, 0.005));
  float lower = floor(level);
  float share = level - lower;
  float found = 0.0;
  for (float step = 0.0; step < 2.0; step += 1.0) {
    float cell = exp2(lower + step) * uSnowSparkle.y;
    vec3 spot = place / cell;
    vec3 id = floor(spot);
    vec3 roll = snowHash3(id + step * 13.0);
    vec3 from = fract(spot) - (0.25 + 0.5 * roll);
    from -= normal * dot(from, normal);
    vec3 facet = normalize(normal * 0.9 + (snowHash3(id + 71.0) - 0.5) * 2.2);
    float turned = smoothstep(0.972, 0.996, dot(facet, halfway)) * (0.15 + 1.7 * roll.x * roll.x);
    float radius = 0.09 + 0.09 * roll.z * roll.z;
    found += (1.0 - smoothstep(radius * 0.3, radius, length(from))) * turned * (step < 0.5 ? 1.0 - share : share);
  }
  return found;
}

void snowDirect(
  const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir,
  const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight
) {
  if (snowShare <= 0.0) {
    RE_Direct_Physical(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
    return;
  }
  ReflectedLight plain = ReflectedLight(vec3(0.0), vec3(0.0), vec3(0.0), vec3(0.0));
  RE_Direct_Physical(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, plain);
  #if NUM_DIR_LIGHTS > 0
    vec3 sun = directionalLights[0].color;
  #else
    vec3 sun = directLight.color;
  #endif
  float open = clamp(dot(directLight.color, vec3(1.0)) / max(dot(sun, vec3(1.0)), 1e-4), 0.0, 1.0) * snowSun;
  snowOpen = open;
  float facing = dot(geometryNormal, directLight.direction);
  float view = clamp(dot(geometryNormal, geometryViewDir), 0.03, 1.0);
  float loose = 1.0 - 0.7 * clamp(snowPress, 0.0, 1.0);
  // Blue goes farthest through snow: it reaches round forms and into the edges of shadows.
  vec3 reach = uSnowGlow * uSnowBody.y;
  vec3 round = clamp((facing + reach * 0.2) / (1.0 + reach * 0.2), 0.0, 1.0);
  vec3 passed = pow(vec3(open), 1.0 / (1.0 + reach * 0.7));
  float lit = clamp(facing, 0.0, 1.0);
  vec3 rough = snowDiffuse(max(lit, 0.03), view, dot(directLight.direction, geometryViewDir), uSnowBody.x * loose, material.diffuseContribution);
  // Skylight and haze soften what a bare sun would show at the very rim.
  rough = min(rough, vec3(1.9));
  vec3 diffuse = sun * passed * round * rough * BRDF_Lambert(material.diffuseContribution);
  snowLit = open * lit;
  float dark = 1.0 - snowLit;
  float high = inverseTransformDirection(directLight.direction, viewMatrix).y;
  diffuse += sun * uSnowGlow * uSnowBody.y * (0.022 + 0.05 * snowPit) * dark * smoothstep(-0.05, 0.4, high);
  reflectedLight.directDiffuse += mix(plain.directDiffuse, diffuse, snowShare);
  reflectedLight.directSpecular += plain.directSpecular * mix(1.0, snowSun, snowShare);
  if (uSnowSparkle.x > 0.0 && open * lit > 0.02) {
    vec3 halfway = inverseTransformDirection(normalize(directLight.direction + geometryViewDir), viewMatrix);
    vec3 normalInWorld = inverseTransformDirection(geometryNormal, viewMatrix);
    float pixel = max(length(dFdx(snowPlace)), length(dFdy(snowPlace)));
    float glint = snowGlints(snowPlace, halfway, normalInWorld, min(pixel, 0.4));
    reflectedLight.directSpecular += sun * glint * open * smoothstep(0.0, 0.25, lit) * uSnowSparkle.x * snowShare * loose * 2.4;
  }
}
#undef RE_Direct
#define RE_Direct snowDirect
`;

/** Skylight in hollows has been through snow as well. */
export const SNOW_AMBIENT = `
if (snowShare > 0.0) {
  // Shade is lit by the sky and by light that has crossed the snow, never by plain grey.
  float snowShade = snowShare * (1.0 - smoothstep(0.0, 0.3, snowLit)) * min(uSnowBody.y, 1.0);
  reflectedLight.indirectDiffuse *= mix(vec3(1.0), uSnowGlow * 1.25, snowShade * 0.45);
  float snowDeep = snowShare * clamp(snowPit, 0.0, 1.0);
  reflectedLight.indirectDiffuse *= mix(vec3(1.0), mix(vec3(0.5), uSnowGlow, min(uSnowBody.y, 1.0)) * 0.9, snowDeep * 0.75);
}
`;

const LIGHT_CHUNK = '#include <lights_physical_pars_fragment>';
const SHADE_CHUNK = '#include <aomap_fragment>';

/** Give a physical material's fragment shader the light of snow. */
export function lightSnow(fragment: string): string {
  return fragment
    .replace(LIGHT_CHUNK, `${LIGHT_CHUNK}${SNOW_LIGHTING}`)
    .replace(SHADE_CHUNK, `${SHADE_CHUNK}${SNOW_AMBIENT}`);
}
