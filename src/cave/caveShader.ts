import { CRYSTAL_CONFIG } from '../config/crystalConfig';

/** Light inside a cave: one set of functions that walls, ground, stones, water and crystals share. */
export const CAVE_LIGHT = `
precision highp sampler3D;
uniform sampler3D uCave;
uniform vec3 uCaveMin;
uniform vec3 uCaveSize;
/** z of the mouth, height of the vault. */
uniform vec2 uCaveOpen;
/** x of the mouth. */
uniform float uCaveMouthAt;
uniform vec3 uCaveSun;
uniform vec3 uCaveSunColor;
uniform vec3 uCaveZenith;
uniform vec3 uCaveHorizon;
/** Sky round the sun, near the horizon. */
uniform vec3 uCaveGlow;
/** Daylight on the glacier above. */
uniform vec3 uCaveRoof;
/** Diffuse light that enters by the mouth. */
uniform vec3 uCaveMouth;
/** Walls carved with ledges and scallops, lit from the openings. */
uniform float uCaveSculpt;
/** Ice as an absorber, per metre. */
uniform vec3 uCaveAbsorb;
/** Warm lamp inside: place and strength. */
uniform vec4 uCaveLamp;
uniform vec3 uCaveLampColor;
/** Mist, stars, mist on the ground, light on dark rock. */
uniform vec4 uCaveAir;
uniform float uCaveTime;
/** Light of the crystals of both species, and what colour each gives off; none without crystals. */
uniform sampler3D uCaveGems;
uniform vec3 uGemLight[2];
uniform float uGemLit;
uniform float uCaveRim;
uniform float uCaveTemper;

float caveHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float caveNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(caveHash(i), caveHash(i + vec2(1, 0)), f.x), mix(caveHash(i + vec2(0, 1)), caveHash(i + vec2(1, 1)), f.x), f.y);
}

/** Distance to the ice (positive in air), ice above in metres, openness to the mouth and to the sky. */
vec4 caveAt(vec3 p) {
  vec4 raw = textureLod(uCave, (p - uCaveMin) / uCaveSize, 0.0);
  return vec4((raw.r - 0.5) * 4.0, raw.g * 9.0, raw.b * raw.b, raw.a * raw.a);
}

/** Light that crystals throw on a point. */
vec3 caveGems(vec3 p) {
  if (uGemLit < 0.5) return vec3(0.0);
  vec2 lit = textureLod(uCaveGems, (p - uCaveMin) / uCaveSize, 0.0).rg;
  lit *= lit * ${CRYSTAL_CONFIG.light.span.toFixed(1)};
  // Outside the cave lies the dark.
  vec3 light = uGemLight[0] * lit.x + uGemLight[1] * lit.y;
  light /= 1.0 + uCaveTemper * max(light.r, max(light.g, light.b));
  return light * smoothstep(uCaveOpen.x - 1.0, uCaveOpen.x + 1.5, p.z);
}
/** Where most of that light comes from. */
vec3 caveGemWay(vec3 p) {
  if (uGemLit < 0.5) return vec3(0.0, 1.0, 0.0);
  const vec2 off = vec2(0.42, 0.0);
  vec3 q = (p - uCaveMin) / uCaveSize;
  vec3 step_ = off.x / uCaveSize;
  #define GEM_AT(d) dot(textureLod(uCaveGems, q + (d) * step_, 0.0).rg, vec2(1.0))
  return normalize(vec3(GEM_AT(vec3(1, 0, 0)) - GEM_AT(vec3(-1, 0, 0)), GEM_AT(vec3(0, 1, 0)) - GEM_AT(vec3(0, -1, 0)), GEM_AT(vec3(0, 0, 1)) - GEM_AT(vec3(0, 0, -1))) + vec3(0.0, 1e-4, 0.0));
}

#ifdef CAVE_SHUT
vec3 caveSky(vec3 d) { return vec3(0.0); }
#else
vec3 caveSky(vec3 d) {
  vec2 across = normalize(d.xz + 1e-5);
  float bearing = dot(across, normalize(uCaveSun.xz));
  float up = max(d.y, 0.0);
  float near = max(dot(d, uCaveSun), 0.0);
  vec3 low = mix(uCaveHorizon, uCaveGlow, pow(max(bearing, 0.0), 300.0) * 0.22 * exp(-up * 22.0));
  vec3 sky = mix(low, uCaveZenith, 1.0 - exp(-up * 10.0));
  // Thin streaks of cloud catch the low light.
  vec2 cloud = d.xz / (up + 0.09);
  float streak = caveNoise(cloud * vec2(0.5, 1.7)) * 0.6 + caveNoise(cloud * vec2(1.4, 4.3) + 7.0) * 0.4;
  sky = mix(sky, low * 1.25 + uCaveGlow * 0.15, smoothstep(0.52, 0.82, streak) * smoothstep(0.015, 0.08, up) * smoothstep(0.7, 0.15, up) * 0.5);
  sky += uCaveGlow * (pow(near, 200.0) * 0.14 + pow(near, 1600.0) * 2.0);
  sky += uCaveSunColor * smoothstep(0.99972, 0.99988, near) * 6.0;
  if (uCaveAir.y > 0.0 && up > 0.0) {
    vec2 star = vec2(atan(d.x, d.z) * 90.0, d.y * 110.0);
    float twinkle = step(0.988, caveHash(floor(star))) * smoothstep(0.45, 0.1, length(fract(star) - 0.5));
    sky += twinkle * uCaveAir.y * up * 2.0;
  }
  // Ranges of snowy land on the horizon, each paler and bluer than the one before it.
  float turn = atan(d.x, d.z) * 21.0;
  for (int range = 0; range < 3; range += 1) {
    float r = float(range);
    vec2 at = vec2(turn * (0.8 + r * 0.7), 1.0 + r * 4.0);
    float ridge = (0.046 - r * 0.018) * (0.12 + pow(caveNoise(at * 0.6), 1.5) * 0.9 + (0.5 - abs(caveNoise(at * 1.9) - 0.5)) * 0.75 * caveNoise(at * 0.8 + 5.0) + (0.5 - abs(caveNoise(at * 6.3) - 0.5)) * 0.16);
    float inside = smoothstep(0.0016, -0.0016, d.y - ridge);
    float snow = smoothstep(0.35, 0.75, caveNoise(vec2(turn * 4.0 + d.y * 190.0, d.y * 260.0 + r)) * 0.6 + 0.4 * caveNoise(vec2(turn * 9.0 - d.y * 240.0, d.y * 420.0 + r)));
    vec3 land = mix(uCaveHorizon * vec3(0.24, 0.31, 0.42), uCaveHorizon * vec3(0.62, 0.7, 0.85), snow * (0.3 + 0.7 * smoothstep(0.0, ridge, d.y)));
    land = mix(land, low, 0.5 - r * 0.2);
    sky = mix(sky, land * (r > 1.5 ? 0.5 : 1.0) + uCaveGlow * pow(near, 700.0) * 0.35, inside);
  }
  return sky;
}
#endif

/** Colour of daylight after so many metres of ice. */
vec3 caveThrough(float metres) {
  return exp(-uCaveAbsorb * metres);
}

vec3 caveLampAt(vec3 p) {
  vec3 to = uCaveLamp.xyz - p;
  return uCaveLampColor * uCaveLamp.w / (0.35 + dot(to, to));
}

/** Light that a wall gives off, without its detail. */
vec3 caveGlow(vec3 p, vec4 at) {
  #ifdef CAVE_ROCK
    return vec3(0.13, 0.12, 0.115) * (uCaveRoof * 0.6 + caveGems(p) + caveLampAt(p) + uCaveMouth * at.z * 2.0 + uCaveRoof * at.w * 3.0);
  #else
  vec3 light = uCaveRoof * caveThrough(at.y);
  light += (uCaveMouth * at.z * 1.4 + uCaveRoof * at.w * 1.6) * caveThrough(1.3);
  return light + caveLampAt(p) * vec3(0.2, 0.3, 0.34) * 0.5 + caveGems(p) * 0.3;
  #endif
}

/** 1 where the sun shines in through the mouth or a hole. */
#ifdef CAVE_SHUT
float caveSunlit(vec3 p, float jitter) { return 0.0; }
#else
float caveSunlit(vec3 p, float jitter) {
  if (p.z < uCaveOpen.x - 0.5) {
    return 1.0;
  }
  if (uCaveSunColor.r + uCaveSunColor.g + uCaveSunColor.b <= 0.0) {
    return 0.0;
  }
  float clear = 1.0;
  float far = 0.25 + jitter * 0.3;
  for (int index = 0; index < 22; index += 1) {
    vec3 q = p + uCaveSun * far;
    vec3 inside = (q - uCaveMin) / uCaveSize;
    if (q.z < uCaveOpen.x - 1.0 || inside.y > 1.0) {
      break;
    }
    if (inside.x < 0.0 || inside.x > 1.0 || inside.z > 1.0) {
      return 0.0;
    }
    float away = caveAt(q).x;
    clear = min(clear, away * 7.0 / (far * 0.35 + 0.6) + 0.35);
    if (clear <= 0.0) {
      return 0.0;
    }
    far += clamp(away, 0.3, 2.2);
  }
  return smoothstep(0.0, 1.0, clear);
}
#endif

/** What a mirror at a point would show: sky through the openings, or the far wall. */
vec3 caveMirror(vec3 p, vec3 d) {
  float far = 0.12;
  for (int index = 0; index < 18; index += 1) {
    vec3 q = p + d * far;
    vec3 inside = (q - uCaveMin) / uCaveSize;
    if (q.z < uCaveOpen.x - 0.6 || inside.y > 1.0) {
      return caveSky(d);
    }
    if (inside.x < 0.0 || inside.x > 1.0 || inside.z > 1.0) {
      return vec3(0.0);
    }
    vec4 at = caveAt(q);
    if (q.y < 0.02) {
      return caveGlow(q, at) * (uCaveSculpt > 0.0 ? vec3(0.4, 0.45, 0.5) : vec3(0.12, 0.16, 0.2)) + uCaveGlow * at.z * 0.1;
    }
    if (at.x < 0.06) {
      return caveGlow(q, at);
    }
    far += clamp(at.x, 0.14, 2.4);
  }
  return caveGlow(p + d * far, caveAt(p + d * far));
}

/** Daylight that falls on a dull surface. */
vec3 caveFall(vec3 p, vec3 n, vec4 at) {
  // The eye gets used to the blue, so dull things keep some of their own colour.
  vec3 light = uCaveRoof * caveThrough(at.y + 0.6) * (0.55 + 0.45 * n.y) * 0.9;
  light = mix(light, vec3(dot(light, vec3(0.25, 0.5, 0.25))), 0.72);
  light += uCaveMouth * at.z * 3.0 * (0.6 - 0.4 * n.z);
  light += uCaveRoof * at.w * 3.4 * (0.5 + 0.5 * n.y);
  if (uCaveAir.w > 0.0) {
    vec3 tint = uGemLit > 0.5 ? uGemLight[0] / max(uGemLight[0].r, max(uGemLight[0].g, uGemLight[0].b)) : vec3(0.7, 0.85, 1.0);
    float turned = 0.5 + 0.5 * dot(n, vec3(-0.5, 0.62, 0.6));
    light += mix(vec3(0.5), tint, 0.45) * uCaveAir.w * turned * turned;
  }
  // Little light finds its way into corners.
  light *= mix(0.42, 1.0, smoothstep(0.0, 1.3, at.x));
  vec3 to = uCaveLamp.xyz - p;
  if (uGemLit > 0.5) {
    // The eye gets used to one strong colour, so stone keeps some of its own.
    vec3 gems = caveGems(p + n * 0.1);
    gems = mix(gems, vec3(max(gems.r, max(gems.g, gems.b))) * vec3(0.56, 0.6, 0.56), 0.6);
    float turned = dot(n, caveGemWay(p + n * 0.25));
    light += gems * (0.14 + 0.08 * n.y + 1.15 * pow(max(turned * 0.85 + 0.15, 0.0), 1.4));
  }
  return light + caveLampAt(p) * max(dot(n, normalize(to)), 0.0);
}

/** Air between the eye and a point, lit from the mouth. */
vec3 caveMist(vec3 color, vec3 eye, vec3 p) {
  vec3 way = p - eye;
  float far = length(way);
  vec3 d = way / max(far, 1e-4);
  float toSun = pow(max(dot(d, uCaveSun), 0.0), 6.0);
  vec3 lit = vec3(0.0);
  float thick = 0.0;
  for (int index = 0; index < 4; index += 1) {
    vec3 q = eye + way * (float(index) + 0.5) / 4.0;
    vec4 at = caveAt(q);
    float dense = uCaveAir.x;
    if (uCaveAir.z > 0.0) dense += uCaveAir.z * exp(-max(q.y, 0.0) * 2.4) * smoothstep(0.15, 0.8, caveNoise(q.xz * 0.45 + uCaveTime * 0.03));
    thick += dense;
    lit += dense * (uCaveMouth * at.z * 1.1 + uCaveRoof * (at.w * 1.5 + 0.18 * caveThrough(at.y + 1.0)) + caveLampAt(q) * 0.25 + caveGems(q) * 0.45);
  }
  lit = lit / max(thick, 1e-5) + uCaveGlow * toSun * 0.1;
  return mix(color, lit, 1.0 - exp(-min(far, 40.0) * thick * 0.25));
}
`;

