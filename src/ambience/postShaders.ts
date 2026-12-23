/** Colours are as shown on screen throughout: the scene arrives tone mapped. */
export const SCREEN_VERTEX = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/** Distance in front of the camera, from the depth buffer. */
const DEPTH = `
uniform sampler2D tDepth;
uniform vec2 uRange;
float metresAt(vec2 place) {
  float depth = texture2D(tDepth, place).r;
  return uRange.x * uRange.y / (uRange.y - depth * (uRange.y - uRange.x));
}
/** 0 in focus, 1 far behind it. */
float blurAt(vec2 place, vec3 focus) {
  float off = abs(1.0 - focus.x / metresAt(place));
  return clamp((off - focus.y) / max(1.0 - focus.y, 0.05), 0.0, 1.0) * focus.z;
}
`;

const NOISE = `
float gradientNoise(vec2 pixel) {
  return fract(52.9829189 * fract(dot(pixel, vec2(0.06711056, 0.00583715))));
}
`;

/** What is bright enough to glow, at a quarter of the size. */
export const BRIGHT_FRAGMENT = `
uniform sampler2D tFrame;
uniform vec2 uTexel;
uniform float uThreshold;
varying vec2 vUv;
void main() {
  vec3 color = 0.25 * (
    texture2D(tFrame, vUv + uTexel * vec2(-1.0, -1.0)).rgb + texture2D(tFrame, vUv + uTexel * vec2(1.0, -1.0)).rgb +
    texture2D(tFrame, vUv + uTexel * vec2(-1.0, 1.0)).rgb + texture2D(tFrame, vUv + uTexel * vec2(1.0, 1.0)).rgb
  );
  float peak = max(color.r, max(color.g, color.b));
  gl_FragColor = vec4(color * smoothstep(uThreshold - 0.2, uThreshold + 0.2, peak), 1.0);
}
`;

export const SHRINK_FRAGMENT = `
uniform sampler2D tFrame;
uniform vec2 uTexel;
varying vec2 vUv;
void main() {
  vec3 color = texture2D(tFrame, vUv).rgb * 4.0;
  color += texture2D(tFrame, vUv + uTexel * vec2(-1.0, -1.0)).rgb;
  color += texture2D(tFrame, vUv + uTexel * vec2(1.0, -1.0)).rgb;
  color += texture2D(tFrame, vUv + uTexel * vec2(-1.0, 1.0)).rgb;
  color += texture2D(tFrame, vUv + uTexel * vec2(1.0, 1.0)).rgb;
  gl_FragColor = vec4(color / 8.0, 1.0);
}
`;

/** Blended over the next larger size, as much as the glow is to spread. */
export const GROW_FRAGMENT = `
uniform sampler2D tFrame;
uniform vec2 uTexel;
uniform float uSpread;
varying vec2 vUv;
void main() {
  vec3 color = vec3(0.0);
  for (int corner = 0; corner < 4; corner += 1) {
    vec2 side = vec2(corner < 2 ? -1.0 : 1.0, corner == 0 || corner == 2 ? -1.0 : 1.0);
    color += texture2D(tFrame, vUv + uTexel * side * 0.5).rgb * 2.0;
    color += texture2D(tFrame, vUv + uTexel * vec2(side.x + side.y, side.x - side.y) * 0.5).rgb;
  }
  gl_FragColor = vec4(color / 12.0, uSpread);
}
`;

/** Open sky round the sun, smeared away from it past whatever stands in front. */
export const SHAFT_FRAGMENT = `
uniform sampler2D tDepth;
uniform vec2 uSun;
uniform float uAspect;
uniform float uLength;
varying vec2 vUv;
${NOISE}
void main() {
  vec2 stride = (uSun - vUv) * uLength / float(STEPS);
  float shift = gradientNoise(gl_FragCoord.xy);
  float light = 0.0;
  float whole = 0.0;
  for (int index = 0; index < STEPS; index += 1) {
    vec2 place = vUv + stride * (float(index) + shift);
    vec2 away = (place - uSun) * vec2(uAspect, 1.0);
    float weight = 1.0 - 0.6 * float(index) / float(STEPS);
    light += step(1.0, texture2D(tDepth, place).r) * exp(-dot(away, away) * 2.6) * weight;
    whole += weight;
  }
  gl_FragColor = vec4(vec3(light / whole), 1.0);
}
`;

/** A second, shorter smear that fills the gaps left by the first. */
export const SMEAR_FRAGMENT = `
uniform sampler2D tFrame;
uniform vec2 uSun;
uniform float uLength;
varying vec2 vUv;
void main() {
  vec2 stride = (uSun - vUv) * uLength / float(STEPS * STEPS);
  vec3 light = vec3(0.0);
  for (int index = 0; index < STEPS; index += 1) {
    light += texture2D(tFrame, vUv + stride * float(index)).rgb;
  }
  gl_FragColor = vec4(light / float(STEPS), 1.0);
}
`;

