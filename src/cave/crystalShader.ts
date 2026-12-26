import { MOST_FACES } from '../world/crystal/CrystalForm';
import { CAVE_LIGHT } from './caveShader';

export const CRYSTAL_VERTEX = `
attribute vec4 crystal;
varying vec3 vWorld;
varying vec3 vLocal;
flat varying vec3 vFacing;
flat varying vec4 vCrystal;
/** Rows of the turn from the world into the space of the form. */
flat varying vec3 vRowX;
flat varying vec3 vRowY;
flat varying vec3 vRowZ;
void main() {
  mat4 place = modelMatrix * instanceMatrix;
  mat3 back = inverse(mat3(place));
  vec4 world = place * vec4(position, 1.0);
  vWorld = world.xyz;
  vLocal = position;
  vFacing = normalize(transpose(back) * normal);
  vCrystal = crystal;
  vRowX = vec3(back[0].x, back[1].x, back[2].x);
  vRowY = vec3(back[0].y, back[1].y, back[2].y);
  vRowZ = vec3(back[0].z, back[1].z, back[2].z);
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

/** A ray is followed through the crystal from face to face, as light goes through a cut stone. */
export const CRYSTAL_FRAGMENT = `
varying vec3 vWorld;
varying vec3 vLocal;
flat varying vec3 vFacing;
/** Species, own number and length in metres. */
flat varying vec4 vCrystal;
flat varying vec3 vRowX;
flat varying vec3 vRowY;
flat varying vec3 vRowZ;
${CAVE_LIGHT}
uniform float uClip;
uniform float uIceSteps;
uniform vec4 uFaces[${MOST_FACES}];
uniform vec3 uGemAbsorb[2];
uniform vec3 uGemBody[2];
/** Share of the colour kept for the upper half, cloudiness at the root, flaws, refractive index. */
uniform vec4 uGemInside[2];
uniform float uGemEmber[2];
uniform float uGemCore[2];
uniform float uGemBreaks[2];
/** What the glow turns to towards the tip. */
uniform vec3 uGemCrown[2];
uniform float uGemClear;
uniform float uGemRich;

vec3 gemLocal(vec3 d) { return vec3(dot(vRowX, d), dot(vRowY, d), dot(vRowZ, d)); }
vec3 gemWorld(vec3 n) { return normalize(vRowX * n.x + vRowY * n.y + vRowZ * n.z); }

/** Strong light saturates, so that crystals keep their colour beside each other. */
vec3 gemSoft(vec3 light) { return light / (1.0 + 1.1 * max(light.r, max(light.g, light.b))); }

/** Colour by strength: weak light is deep, strong light takes the bright colour of the species, and none bleaches. */
vec3 gemRich(vec3 light, vec3 low, vec3 high) {
  float power = max(light.r, max(light.g, light.b));
  vec3 deep = low / max(1e-3, max(low.r, max(low.g, low.b)));
  vec3 pale = high / max(1e-3, max(high.r, max(high.g, high.b)));
  vec3 hue = mix(deep, pale, smoothstep(0.35, 2.4, power));
  hue = mix(hue, vec3(1.0), 0.4 * smoothstep(2.6, 7.0, power));
  // Tone mapping turns light beyond a limit white, so it comes to rest just at that limit.
  #ifdef TONE_MAPPING
    float most = 0.95 / toneMappingExposure;
  #else
    float most = 0.95;
  #endif
  return hue * most * 1.2 * power / (power + most) * (0.55 + 0.45 * smoothstep(0.0, 0.7, power));
}

/** The far wall of the cave as a crystal shows it: rough, for it is seen bent and broken. */
vec3 gemAround(vec3 p, vec3 d) {
  float far = 0.25;
  vec3 q = p;
  for (int index = 0; index < 5; index += 1) {
    q = p + d * far;
    float room = caveAt(q).x;
    if (room < 0.12) break;
    far += clamp(room, 0.3, 1.9);
  }
  vec3 inside = (q - uCaveMin) / uCaveSize;
  if (inside.z < 0.02 || inside.y > 0.99) return caveSky(d) * 0.6;
  float grain = caveNoise(q.xz * 1.7 + q.y) * caveNoise(q.zy * 2.3 + 5.0);
  return gemSoft(caveGlow(q, caveAt(q)) * (0.35 + 2.6 * grain) + caveGems(q) * smoothstep(0.42, 0.7, grain) * 0.35);
}