export const ROCK_LIGHT = `
/** Dark wet rock. */
vec3 rockLight(vec3 p, vec3 n, vec3 eye, vec3 albedo, float wet) {
  vec3 view = normalize(p - eye);
  vec4 at = caveAt(p + n * 0.15);
  float sun = caveSunlit(p + n * 0.2, caveHash(gl_FragCoord.xy));
  vec3 light = albedo * (caveFall(p, n, at) + uCaveSunColor * sun * max(dot(n, uCaveSun), 0.0) * (uCaveSculpt > 0.0 ? 1.5 : 0.8));
  vec3 back = reflect(view, n);
  back.y = abs(back.y);
  float bounce = 0.03 + 0.97 * pow(1.0 - max(dot(n, -view), 0.0), 5.0);
  // Seen from the front the film of water mirrors next to nothing, and following the ray costs the most.
  float shown = max(bounce * wet * 0.55 - 0.012, 0.0);
  if (shown > 0.0) light += min(caveMirror(p + vec3(0.0, 0.12, 0.0) + n * 0.1, back), vec3(4.0)) * shown;
  light += uCaveSunColor * sun * wet * (pow(max(dot(back, uCaveSun), 0.0), 70.0) * 0.5 + pow(max(dot(back, uCaveSun), 0.0), 9.0) * 0.045);
  return caveMist(light, eye, p);
}

/** The point of a crust that a place belongs to, and how far inside its own space the place lies. */
vec4 crustPoint(vec3 q) {
  vec3 cell = floor(q - 0.5);
  vec2 best = vec2(9.0);
  vec3 found = cell;
  for (int index = 0; index < 8; index += 1) {
    vec3 at = cell + vec3(index & 1, (index >> 1) & 1, index >> 2);
    vec3 off = q - at - 0.15 - 0.7 * vec3(caveHash(at.xy + at.z * 7.1), caveHash(at.yz + at.x * 3.7), caveHash(at.zx + at.y * 5.3));
    float away = dot(off, off);
    if (away < best.x) {
      best = vec2(away, best.x);
      found = at;
    } else {
      best.y = min(best.y, away);
    }
  }
  return vec4(found, best.y - best.x);
}

/** Relief of flowstone: ribs that run down, finer ones on them, and the hems of curtains. */
float drape(vec3 p) {
  vec2 sway = vec2(caveNoise(vec2(p.y * 0.9, p.x * 0.8)), caveNoise(vec2(p.y * 0.9 + 7.0, p.z * 0.8))) - 0.5;
  float rib = 1.0 - abs(caveNoise(p.xz * 7.0 + sway * 1.1) * 2.0 - 1.0);
  float hem = fract(p.y * 1.9 + caveNoise(p.xz * 2.3) * 1.7);
  return rib * rib * 0.6 + caveNoise(p.xz * 23.0 + sway * 3.0) * 0.14 + smoothstep(0.0, 0.14, hem) * (1.0 - hem) * 0.3;
}

/** Walls of rock: damp in patches, stained by seepage, with grains that glint. */
vec3 caveRockLight(vec3 p, vec3 n, vec3 face, vec3 eye, vec3 own, float crust, float flow) {
  float far = length(p - eye);
  if (flow > 0.01) {
    const float reach = 0.014;
    float high = drape(p);
    vec3 slope = vec3(drape(p + vec3(reach, 0.0, 0.0)), drape(p + vec3(0.0, reach, 0.0)), drape(p + vec3(0.0, 0.0, reach))) - high;
    slope *= flow * 0.14 / reach / (1.0 + far * 0.04);
    n = normalize(n - slope + n * dot(slope, n));
    own *= mix(1.0, 0.45 + 1.25 * high, min(flow * 2.2, 1.0));
  }
  float ragged = caveNoise(p.zy * 9.0 + p.x * 5.0) * 0.6 + caveNoise(p.xy * 23.0 + p.z * 11.0) * 0.4;
  float grown = smoothstep(0.3, 0.75, abs(crust) + (ragged - 0.5) * 0.7);
  if (grown > 0.01) {
    // A crust of points too small to stand out: little facets of all shapes, each turned its own way.
    vec4 point = crustPoint(p * 24.0);
    vec3 turned = vec3(caveHash(point.xy + point.z * 3.1), caveHash(point.yz + point.x * 5.7), caveHash(point.zx + point.y * 7.9)) - 0.5;
    n = normalize(n + turned * 1.5 * grown / (1.0 + far * 0.12));
    vec3 tint = crust < 0.0 ? uGemLight[1] : uGemLight[0];
    tint /= max(max(tint.r, tint.g), max(tint.b, 1e-3));
    vec3 facet = mix(vec3(0.5), tint, 0.55) * (0.3 + 0.8 * caveHash(point.xz + point.y)) * mix(0.65, 1.0, smoothstep(0.0, 0.25, point.w));
    own = mix(own, facet, grown * 0.85);
  }
  float damp = grown + (1.0 - grown) * smoothstep(0.42, 0.66, caveNoise(p.zy * vec2(0.9, 0.35) + p.x * 0.5) * 0.7 + caveNoise(p.zy * vec2(4.0, 0.9) + p.x) * 0.3);
  float foot = smoothstep(0.55, 0.05, p.y);
  float seep = smoothstep(0.55, 0.8, caveNoise(vec2(p.z * 2.2 + p.x * 1.7, p.y * 0.3)) * 0.7 + caveNoise(vec2(p.z * 7.0 + p.x * 5.0, p.y * 0.7)) * 0.3);
  vec3 albedo = own * mix(vec3(1.0), vec3(1.15, 0.92, 0.72), seep * 0.6) * (1.0 - 0.45 * max(damp, foot));
  vec3 light = rockLight(p, n, eye, albedo, uIceSkin.z * (0.18 + 0.82 * max(damp, foot)));
  vec3 grain = floor(p * 170.0);
  float glint = step(0.996, caveHash(grain.xy + grain.z * 7.3)) * smoothstep(9.0, 1.0, far);
  vec3 view = normalize(p - eye);
  if (uGemLit > 0.5) {
    // Wet planes that throw the light of crystals back show how the rock is broken.
    vec3 way = caveGemWay(p + face * 0.3);
    vec3 slick = normalize(mix(face, n, 0.75));
    light += caveGems(p + face * 0.2) * (glint * pow(max(dot(reflect(view, n), way), 0.0), 2.0) * 1.6 + pow(max(dot(reflect(view, slick), way), 0.0), 12.0) * (0.03 + 0.12 * damp));
    // What shines behind the rock wraps a little way round its edges.
    float edge = pow(1.0 - abs(dot(normalize(mix(face, n, 0.35)), view)), 2.0);
    light += caveGems(p + view * 0.7 + face * 0.5) * edge * uCaveRim * (0.01 + own * 0.75);
  }
  return light;
}
`;