/** Half size picture with its blur beside it. */
export const FOCUS_FRAGMENT = `
uniform sampler2D tFrame;
uniform vec3 uFocus;
varying vec2 vUv;
${DEPTH}
void main() {
  gl_FragColor = vec4(texture2D(tFrame, vUv).rgb, blurAt(vUv, uFocus));
}
`;

/** Taps on a spiral; each counts only where its own blur reaches this far. */
export const GATHER_FRAGMENT = `
uniform sampler2D tFrame;
uniform vec2 uRadius;
varying vec2 vUv;
void main() {
  vec4 centre = texture2D(tFrame, vUv);
  vec3 color = centre.rgb;
  float whole = 1.0;
  for (int index = 0; index < STEPS; index += 1) {
    float turn = float(index) * 2.39996323;
    float reach = sqrt((float(index) + 0.5) / float(STEPS));
    vec4 tap = texture2D(tFrame, vUv + vec2(cos(turn), sin(turn)) * reach * uRadius * max(centre.a, 0.15));
    float weight = smoothstep(0.0, 0.35, tap.a - reach * centre.a * 0.6 + 0.2);
    color += tap.rgb * weight;
    whole += weight;
  }
  gl_FragColor = vec4(color / whole, 1.0);
}
`;

/** Everything that is left, in one pass over the full picture. */
export const FINISH_FRAGMENT = `
uniform sampler2D tFrame;
uniform sampler2D tBlur;
uniform sampler2D tBloom;
uniform sampler2D tShafts;
uniform vec3 uFocus;
uniform float uBlur;
uniform float uBloom;
/** Light of the shafts, and whether there are any. */
uniform vec4 uShafts;
uniform float uAberration;
uniform float uGraded;
/** Contrast, saturation, temperature. */
uniform vec3 uGrade;
uniform vec3 uShadowTint;
uniform vec3 uHighlightTint;
uniform float uAspect;
uniform float uVignette;
uniform float uGrain;
uniform float uMoment;
varying vec2 vUv;
${DEPTH}

float fineNoise(vec2 pixel) {
  vec3 mixed = fract(vec3(pixel.xyx) * 0.1031);
  mixed += dot(mixed, mixed.yzx + 33.33);
  return fract((mixed.x + mixed.y) * mixed.z);
}

vec3 grade(vec3 color) {
  color *= 1.0 + vec3(0.16, 0.02, -0.18) * uGrade.z;
  color = clamp(color, 0.0, 1.0);
  color = uGrade.x < 1.0
    ? (color - 0.5) * uGrade.x + 0.5
    : mix(color, color * color * (3.0 - 2.0 * color), min((uGrade.x - 1.0) / 0.6, 1.0));
  float light = dot(color, vec3(0.2126, 0.7152, 0.0722));
  color = mix(vec3(light), color, uGrade.y);
  float dark = 1.0 - smoothstep(0.15, 0.95, light);
  // Black stays nearly black, white nearly white.
  color += uShadowTint * dark * (0.15 + 0.85 * smoothstep(0.0, 0.3, light));
  color += uHighlightTint * smoothstep(0.4, 0.95, light) * (1.0 - 0.6 * smoothstep(0.85, 1.0, light));
  return color;
}

void main() {
  vec2 middle = vUv - 0.5;
  vec3 color = texture2D(tFrame, vUv).rgb;
  if (uAberration > 0.0) {
    vec2 split = middle * dot(middle, middle) * uAberration;
    color.r = texture2D(tFrame, vUv - split).r;
    color.b = texture2D(tFrame, vUv + split).b;
  }
  if (uBlur > 0.0) {
    color = mix(color, texture2D(tBlur, vUv).rgb, smoothstep(0.02, 0.3, blurAt(vUv, uFocus)));
  }
  // Light adds up without burning out.
  if (uShafts.a > 0.0) {
    color = 1.0 - (1.0 - color) * (1.0 - uShafts.rgb * min(texture2D(tShafts, vUv).r, 1.0));
  }
  if (uBloom > 0.0) {
    color = 1.0 - (1.0 - color) * (1.0 - min(texture2D(tBloom, vUv).rgb * uBloom, 1.0));
  }
  if (uGraded > 0.0) {
    color = grade(color);
  }
  if (uVignette > 0.0) {
    float edge = length(middle * vec2(mix(1.0, uAspect, 0.35), 1.0));
    float shade = smoothstep(0.28, 0.85, edge) * uVignette;
    color *= 1.0 - shade * vec3(0.86, 0.8, 0.74);
  }
  float speck = fineNoise(gl_FragCoord.xy + uMoment) - 0.5;
  if (uGrain > 0.0) {
    float light = dot(color, vec3(0.3333));
    color += speck * uGrain * 0.22 * (1.0 - 0.65 * light);
  } else if (uGraded + uBloom + uShafts.a + uVignette > 0.0) {
    // Break up the steps that stronger contrast would show.
    color += speck / 255.0;
  }
  gl_FragColor = vec4(color, 1.0);
}
`;