/** Fine flaws: threads along the crystal and wisps across it. */
float gemVeil(vec3 q, float own) {
  vec2 across = q.xz * 17.0 + own * 40.0;
  float thread = caveNoise(across + q.y * 1.7) * 0.6 + caveNoise(across * 2.6 - q.y * 2.6) * 0.4;
  float wisp = caveNoise(vec2(q.y * 7.0 + own * 9.0, (q.x + q.z) * 11.0)) * 0.6 + caveNoise(vec2(q.y * 19.0, (q.x - q.z) * 23.0 + own * 7.0)) * 0.4;
  return smoothstep(0.46, 0.86, thread * 0.55 + wisp * 0.45);
}

/** Healed cracks: thin tilted sheets that flash. */
float gemCrack(vec3 a, vec3 b, float own) {
  vec3 lay = normalize(vec3(sin(own * 37.0), 0.8 + 0.6 * sin(own * 91.0), cos(own * 53.0)));
  float from = dot(a, lay) * 5.0 + own * 7.0;
  float to = dot(b, lay) * 5.0 + own * 7.0;
  if (floor(from) == floor(to)) return 0.0;
  float share = clamp((max(floor(from), floor(to)) - from) / (to - from), 0.0, 1.0);
  vec3 at = mix(a, b, share);
  float torn = caveNoise(at.xy * 9.0 + own * 31.0) * 0.6 + caveNoise(at.zy * 21.0 + own * 17.0) * 0.4;
  return smoothstep(0.55, 0.72, torn);
}

/** Breaks inside: flat sheets with torn outlines, as many to a metre in a great crystal as in a small one. */
float gemSheet(vec3 a, vec3 b, float own, float family, float metres) {
  vec3 lay = normalize(vec3(sin(own * 37.0 + family * 2.1), 0.3 + 0.9 * sin(own * 11.0 + family * 1.7), cos(own * 53.0 + family * 2.9)));
  float rate = 1.2 + metres * 1.5;
  float from = dot(a, lay) * rate + own * 7.0 + family * 3.3;
  float to = dot(b, lay) * rate + own * 7.0 + family * 3.3;
  float sheet = max(floor(from), floor(to));
  if (sheet == min(floor(from), floor(to))) return 0.0;
  vec3 at = mix(a, b, clamp((sheet - from) / (to - from), 0.0, 1.0)) * metres;
  float torn = caveNoise(at.xz * 2.6 + sheet * 5.0) * 0.45 + caveNoise(vec2(at.y * 1.9, sheet * 3.7 + (at.x + at.z) * 1.3)) * 0.55;
  float ripple = 0.55 + 0.45 * caveNoise(at.xy * 8.0 + sheet);
  return smoothstep(0.5, 0.53, torn) * (0.25 + 0.75 * caveHash(vec2(sheet, family + own * 9.0))) * ripple;
}