/** Settled snow: bright, blue in its shade, with a glint here and there. */
export const SNOW_LIGHT = `
vec3 snowLight(vec3 p, vec3 n, vec3 eye) {
  vec3 view = normalize(p - eye);
  vec4 at = caveAt(p + n * 0.2);
  vec3 grain = vec3(caveNoise(p.xz * 210.0), caveNoise(p.xy * 190.0 + 3.0), caveNoise(p.zy * 200.0 + 7.0)) - 0.5;
  vec3 drift = vec3(caveNoise(p.xz * 1.5) - caveNoise(p.xz * 1.5 + vec2(0.35, 0.0)), 0.0, caveNoise(p.xz * 1.5) - caveNoise(p.xz * 1.5 + vec2(0.0, 0.35)));
  vec3 soft = normalize(n + grain * 0.4 + drift * 1.6 + (vec3(caveNoise(p.xz * 6.0), 0.5, caveNoise(p.zx * 6.0 + 9.0)) - 0.5) * 0.4);
  float sun = caveSunlit(p + n * 0.25, caveHash(gl_FragCoord.xy));
  vec3 light = vec3(0.82, 0.87, 0.93) * (caveFall(p, soft, at) * 0.85 + uCaveSunColor * sun * (max(dot(soft, uCaveSun), 0.0) * 0.32 + 0.02));
  light *= 0.72 + 0.5 * smoothstep(-0.5, 0.7, dot(soft, normalize(vec3(uCaveMouthAt, uCaveOpen.y * 0.5, uCaveOpen.x) - p)));
  light += caveGlow(p, at) * 0.22;
  float glint = step(0.9965, caveHash(floor(p.xz * 340.0) + floor(p.y * 340.0))) * pow(max(dot(reflect(view, soft), normalize(uCaveSun + vec3(0.0, 0.3, 0.0))), 0.0), 3.0);
  return light + (uCaveMouth * at.z * 3.0 + uCaveSunColor * sun * 0.4) * glint;
}
`;

export const ICE_COMMON = `
uniform sampler2D uIceStructure;
uniform sampler2D uIceRipple;
uniform sampler2D uIceWisps;
/** Fibres, fractures, bubbles, cloudiness. */
uniform vec4 uIceInside;
/** Dirt near the floor, frost at the mouth, strength of the wet film, size of what is inside. */
uniform vec4 uIceSkin;
uniform float uIceSteps;
/** The mass that stands freest: middle and radius. */
uniform vec4 uCaveBoulder;
/** Where a point first stood; mining puts its own reading in its place. */
vec3 vIceHome(vec3 p) { return p; }
uniform float uCaveSnow;

#ifndef CAVE_ROCK
/** Shares of the views from the side, from above and along the cave, and how far a pixel steps. */
vec3 iceShare;
vec3 iceAcross;
vec3 iceDown;

/** Run of the veins: long bends rather than straight planes. */
vec3 iceBend(vec3 p) {
  return p + vec3(sin(p.z * 0.9 + 0.7 * sin(p.y * 1.3)), sin(p.x * 0.8 + p.z * 0.6), sin(p.y * 0.9 + 1.3) + 0.5 * sin(p.x * 1.7 + p.z * 0.5)) * vec3(0.3, 0.3, 0.4);
}

vec4 iceView(sampler2D image, vec2 place, vec2 across, vec2 down, mat2 turn) {
  return textureGrad(image, turn * place, turn * across, turn * down);
}

/** A picture laid on from three sides; Turn scales and turns it, with the vertical as the second axis. */
vec4 iceMap(sampler2D image, vec3 p, mat2 turn) {
  vec4 sum = vec4(0.0);
  if (iceShare.x > 0.01) sum += iceShare.x * iceView(image, p.zy, iceAcross.zy, iceDown.zy, turn);
  if (iceShare.y > 0.01) sum += iceShare.y * iceView(image, p.xz + 0.37, iceAcross.xz, iceDown.xz, turn);
  if (iceShare.z > 0.01) sum += iceShare.z * iceView(image, p.xy + 0.71, iceAcross.xy, iceDown.xy, turn);
  return sum;
}

/** Slope of the small cups on a face, as a push on its normal. */
vec3 iceSlope(vec3 p, mat2 turn) {
  vec3 push = vec3(0.0);
  if (iceShare.x > 0.01) push.zy += iceShare.x * (iceView(uIceRipple, p.zy, iceAcross.zy, iceDown.zy, turn).xy - 0.498);
  if (iceShare.y > 0.01) push.xz += iceShare.y * (iceView(uIceRipple, p.xz + 0.37, iceAcross.xz, iceDown.xz, turn).xy - 0.498);
  if (iceShare.z > 0.01) push.xy += iceShare.z * (iceView(uIceRipple, p.xy + 0.71, iceAcross.xy, iceDown.xy, turn).xy - 0.498);
  return push;
}

mat2 iceScale(float x, float y) {
  return mat2(1.0 / x, 0.0, 0.0, 1.0 / y);
}

/** Light of clear ice as seen through its face. Proud: how far the face stands out between its hollows, -1 to 1. */
vec3 iceLight(vec3 p, vec3 home, vec3 face, vec3 eye, float proud, float broken, float cracked) {
  float fresh = clamp(broken, -1.0, 1.0);
  float buried = max(broken - 1.0, 0.0);
  vec3 view = normalize(p - eye);
  float far = length(p - eye);
  // A piece that has come loose keeps what is frozen into it.
  bool loose = distance(home, p) > 0.002;
  vec3 rest = loose ? normalize(cross(dFdx(home), dFdy(home)) + 1e-9) : face;
  iceShare = pow(abs(rest), vec3(5.0));
  iceShare = max(iceShare / (iceShare.x + iceShare.y + iceShare.z) - 0.02, 0.0);
  iceShare /= iceShare.x + iceShare.y + iceShare.z;
  iceAcross = dFdx(home);
  iceDown = dFdy(home);
  float size = uIceSkin.w;
  float jitter = caveHash(gl_FragCoord.xy);

  // The wet face: small melt cups, finer ones close by.
  float close = 1.0 / (1.0 + far * 0.12);
  // Cups too small for the mesh: crisp rims, bright where they stand out and dark within.
  vec4 cups = iceMap(uIceRipple, iceBend(home) + 0.6, iceScale(4.4, 4.4));
  // Some stretches are washed smooth, others are full of cups.
  float worn = smoothstep(0.36, 0.6, iceMap(uIceStructure, home + 0.4, iceScale(9.0, 9.0)).a);
  float cupped = mix(0.15, 1.15, worn);
  bool carved = uCaveSculpt > 0.0;
  // Milky, clear, and old dark ice lie side by side in great patches.
  float milky = 0.0;
  float dark = 0.0;
  if (carved) {
    vec3 z = home * vec3(0.23, 0.3, 0.23);
    milky = smoothstep(0.52, 0.72, caveNoise(z.zy + z.x * 0.7 + 4.0) * 0.8 + caveNoise(home.zy * 0.9 + home.x) * 0.2);
    dark = smoothstep(0.5, 0.7, caveNoise(z.zy * 1.1 + z.x * 0.9 + 21.0) * 0.8 + caveNoise(home.zy * 0.8 - home.x) * 0.2) * (1.0 - milky);
  }
  float relief = clamp(proud + (cups.b - 0.42) * 0.6 * cupped * (1.0 - fresh), -1.0, 1.0);
  // What makes carved ice bright is light and thickness, not how far it stands out.
  proud = carved ? relief * 0.4 : relief;
  vec3 slope = iceSlope(iceBend(home) + 0.6, iceScale(4.4, 4.4)) * cupped + iceSlope(home, iceScale(2.6, 2.6)) * 0.45 + iceSlope(home + 0.37, iceScale(0.83, 0.83)) * 0.28 * close;
  float speck = iceMap(uIceRipple, home, iceScale(0.83, 0.83)).a;
  float broad = iceMap(uIceStructure, iceBend(home), iceScale(4.7, 4.7)).a;
  if (carved) slope *= 1.25;
  vec3 n = normalize(face - (slope - face * dot(slope, face)) * (1.0 - 0.5 * fresh));
  float facing = max(dot(n, -view), 0.02);

  vec4 here = caveAt(p);
  float mouthward = here.z;
  float rime = uIceSkin.y * smoothstep(0.16, 0.42, here.z + here.w * 0.7) * smoothstep(0.35, 0.75, speck * 0.3 + broad);

  // Into the ice: what lies deeper shifts against the face.
  vec3 bent = refract(view, n, 0.763);
  float sink = max(-dot(bent, n), 0.35);
  vec3 toMouth = normalize(vec3(uCaveMouthAt, uCaveOpen.y * 0.25, uCaveOpen.x - 2.0) - p);
  float ahead = pow(max(dot(view, toMouth), 0.0), 4.0);
  vec3 light = vec3(0.0);
  float left = 1.0;
  vec3 hairline = vec3(0.0);
  float haze = 0.0;
  float steps = uIceSteps;
  for (float index = 0.0; index < steps; index += 1.0) {
    float share = (index + 0.15) / steps;
    float deep = 0.015 + share * share * 1.9;
    vec3 q = p + bent * deep / sink;
    vec4 at = caveAt(q - face * 0.1);
    // Every depth has cracks of its own, laid at its own angle, that swim under the hollows.
    float lay = index * 1.17 + 0.2;
    vec3 place = iceBend(home + q - p) + vec3(0.37, 0.61, 0.83) * index;
    vec4 inside = iceMap(uIceStructure, place, mat2(cos(lay), sin(lay), -sin(lay), cos(lay)) * ((1.15 - 0.1 * index) / size));
    vec4 other = iceMap(uIceStructure, place, mat2(0.13, 0.41, -0.47, 0.11) / size);
    // Light from above, tinted by the ice it crossed, and what came in by the openings.
    float thick = max(at.y + (other.a - 0.5) * 2.6 - proud * 1.3, 0.05);
    vec3 glow = uCaveRoof * caveThrough(thick + deep * 0.8);
    // Clear ice throws light forwards: most of it goes on the way it came.
    glow += (uCaveMouth * at.z * (0.7 + 2.6 * ahead) + uCaveRoof * at.w * 3.2) * caveThrough(1.7 + deep * 2.4);
    glow += caveLampAt(q) * caveThrough(0.25 + deep * 0.7) * 0.4;
    float cloud = smoothstep(0.42, 0.75, inside.a * 0.3 + other.a * 0.7) * 0.7;
    float patchy = smoothstep(0.4, 0.6, broad * 0.6 + other.a * 0.4);
    float fibre = inside.r * inside.r * 1.3 * patchy * (1.0 - 0.75 * share) * uIceInside.x;
    float sheet = max(inside.g * (1.0 - 0.45 * share), other.g * 0.55) * uIceInside.y;
    float bubble = inside.b * uIceInside.z * smoothstep(0.7, 0.2, abs(share - 0.45)) * patchy;
    float dense = clamp(0.07 + cloud * uIceInside.w * 0.26 + fibre * 0.6 + sheet * 0.62 + bubble * 0.6, 0.0, 0.92);
    // Clear ice is dark; fractures and fibres turn the light towards the eye.
    vec3 seen = glow * (0.16 + 0.55 * cloud + fibre * 2.1 + sheet * 2.2 + bubble * 2.0);
    light += left * dense * seen;
    left *= 1.0 - dense;
    // Cracks near the face are white: they turn back whatever light there is.
    if (index < 2.0) {
      hairline += (smoothstep(0.35, 0.8, inside.r) * patchy * uIceInside.x * 1.1 + smoothstep(0.4, 0.9, inside.g) * uIceInside.y * 0.9) * (1.0 - 0.45 * index) * left * (glow + 0.16 * uCaveRoof * caveThrough(1.0 + at.y * 0.35)) * vec3(1.6, 1.15, 1.0);
    }
  }
  // Wisps of white threads swirl through the clear ice at three depths; the nearest are the brightest.
  vec3 wisp = vec3(0.0);
  for (float layer_ = 0.0; layer_ < 3.0; layer_ += 1.0) {
    float deep = 0.02 + layer_ * layer_ * 0.11;
    float lay = 0.5 + layer_ * 2.1;
    vec3 q = iceBend(home + bent * deep / sink) + layer_ * vec3(1.7, 0.9, 2.3);
    vec2 thread = iceMap(uIceWisps, q, mat2(cos(lay), sin(lay), -sin(lay), cos(lay)) / (2.5 + layer_ * 1.1)).rg;
    vec3 lit = uCaveRoof * caveThrough(max(here.y * 0.62 - proud, 0.2) + deep * 2.0) * 0.95 + (uCaveMouth + uCaveGlow * 0.25) * here.z * (0.5 + 1.5 * ahead) + uCaveRoof * here.w * 0.6 + caveLampAt(p) * 0.35;
    wisp += (smoothstep(0.12, 0.85, thread.r) * 1.05 + thread.g * thread.g * 0.22) * lit * vec3(0.72, 0.98, 1.05) * exp(-layer_ * 0.75);
  }
  wisp *= uIceInside.x * mix(0.12, 1.2, smoothstep(0.42, 0.6, broad)) * (1.0 - 0.7 * fresh) * (carved ? 0.2 : 1.0);

  vec4 behind = caveAt(p + bent * 2.4);
  light += left * uCaveRoof * caveThrough(behind.y + 2.3) * 0.55;

  // Ridges between the hollows are thin, so more light gets through them.
  float ridge = smoothstep(0.15, 1.0, proud);
  float hollow = smoothstep(0.1, -0.9, proud);
  light *= mix(vec3(1.0), vec3(0.16, 0.4, 0.6), hollow) * (1.0 + 0.7 * ridge);
  // Light travels inwards from the openings, so faces turned to them are the bright ones.
  light *= 0.5 + 0.75 * smoothstep(-0.7, 0.9, dot(n, toMouth) + 0.35 * n.y * here.w);
  if (carved) {
    // One side of every ledge and cup faces the light and the other lies in its own shade.
    vec3 from = normalize(toMouth * (0.55 + 1.6 * sqrt(here.z)) + vec3(0.0, 0.55, 0.0) + vec3(0.0, 2.0, 0.0) * here.w);
    float turnedTo = dot(n, from);
    // Light thrown back from the cave behind keeps relief in the shade readable.
    float back_ = dot(n, normalize(vec3(uCaveMouthAt - p.x, 2.2, 5.0)));
    light *= mix(0.3, 1.7, smoothstep(-0.75, 0.85, turnedTo)) + 0.75 * pow(max(back_, 0.0), 2.0) * (1.0 - smoothstep(-0.2, 0.5, turnedTo));
    light *= mix(vec3(0.62, 0.8, 0.9), vec3(1.0), smoothstep(-0.7, 0.15, relief));
    light += (uCaveMouth * here.z * 0.8 + uCaveRoof * (0.05 + here.w * 0.6)) * vec3(0.2, 0.5, 0.64) * pow(max(turnedTo, 0.0), 2.0) * (0.25 + 0.5 * milky);
  }
  light *= clamp(1.0 + 1.5 * dot(n - face, normalize(toMouth + vec3(0.0, 0.7, 0.0))), 0.35, 1.8);
  light += uCaveMouth * here.z * max(dot(n, toMouth), 0.0) * vec3(0.09, 0.14, 0.17);

  // Deep ice stays dark; what is bright is brighter still.
  float level = dot(light, vec3(0.25, 0.5, 0.25));
  float usual = dot(uCaveRoof, vec3(0.043, 0.086, 0.043)) + 0.4 * dot(caveLampAt(p), vec3(0.05, 0.1, 0.05));
  float curve = level / max(usual, 1e-4);
  light *= carved ? 0.55 + 0.75 * min(curve, 1.6) : clamp(curve, 0.0, 1.9);
  // Thin, bright ice pales instead of glaring in one colour.
  float shine = dot(light, vec3(0.25, 0.5, 0.25));
  light = mix(light, vec3(shine) * vec3(0.82, 1.03, 1.07), smoothstep(0.5, 2.2, shine) * 0.62);
  if (carved) {
    // Milky ice is pale and even, old ice nearly black blue; the foot of a wall lies in shadow.
    float pale = dot(light, vec3(0.25, 0.5, 0.25));
    light = mix(light, (light * 0.35 + vec3(0.5, 1.0, 1.2) * pale * 0.68) * 1.05, milky * 0.6);
    // In clear ice the light gathers behind thin places and fills them with a deep glow.
    float thinness = smoothstep(-0.2, 0.8, relief) * (1.0 - milky);
    light += uCaveRoof * caveThrough(max(here.y * 0.55, 0.4)) * vec3(0.25, 0.75, 0.95) * thinness * 0.3;
    light *= mix(vec3(1.0), vec3(0.26, 0.42, 0.56), dark * 0.9);
    // A free mass has a dense core: dark where one looks through its middle, pale only along its thin edges.
    float mass = 1.0 - smoothstep(uCaveBoulder.w * 1.15, uCaveBoulder.w * 1.6, length(p - uCaveBoulder.xyz));
    float through = smoothstep(0.25, 0.95, dot(face, -view));
    light *= mix(vec3(1.0), mix(vec3(0.75, 0.95, 1.0), vec3(0.16, 0.38, 0.55), through), mass);
    // The foot of a wall lies in shadow, and water has licked a dark wet line along it.
    light *= mix(0.4, 1.0, smoothstep(0.0, 0.55, p.y)) * (1.0 - 0.45 * smoothstep(0.16, 0.04, p.y));
  }
  light += hairline * (carved ? 1.7 - 1.3 * milky : 0.7) + wisp;
  // Broken faces are clean and clear, and bent like glass, with fine steps running out from the blow.
  if (fresh > 0.5) {
    float ledge = sin(length(home - floor(home * 1.6) / 1.6 - 0.3) * 95.0 + broad * 14.0);
    light *= vec3(0.7, 0.96, 1.1) * (1.0 + 0.2 * ledge * smoothstep(0.42, 0.6, broad));
    // The deeper a hole goes, the bluer and darker its walls; planes of the break stand out by their bearing.
    light *= exp(-uCaveAbsorb * buried * 4.5 - buried * 0.7) * mix(1.0, 0.55, smoothstep(0.0, 0.3, buried));
    light += uCaveRoof * vec3(0.5, 0.9, 1.0) * 0.16 * smoothstep(0.35, 0.9, proud) * exp(-buried * 1.5);
    light *= 0.55 + 0.75 * smoothstep(-0.8, 0.9, dot(face, normalize(vec3(0.35, 0.75, -0.35))));
  }
  // Cracks are white sheets that stand in the ice.
  light = mix(light, (uCaveRoof * 0.5 + uCaveMouth * (0.25 + here.z)) * vec3(0.8, 0.95, 1.0) + caveLampAt(p) * 0.4, clamp(cracked, 0.0, 0.96));


  float sun = caveSunlit(p + face * 0.25, jitter);
  float turned = max(dot(n, uCaveSun), 0.0);
  // Edges that look towards a low sun catch its colour, on the wall across from it above all.
  if (!carved) light += uCaveGlow * (1.0 - max(fresh, 0.0)) * smoothstep(0.1, 0.8, proud) * pow(max(dot(n, toMouth), 0.0), 1.6) * sqrt(here.z) * (0.3 + 0.7 * smoothstep(3.6, 0.4, p.y)) * 0.75;
  light += uCaveSunColor * sun * (1.0 - 0.7 * max(fresh, 0.0)) * (turned * 0.09 + ridge * 0.06 * pow(max(dot(view, uCaveSun), 0.0), 2.0)) * (1.0 + 2.0 * rime);

  vec3 frost = caveFall(p, n, here) * 0.75 + uCaveSunColor * sun * turned * 0.5;
  light = mix(light, frost, rime * 0.55);

  // Beds of grit near the floor, dark and dull.
  float bed = (p.y + (broad - 0.5) * 0.7 + (carved ? (caveNoise(home.zx * 0.8) - 0.5) * 0.7 + (caveNoise(home.zy * 4.0 + home.x * 3.0) - 0.5) * 0.12 : 0.0)) / 0.19;
  float layer = caveHash(vec2(floor(bed), 3.0));
  float edge = smoothstep(0.0, 0.2, fract(bed)) * smoothstep(1.0, 0.75, fract(bed));
  float height = 1.0 - smoothstep(0.5, 2.1, p.y + (speck - 0.5) * 0.4);
  float dirt = uIceSkin.x * height * smoothstep(0.3, 0.55, layer + (1.0 - p.y) * 0.22) * edge;
  dirt *= 0.7 + 0.5 * smoothstep(0.3, 0.6, iceMap(uIceStructure, home, iceScale(3.2, 0.6)).a);
  dirt = clamp(dirt + uIceSkin.x * smoothstep(0.35, 0.05, p.y) * 0.5, 0.0, 0.94) * (1.0 - fresh);
  vec3 grit = vec3(0.05, 0.046, 0.043) * (0.6 + 0.8 * speck) * (caveFall(p, n, here) + uCaveSunColor * sun * turned);
  if (carved) {
    float grain = smoothstep(0.62, 0.78, caveNoise(vec2(home.z, home.y) * 31.0) * 0.6 + caveNoise(vec2(home.x + home.z * 0.4, home.y) * 74.0) * 0.4);
    dirt *= smoothstep(0.38, 0.6, caveNoise(vec2(home.z * 0.7 + home.x * 0.5, floor(bed) * 0.7))) * (0.3 + 0.7 * smoothstep(0.3, 0.65, caveNoise(vec2(home.z + home.x, home.y * 2.5) * 7.0)));
    // Old summers lie in the ice as grey, gritty patches.
    float ash = smoothstep(0.55, 0.75, caveNoise(vec2(home.z * 0.55 + 9.0, home.y * 1.3 + home.x * 0.4)) * 0.7 + broad * 0.35) * smoothstep(3.2, 1.0, p.y);
    dirt = max(dirt, ash * uIceSkin.x * (0.28 + 0.5 * grain) * (1.0 - fresh));
    dirt = max(dirt, grain * uIceSkin.x * 0.8 * smoothstep(1.15, 0.1, p.y + broad * 0.5) * (1.0 - fresh));
  }
  light = mix(light, grit, dirt);

  // Clear water over it all mirrors the openings.
  vec3 wave = iceSlope(home + slope * 0.1, iceScale(0.37, 0.9)) * 0.8 + iceSlope(home + 0.31, iceScale(0.2, 0.34)) * 0.5 * close + slope * 0.8;
  vec3 slick = normalize(face - (wave - face * dot(wave, face)));
  facing = max(dot(slick, -view), 0.02);
  vec3 back = reflect(view, slick);
  back = normalize(back + face * max(0.0, 0.06 - dot(back, face)));
  float bounce = 0.03 + 0.97 * pow(1.0 - facing, 4.2);
  float wet = uIceSkin.z * (1.0 - 0.55 * fresh * step(0.0, fresh)) * (1.0 - 0.8 * rime) * (1.0 - 0.45 * dirt);
  vec3 mirror = min(caveMirror(p + face * 0.1, back), vec3(5.0));
  light = mix(light, mirror, clamp(bounce * wet, 0.0, 0.85));
  // The opening as a broad light, seen in every wet cup.
  float sheen = max(dot(back, toMouth), 0.0);
  light += (uCaveMouth * (carved ? vec3(0.75, 0.95, 1.1) : vec3(1.0)) + uCaveGlow * (carved ? 0.0 : 0.3) * (1.0 - max(fresh, 0.0))) * 0.4 * pow(sheen, 9.0) * sqrt(here.z) * wet * (0.1 + bounce);
  // A film of water with waves of its own, drawn out downwards, breaks that light into hard glints.
  vec3 glance = reflect(view, slick);
  float smoothWet = smoothstep(0.38, 0.6, iceMap(uIceStructure, home + 0.2, iceScale(3.7, 3.7)).a);
  float toward = max(dot(glance, toMouth), 0.0);
  float upward = max(dot(glance, normalize(vec3(0.25, 0.8, -0.4))), 0.0);
  float edgeOn = 0.35 + 2.2 * pow(1.0 - max(dot(slick, -view), 0.0), 3.0);
  light += ((uCaveMouth * 1.6 + uCaveGlow * 0.5) * (pow(toward, 260.0) * 2.6 + pow(toward, 40.0) * 0.12) * sqrt(here.z)
    + uCaveRoof * caveThrough(here.y * 0.6 + 0.8) * (pow(upward, 160.0) * 0.8 + pow(upward, 24.0) * 0.05)) * wet * edgeOn * mix(0.12, 1.0, smoothWet) * (carved ? 2.4 : 1.0);
  light += uCaveRoof * pow(max(back.y, 0.0), 10.0) * here.w * wet * (0.1 + bounce);
  float spark = pow(max(dot(back, uCaveSun), 0.0), 220.0) * 7.0 + pow(max(dot(back, uCaveSun), 0.0), 24.0) * 0.35;
  light += uCaveSunColor * spark * sun * wet * (0.1 + bounce);
  if (carved) {
    // A low sun shines through the thin rim of the mouth and strikes whatever faces it further in.
    float low = clamp((uCaveGlow.r - uCaveGlow.b) * 0.7, 0.0, 1.0) * (1.0 - max(fresh, 0.0));
    float inward = max(p.z - uCaveOpen.x, 0.0);
    float edgewise = smoothstep(0.1, 0.9, dot(n, toMouth));
    float warm = low * (exp(-inward / 2.2) * 0.6 + exp(-inward / 7.5) * edgewise * 1.5 * smoothstep(3.8, 0.4, p.y)) * (1.0 - 0.6 * dirt);
    warm = clamp(warm, 0.0, 0.9);
    light = mix(light, vec3(dot(light, vec3(0.3, 0.5, 0.2))) * vec3(1.0, 0.72, 0.42), min(warm * 2.6, 0.94)) + uCaveGlow.r * vec3(0.44, 0.23, 0.07) * warm * (0.2 + 1.3 * edgewise);
  }
  // Snow that has settled on ledges, thick at the back and frayed at the edge.
  if (uCaveSnow > 0.0 || fresh < -0.5) {
    float lies = face.y + (broad - 0.5) * 0.9 + (speck - 0.5) * 0.16;
    float snow = smoothstep(0.62, 0.74, lies) * smoothstep(0.0, 0.25, uCaveSnow);
    // Where the mesh says how much snow lies, as on steps, that counts.
    if (fresh < -0.01) snow = fresh < -0.99 ? 1.0 : smoothstep(0.42, 0.62, -fresh + (broad - 0.5) * 0.35 + (speck - 0.5) * 0.12);
    light = mix(light, snowLight(p, normalize(face + slope * 0.25), eye), snow);
  }
  return caveMist(light, eye, p);
}
#endif
`;