void main() {
  if (vWorld.y < uClip) discard;
  int kind = int(vCrystal.x + 0.5);
  float own = vCrystal.y;
  float size = vCrystal.z;
  vec3 view = normalize(vWorld - cameraPosition);
  float far = length(vWorld - cameraPosition);
  vec4 inside = uGemInside[kind];
  vec3 absorb = uGemAbsorb[kind];
  vec3 body = uGemBody[kind];
  vec3 up = gemWorld(vec3(0.0, 1.0, 0.0));

  // Edges are worn a little round and chipped here and there, and catch the light.
  float near = 9.0;
  vec3 beside = vFacing;
  float depth = 9.0;
  vec3 facing = normalize(gemLocal(vFacing) + 1e-6);
  for (int index = 1; index < ${MOST_FACES}; index += 1) {
    vec4 face = uFaces[index];
    if (face.w > 8.0) break;
    float gap = face.w - dot(face.xyz, vLocal);
    if (gap > 0.0004) {
      vec3 n = vRowX * face.x + vRowY * face.y + vRowZ * face.z;
      float metres = gap / length(n);
      if (metres < near) { near = metres; beside = normalize(n); }
    }
  }
  float chip = caveNoise(vLocal.xy * 13.0 * size + own * 50.0) * caveNoise(vLocal.zy * 9.0 * size + own * 20.0);
  float bevel = min(0.004 + 0.012 * sqrt(size), 0.05 * size) * (0.6 + 1.1 * chip) + far * (0.0007 + 0.0008 * uGemBreaks[kind] * uGemClear);
  float edge = smoothstep(bevel, 0.0, near);
  // Faces of the sides are ruled across by growth; every face waves a little.
  float side = 1.0 - smoothstep(0.2, 0.5, abs(dot(vFacing, up)));
  float close = 1.0 / (1.0 + far * 0.35);
  float rule = caveNoise(vec2(vLocal.y * 70.0 * size + own * 30.0, 1.0)) - 0.5 + (caveNoise(vec2(vLocal.y * 190.0 * size, 4.0)) - 0.5) * 0.6;
  vec3 wave = vec3(caveNoise(vWorld.xy * 5.0 + own * 9.0), caveNoise(vWorld.yz * 5.0 + 3.0), caveNoise(vWorld.zx * 5.0 + 7.0)) - 0.5;
  vec3 n = normalize(mix(vFacing, beside, edge * 0.5) + up * rule * side * 0.13 * (1.0 - 0.85 * uGemRich) * close + wave * 0.05);
  if (dot(n, view) > -0.02) n = normalize(vFacing);

  vec4 here = caveAt(vWorld + vFacing * 0.12);
  float bright = 1.0 + vCrystal.w * mix(0.35, 0.14, uGemBreaks[kind]);
  vec3 glow = uGemLight[kind] * bright;
  vec3 fall = gemSoft(caveFall(vWorld + vFacing * 0.12, n, here));
  float bounce = pow((1.0 - inside.w) / (1.0 + inside.w), 2.0);
  float mirror = bounce + (1.0 - bounce) * pow(1.0 - max(dot(n, -view), 0.0), 5.0);
  vec3 color = gemAround(vWorld, reflect(view, n)) * mirror;
  // Every face has a brightness of its own, by the way it is turned.
  float turned = 0.5 + 0.5 * dot(vFacing, normalize(vec3(0.45, 0.75, 0.5) - view * 0.4));
  float faced = mix(0.28, 1.5, turned * turned);
  float breaks = min(1.0, uGemBreaks[kind] * uGemClear);
  // Growth rules the sides with fine lines, and no two faces are alike.
  float lines = 0.72 + 0.56 * caveNoise(vec2(dot(facing.zx * vec2(1.0, -1.0), vLocal.xz) * 46.0 * size, own * 40.0 + vLocal.y * 0.8));
  faced *= mix(1.0, (0.45 + 1.1 * caveHash(facing.xz * 5.7 + facing.y * 2.3 + own)) * mix(1.0, lines, side), breaks);

  vec3 ray = refract(view, n, 1.0 / inside.w);
  vec3 at = vLocal;
  vec3 world = vWorld;
  vec3 left = vec3(1.0 - mirror);
  float bounces = far > size * 34.0 ? 1.0 : uIceSteps > 5.0 ? 3.0 : 2.0;
  for (float turn = 0.0; turn < bounces; turn += 1.0) {
    vec3 way = gemLocal(ray);
    float span = 9.0;
    vec3 wall = vec3(0.0, 1.0, 0.0);
    float rooted = 0.0;
    for (int index = 0; index < ${MOST_FACES}; index += 1) {
      vec4 face = uFaces[index];
      if (face.w > 8.0) break;
      float toward = dot(face.xyz, way);
      if (toward > 1e-4) {
        float gone = max(0.0, (face.w - dot(face.xyz, at)) / toward);
        if (gone < span) { span = gone; wall = face.xyz; rooted = index == 0 ? 1.0 : 0.0; }
      }
    }
    vec3 end = at + way * span;
    // What clouds the way: a milky root, flaws, ghosts of smaller growth, healed cracks.
    vec3 middle = mix(at, end, 0.3 + 0.12 * turn);
    float height = clamp(middle.y, 0.0, 1.0);
    float root = smoothstep(0.42, 0.0, height + (caveNoise(middle.xz * 14.0 + own * 5.0) - 0.5) * 0.3);
    float veil = (gemVeil(middle, own) * 0.55 + gemVeil(mix(at, end, 0.72), own) * 0.45) * inside.z * uGemClear;
    float ghost = smoothstep(0.035, 0.0, abs(fract((length(middle.xz) * 3.0 + middle.y) * 3.2 + own) - 0.5)) * step(0.35, own) * 0.35;
    float dense = (root * inside.y * 5.0 * uGemClear + veil * 3.2 + ghost * inside.z) * (0.6 + 0.7 / max(size, 0.25));
    float fog = 1.0 - exp(-dense * span * 0.6);
    float crack = gemCrack(at, end, own) * inside.z * uGemClear;
    vec3 tint = exp(-absorb * span * mix(1.0, 0.12 + 1.5 * smoothstep(0.12, 0.7, height), inside.x));
    // Light the crystal gives off itself: deep and dark at the root, bright in its heart towards the tip.
    float heart = smoothstep(0.08, 0.85, height) * (0.5 + 0.7 * smoothstep(0.17, 0.0, length(middle.xz)));
    // Each wall seen from within has a brightness of its own, so the inside breaks up into planes.
    float walled = 0.25 + 1.6 * pow(caveHash(wall.xz * 7.3 + wall.y * 3.1 + own), 1.6);
    // Clouds of growth keep it from being even.
    float cloud = caveNoise(vec2(middle.y * 5.0 + own * 13.0, (middle.x + middle.z) * 9.0)) * 0.6 + caveNoise(vec2(middle.y * 13.0, (middle.x - middle.z) * 21.0 + own * 5.0)) * 0.4;
    vec3 lit = mix(glow, uGemCrown[kind] * bright, smoothstep(0.2, 0.9, height));
    // Light gathers in a core: rays that pass the axis close by see it, those along the rim see dark glass.
    float passes = abs(at.x * way.z - at.z * way.x) / max(1e-4, length(way.xz) * length(at.xz));
    float core = mix(1.0, 0.12 + 2.5 * pow(1.0 - min(passes, 1.0), 1.6), uGemCore[kind]);
    float sheets = breaks > 0.0 && turn < 1.5
      ? gemSheet(at, end, own, 0.0, size) + gemSheet(at, end, own, 1.0, size) * 0.8 + gemSheet(at, end, own, 2.0, size) * 0.6
      : 0.0;
    // Dark at the root and bright at the tip, with light caught in every break.
    float climb = mix(1.0, (0.05 + 2.1 * height * height) * (0.35 + 2.1 * sheets), breaks);
    vec3 ember = lit * core * climb * uGemEmber[kind] * (0.03 + 2.1 * heart * mix(1.0, 0.1 + 1.8 * cloud, uGemClear) + 0.7 * veil + 1.4 * crack) * min(span * 1.6, 1.0) * walled * (turn < 0.5 ? faced : 1.0);
    vec3 scattered = body * faced * mix(1.0, 0.45, uGemCore[kind]) * mix(1.0, 0.35, breaks) * (fall * 0.5 + gemSoft(caveGems(world + ray * span * 0.5)) * 0.3) + ember;
    color += left * (fog * scattered + (1.0 - fog) * ember * 0.7);
    left *= tint * (1.0 - fog);
    color += left * crack * (fall * 0.5 + glow * 0.12 + 0.08 * gemSoft(caveGems(world))) * (0.7 + 0.6 * cos(vec3(0.0, 2.1, 4.2) + dot(end, vec3(9.0, 23.0, 7.0))));
    left *= 1.0 - crack * 0.35;
    left *= 1.0 - min(0.6, sheets * 0.5) * breaks;
    world += ray * span;
    at = end;
    if (rooted > 0.5) {
      // The rock that it grew from shows through the root.
      color += left * body * fall * 0.12;
      left *= 0.0;
      break;
    }
    vec3 m = gemWorld(wall);
    vec3 outward = refract(ray, -m, inside.w);
    if (dot(outward, outward) > 0.1) {
      float kept = bounce + (1.0 - bounce) * pow(1.0 - max(dot(outward, m), 0.0), 5.0);
      color += left * (1.0 - kept) * gemAround(world, outward);
      left *= kept;
    }
    ray = reflect(ray, m);
  }
  color += left * (gemAround(world, ray) * 0.6 + glow * uGemEmber[kind] * 0.5);

  float rise = 0.12 + 1.0 * smoothstep(0.05, 0.8, vLocal.y + (caveNoise(vWorld.xz * 3.0 + vWorld.y * 2.0) - 0.5) * 0.35);
  color = mix(color, gemRich(color * rise, uGemLight[kind], uGemCrown[kind]), uGemRich);
  // A lit edge is one clean line in a crystal of deep colour.
  chip = mix(chip, 0.35, uGemRich);
  float crowned = vLocal.y * mix(1.0, 0.45, uGemRich);
  color += edge * (0.35 + 0.65 * chip) * mix(1.0, 0.24 * rise, uGemRich) * (body * fall * 0.7 + mix(glow, uGemCrown[kind] * bright, crowned) * uGemEmber[kind] * (1.3 + 1.2 * breaks * vLocal.y));
  // Lamps glint in the faces.
  vec3 back = reflect(view, n);
  vec3 lamp = normalize(uCaveLamp.xyz - vWorld);
  // A face is never so even that all of it glares at once.
  float even = smoothstep(0.4, 0.8, caveNoise(vWorld.xy * 31.0 + vWorld.z * 17.0) * 0.5 + chip + 0.2 * edge);
  color += gemSoft(caveLampAt(vWorld)) * (pow(max(dot(back, lamp), 0.0), 380.0) * 1.8 * even + pow(max(dot(back, lamp), 0.0), 40.0) * 0.3);
  vec3 from = caveGemWay(vWorld + vFacing * 0.3);
  color += gemSoft(caveGems(vWorld + vFacing * 0.3)) * pow(max(dot(back, from), 0.0), 60.0) * 0.5;
  gl_FragColor = vec4(caveMist(color, cameraPosition, vWorld), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/** Motes that drift in the light of the crystals. */
export const MOTE_VERTEX = `
attribute float own;
uniform float uCaveTime;
uniform float uMotes;
varying vec3 vWorld;
varying float vOwn;
void main() {
  vec3 drift = vec3(sin(uCaveTime * 0.11 + own * 40.0), sin(uCaveTime * 0.17 + own * 70.0) * 0.7, cos(uCaveTime * 0.13 + own * 90.0)) * 0.45;
  vWorld = position + drift;
  vOwn = own;
  vec4 seen = viewMatrix * vec4(vWorld, 1.0);
  gl_Position = projectionMatrix * seen;
  gl_PointSize = clamp((7.0 + 9.0 * own) / max(-seen.z, 0.4), 1.2, 9.0) * step(fract(own * 7.31), uMotes * 0.5);
}
`;

export const MOTE_FRAGMENT = `
varying vec3 vWorld;
varying float vOwn;
${CAVE_LIGHT}
void main() {
  float away = length(gl_PointCoord - 0.5) * 2.0;
  float light = exp(-away * away * 5.0) * smoothstep(1.0, 0.7, away);
  float pulse = 0.55 + 0.45 * sin(uCaveTime * (0.4 + vOwn) + vOwn * 60.0);
  gl_FragColor = vec4((caveGems(vWorld) * 1.6 + caveLampAt(vWorld) * 0.4) * light * pulse, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;