/** Last step of a lit material: the ice instead of its own light. */
export const ICE_OUTPUT = `
if (vIceWorld.y < uClip) discard;
{
  float iceCrack = 0.0;
  #ifdef STONE_MINED
    float iceOpen = uMineCrack.x - vMineCrack.y;
    if (uMineCrack.z > 0.0 && iceOpen > 0.0) {
      float iceAge = clamp(iceOpen * 3.0, 0.0, 1.0);
      float iceRagged = caveNoise(vMinePoint.xy * 23.0) * caveNoise(vMinePoint.zy * 17.0 + 3.0);
      // The sheet behind the line is seen through the clear ice; it flashes as it opens.
      iceCrack = (exp(-vMineCrack.x * (16.0 + 60.0 * iceRagged)) * 0.62 * iceAge + exp(-vMineCrack.x * 9.0) * exp(-iceOpen * 14.0) * 1.4) * uMineCrack.z;
    }
    iceCrack = max(iceCrack, mineDark);
    for (int index = 0; index < 8; index += 1) {
      vec4 mark = uMineMarks[index];
      if (mark.w != 0.0) {
        vec3 off = vMinePoint - mark.xyz;
        float away = length(off) / abs(mark.w);
        vec3 ray = normalize(off + 1e-5);
        float rays = pow(caveNoise(ray.xy * 7.0 + ray.z * 5.0 + float(index)), 2.0);
        iceCrack = max(iceCrack, exp(-away * (1.6 + 5.0 * (1.0 - rays))) * 0.95);
      }
    }
  #endif
  vec3 iceFace = normalize(vIceFacing) * (gl_FrontFacing ? 1.0 : -1.0);
  #ifdef CAVE_ROCK
    outgoingLight = caveRockLight(vIceWorld, inverseTransformDirection(normal, viewMatrix), iceFace, cameraPosition, diffuseColor.rgb, vIce.y > 0.5 ? 0.0 : vIce.x, vIce.y > 0.5 ? 0.0 : max(vIce.y, 0.0));
  #else
    outgoingLight = iceLight(vIceWorld, vIceHome(vIceWorld), iceFace, cameraPosition, vIce.x, vIce.y, iceCrack);
  #endif
}
`;

export const GROUND_LIGHT = `
/** Round stones packed on the ground: height, and what tells one from the next. */
vec3 gravelAt(vec2 p) {
  p += (vec2(caveNoise(p * 0.9), caveNoise(p * 0.9 + 17.0)) - 0.5) * 0.9;
  vec2 cell = floor(p);
  vec2 best = vec2(9.0);
  float name = 0.0;
  for (int y = -1; y <= 1; y += 1) {
    for (int x = -1; x <= 1; x += 1) {
      vec2 at = cell + vec2(x, y);
      vec2 off = p - at - vec2(caveHash(at), caveHash(at + 31.7));
      float turn = caveHash(at + 5.1) * 3.14;
      off = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * off;
      off.y *= 1.0 + 0.7 * caveHash(at + 3.3);
      // Between round and blocky.
      float away = mix(length(off), max(abs(off.x) * 0.95 + abs(off.y) * 0.4, abs(off.y)), 0.55) / (0.28 + 0.5 * caveHash(at + 11.3));
      if (away < best.x) {
        best = vec2(away, best.x);
        name = caveHash(at + 77.0);
      }
    }
  }
  float dome = max(0.0, 1.0 - best.x * best.x);
  return vec3(pow(dome, 0.42) * (0.55 + 0.45 * name), name, best.x);
}
/** Height of the gravel; grit too fine to be told apart that far away is left out. */
float gravelHeight(vec2 p, float far, out float name) {
  vec3 a = gravelAt(p / 0.1);
  vec3 b = gravelAt(p / 0.042 + 13.0);
  vec3 c = far < 8.0 ? gravelAt(p / 0.019 + 5.0) : vec3(0.5);
  // On carved floors coarse gravel lies in patches, with sand and grit between them.
  float sorted = uCaveSculpt > 0.0 ? caveNoise(p * 0.75 + 3.0) * 0.7 + caveNoise(p * 2.6) * 0.3 : 0.0;
  float big = a.x * step(uCaveSculpt > 0.0 ? 1.06 - sorted * 0.62 : 0.76, a.y) * 0.036;
  float mid = b.x * step(uCaveSculpt > 0.0 ? 0.95 - sorted * 1.1 : 0.3, b.y) * 0.02;
  float small = c.x * 0.009;
  float height = max(big, max(mid, small));
  name = big >= height ? a.y : mid >= height ? b.y : c.y;
  return height + 0.004 * caveNoise(p * 1.5);
}
`;
