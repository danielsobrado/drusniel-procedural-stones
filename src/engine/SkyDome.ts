import * as THREE from 'three';
import { SKYLINE_LAYERS, type SkylineLayer } from '../config/looksConfig';
import { AIR_COMMON, AIR_UNIFORMS } from './Air';
import { skylineProfile } from './Skyline';
import { fieldNoise } from '../world/stones/formation/FieldNoise';

export const SKY_NAME = 'lab-sky';

const COLUMNS = 4096;
/** Side of the tile that breaks up rock faces and foliage, and the noise in it. */
const GRAIN = { size: 256, cells: 8, octaves: 5, seed: 719 } as const;

/** Noise that meets itself at every edge. */
function createGrain(): THREE.DataTexture {
  const { size, cells, octaves, seed } = GRAIN;
  const data = new Uint8Array(size * size);
  for (let row = 0; row < size; row += 1) {
    for (let column = 0; column < size; column += 1) {
      let sum = 0;
      let weight = 0.5;
      for (let octave = 0, period: number = cells; octave < octaves; octave += 1, period *= 2) {
        const [x, y] = [(column / size) * period, (row / size) * period];
        const [fromX, fromY] = [x / period, y / period];
        const at = (dx: number, dy: number): number => fieldNoise(x - dx * period + 512, y - dy * period + 512, octave, seed);
        sum += weight * (
          (at(0, 0) * (1 - fromX) + at(1, 0) * fromX) * (1 - fromY) +
          (at(0, 1) * (1 - fromX) + at(1, 1) * fromX) * fromY
        );
        weight *= 0.5;
      }
      data[row * size + column] = Math.min(255, Math.max(0, (sum - 0.5) * 2.2 + 0.5) * 255);
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RedFormat);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

export interface SkyDomeSettings {
  readonly sky: THREE.Texture;
  /** Distant land, from the farthest to the nearest; none leaves an open horizon. */
  readonly skyline: string;
  readonly layers: readonly SkylineLayer[];
  readonly land: string;
  readonly cap?: string;
  /** Multiple of the configured heights. */
  readonly landHeight: number;
  /** Radius of the scene in metres. */
  readonly reach: number;
  readonly sun: THREE.ColorRepresentation;
  /** Apparent radius in degrees; 0 hides the disc. */
  readonly disc: number;
  readonly glow: number;
  readonly stars: number;
  readonly aurora: number;
  /** Degrees round the colour wheel. */
  readonly auroraHue: number;
}

const VERTEX = `
varying vec3 vSkyDirection;
void main() {
  vSkyDirection = position;
  vec4 place = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  gl_Position = place.xyww;
}
`;

const FRAGMENT = `
#include <common>
uniform sampler2D uSky;
uniform sampler2D uLand;
uniform vec4 uLandHaze;
uniform vec4 uLandDistance;
uniform sampler2D uLandGrain;
/** 1 for layers of trees. */
uniform vec4 uLandLeaf;
/** 1 for layers of mountains with ribs and gullies of their own. */
uniform vec4 uLandMass;
uniform vec3 uLandColor;
/** Colour of snow on the heights, and whether there is any. */
uniform vec4 uLandCap;
uniform float uLandHeight;
uniform vec3 uSun;
uniform vec2 uSunShape;
uniform float uStars;
/** Colour at the foot of the curtains, and their strength. */
uniform vec4 uAurora;
varying vec3 vSkyDirection;
${AIR_COMMON}

const float FAR = 20000.0;

/** Tile of grain laid on the horizon a whole number of times round, by a share of a turn and degrees up. */
float landGrain(vec2 place, float turns, float stretch, float pixel) {
  float perDegree = turns / 360.0;
  return textureLod(
    uLandGrain, vec2(place.x * turns, place.y * perDegree * stretch), log2(max(pixel * perDegree * GRAIN_SIZE * max(stretch, 1.0), 1.0))
  ).r;
}

/** Height of the ribs between the gullies of a mountain face, 0 to 1. */
float massRibs(vec2 place, float pixel) {
  float bend = landGrain(place, 9.0, 1.0, pixel) - 0.5;
  place.x += bend * 2.4 / 360.0;
  float broad = 1.0 - abs(2.0 * landGrain(place, 22.0, 0.42, pixel) - 1.0);
  float middle = 1.0 - abs(2.0 * landGrain(place + 0.31, 57.0, 0.6, pixel) - 1.0);
  float fine = landGrain(place + 0.17, 150.0, 0.9, pixel);
  return broad * 0.55 + middle * 0.3 + fine * 0.15;
}

/** Curtains of light hung in folds round the sky, by a share of a turn and degrees up. */
vec3 auroraLight(float turn, float degreesUp) {
  vec3 light = vec3(0.0);
  for (int index = 0; index < 2; index += 1) {
    float own = float(index);
    float fold = textureLod(uLandGrain, vec2(turn * 2.0 + own * 0.37, 0.21 + own * 0.31), 2.0).r;
    float above = degreesUp - mix(5.0, 34.0, fold) - own * 7.0;
    float streak = textureLod(uLandGrain, vec2(turn * 19.0, 0.53 + own * 0.23), 1.0).r;
    float shown = smoothstep(0.38, 0.66, textureLod(uLandGrain, vec2(turn + own * 0.5, 0.77 - own * 0.3), 3.0).r);
    float curtain = smoothstep(-3.0, 2.5, above) * exp(-max(above, 0.0) / (5.0 + 14.0 * streak));
    vec3 tone = mix(uAurora.rgb, uAurora.brg, smoothstep(4.0, 26.0, above) * 0.7);
    light += tone * curtain * shown * (0.35 + 0.9 * streak);
  }
  return light * uAurora.a;
}

float starLight(vec3 direction, float pixel) {
  vec3 spot = direction * 110.0;
  vec3 cell = floor(spot);
  float chance = rand(cell.xy + cell.z * 1.37);
  vec3 place = cell + 0.5 + 0.5 * (vec3(chance, rand(cell.yz + 3.1), rand(cell.zx + 7.7)) - 0.5);
  float wide = max(0.0009, pixel * 0.55);
  float away = length(normalize(place) - direction) / wide;
  return step(0.93, chance) * exp(-away * away) * mix(0.3, 1.0, pow(fract(chance * 91.7), 2.0));
}

void main() {
  vec3 direction = normalize(vSkyDirection);
  float elevation = asin(clamp(direction.y, -1.0, 1.0));
  vec2 place = vec2(atan(direction.z, direction.x) * RECIPROCAL_PI2 + 0.5, elevation * RECIPROCAL_PI + 0.5);
  float degreesUp = degrees(elevation);
  vec3 color = texture2D(uSky, place).rgb;

  // Clear air tints far land with the sky low behind it.
  vec3 horizon = texture2D(uSky, vec2(place.x, 0.5 + 2.0 / 180.0)).rgb;
  vec3 air = airColor(direction);
  color = mix(color, air, airShare(vec3(direction.x, max(direction.y, 0.0), direction.z) * FAR, FAR));

  // Bright enough to show through the haze in front of it.
  float away = degrees(acos(clamp(dot(direction, labAir[2].xyz), -1.0, 1.0)));
  float halo = (0.55 * exp(-away / 4.0) + 0.45 * exp(-away / 17.0)) * uSunShape.y;
  color = mix(color, uSun, min(halo, 1.0));
  if (uSunShape.x > 0.0) {
    float disc = 1.0 - smoothstep(uSunShape.x * 0.88, uSunShape.x * 1.1, away);
    color = mix(color, mix(uSun, vec3(1.0), 0.8), disc);
  }

  if (uAurora.a > 0.0) {
    color = 1.0 - (1.0 - color) * (1.0 - min(auroraLight(place.x, degreesUp), 1.0));
  }
  if (uStars > 0.0) {
    float clear = smoothstep(3.0, 16.0, degreesUp) * (1.0 - smoothstep(0.35, 0.75, dot(color, vec3(0.3333))));
    color += starLight(direction, fwidth(direction.y) + fwidth(direction.x)) * clear * uStars;
  }

  if (uLandHeight > 0.0) {
    vec4 crest = texture2D(uLand, vec2(place.x, 0.25)) * uLandHeight;
    vec4 shade = texture2D(uLand, vec2(place.x, 0.75));
    vec4 over = crest - degreesUp;
    vec4 cover = clamp(over / max(fwidth(over), vec4(1e-4)) + 0.5, 0.0, 1.0) * step(0.01, crest);
    float pixel = fwidth(degreesUp);
    // Which way along the horizon the light comes from.
    float sunSide = clamp(direction.x * labAir[2].z - direction.z * labAir[2].x, -1.0, 1.0);
    for (int layer = 0; layer < ${SKYLINE_LAYERS}; layer += 1) {
      if (cover[layer] <= 0.0) {
        continue;
      }
      float height = clamp(degreesUp / max(crest[layer], 0.01), 0.0, 1.0);
      vec2 spot = vec2(place.x + float(layer) * 0.137, degreesUp + float(layer) * 3.1);
      float leaf = uLandLeaf[layer];
      // Broken faces: lumps lit from the sun's side, ledges in level bands, smooth scree at the foot.
      float turns = 26.0 + 14.0 * float(${SKYLINE_LAYERS} - 1 - layer);
      vec2 aside = vec2(0.32 * sign(sunSide) / 360.0, 0.22);
      float lump = landGrain(spot, turns, 0.8, pixel) - landGrain(spot + aside, turns, 0.8, pixel);
      float ledge = landGrain(spot, 7.0, 13.0, pixel) - 0.5;
      float cliff = smoothstep(0.16, 0.3, height + 0.1 * ledge);
      float tone = shade[layer] + (lump * mix(0.55, 0.3, leaf) + ledge * 0.42 * (1.0 - leaf)) * mix(0.35, 1.0, cliff);
      // Trunks show under the crowns.
      float trunk = landGrain(vec2(spot.x, 0.3), 90.0, 1.0, pixel) - 0.5;
      tone += leaf * (trunk * 1.3 * (1.0 - smoothstep(0.2, 0.6, height)) - 0.25 * (1.0 - height));
      vec3 rock = uLandColor * max(tone, 0.2);
      float cap = smoothstep(0.45, 0.85, height + (shade[layer] - 1.0) * 1.1);
      rock = mix(rock, uLandCap.rgb * mix(1.0, tone, 0.5), cap * uLandCap.a);
      if (uLandMass[layer] > 0.0) {
        float ribs = massRibs(spot, pixel);
        float lit = clamp((ribs - massRibs(spot + vec2(sign(sunSide) * 0.3 / 360.0, 0.16), pixel)) * 5.0 + 0.1, -1.0, 1.0);
        vec3 bare = uLandColor * (1.0 + 0.55 * lit);
        // Snow keeps to the gullies and the gentler heights, and turns blue away from the sun.
        float held = smoothstep(0.46, 0.6, (1.0 - ribs) * 0.62 + height * 0.42 + landGrain(spot, 210.0, 0.5, pixel) * 0.24 - 0.14);
        vec3 white = mix(mix(uLandCap.rgb, uLandColor, 0.45), uLandCap.rgb, smoothstep(-0.35, 0.3, lit));
        rock = mix(bare, white, held * uLandCap.a);
      }
      rock = mix(rock, horizon, clamp(uLandHaze[layer] * mix(1.45, 0.82, smoothstep(0.0, 0.75, height)), 0.0, 1.0));
      rock = mix(rock, air, airShare(direction * uLandDistance[layer], uLandDistance[layer]));
      // Mist lies among the trunks and hides where they stand.
      rock = mix(rock, air, leaf * 0.85 * (1.0 - smoothstep(0.0, 0.5, height)));
      rock = mix(rock, air, veilShare(direction.y * uLandDistance[layer], uLandDistance[layer]));
      color = mix(color, rock, cover[layer]);
    }
  }
  // Break up the steps of an eight-bit gradient.
  color += (rand(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(color, 1.0);
}
`;

/** A painted sky with a sun, haze and distant land, drawn behind everything else. */
export class SkyDome {
  public readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly lands = new Map<string, THREE.DataTexture>();
  private grain: THREE.DataTexture | undefined;

  public constructor() {
    const material = new THREE.ShaderMaterial({
      name: SKY_NAME,
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      side: THREE.BackSide,
      depthWrite: false,
      toneMapped: false,
      defines: { GRAIN_SIZE: GRAIN.size.toFixed(1) },
      uniforms: {
        ...AIR_UNIFORMS,
        uSky: { value: null },
        uLand: { value: null },
        uLandGrain: { value: null },
        uLandLeaf: { value: new THREE.Vector4() },
        uLandMass: { value: new THREE.Vector4() },
        uLandHaze: { value: new THREE.Vector4() },
        uLandDistance: { value: new THREE.Vector4() },
        uLandColor: { value: new THREE.Color() },
        uLandCap: { value: new THREE.Vector4() },
        uLandHeight: { value: 0 },
        uSun: { value: new THREE.Color() },
        uSunShape: { value: new THREE.Vector2() },
        uStars: { value: 0 },
        uAurora: { value: new THREE.Vector4() }
      }
    });
    this.mesh = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), material);
    this.mesh.name = SKY_NAME;
    this.mesh.frustumCulled = false;
    // Last of the solid things, so only open sky is shaded.
    this.mesh.renderOrder = 1;
    this.mesh.visible = false;
    this.mesh.raycast = () => undefined;
  }

  public show(settings: SkyDomeSettings): void {
    const { layers, sky, skyline, land, cap, landHeight, reach, sun, disc, glow, stars, aurora, auroraHue } = settings;
    const { uniforms } = this.mesh.material;
    const onScreen = (color: THREE.Color, value: THREE.ColorRepresentation): void => {
      color.set(value).getRGB(color, THREE.SRGBColorSpace);
    };
    uniforms.uSky.value = sky;
    uniforms.uLandHeight.value = layers.length > 0 ? landHeight : 0;
    if (layers.length > 0 || aurora > 0) {
      this.grain ??= createGrain();
      uniforms.uLandGrain.value = this.grain;
    }
    if (layers.length > 0) {
      uniforms.uLand.value = this.landTexture(skyline, layers);
      layers.forEach(({ haze, distance, shape }, index) => {
        (uniforms.uLandLeaf.value as THREE.Vector4).setComponent(index, shape === 'trees' ? 1 : 0);
        (uniforms.uLandMass.value as THREE.Vector4).setComponent(index, shape === 'massif' ? 1 : 0);
        (uniforms.uLandHaze.value as THREE.Vector4).setComponent(index, haze);
        (uniforms.uLandDistance.value as THREE.Vector4).setComponent(index, distance * reach);
      });
    }
    onScreen(uniforms.uLandColor.value as THREE.Color, land);
    const { r, g, b } = new THREE.Color(cap).getRGB(new THREE.Color(), THREE.SRGBColorSpace);
    (uniforms.uLandCap.value as THREE.Vector4).set(r, g, b, cap === undefined ? 0 : 1);
    onScreen(uniforms.uSun.value as THREE.Color, sun);
    (uniforms.uSunShape.value as THREE.Vector2).set(disc, glow);
    uniforms.uStars.value = stars;
    const tone = new THREE.Color().setHSL(auroraHue / 360, 0.85, 0.5, THREE.SRGBColorSpace);
    tone.getRGB(tone, THREE.SRGBColorSpace);
    (uniforms.uAurora.value as THREE.Vector4).set(tone.r, tone.g, tone.b, aurora);
    this.mesh.visible = true;
  }

  public hide(): void {
    this.mesh.visible = false;
  }

  public dispose(): void {
    this.lands.forEach((texture) => texture.dispose());
    this.grain?.dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }

  private landTexture(key: string, layers: readonly SkylineLayer[]): THREE.DataTexture {
    let texture = this.lands.get(key);
    if (texture === undefined) {
      const data = new Uint16Array(COLUMNS * 2 * 4);
      layers.forEach((layer, index) => {
        const { crest, shade } = skylineProfile(layer, index, COLUMNS);
        for (let column = 0; column < COLUMNS; column += 1) {
          data[column * 4 + index] = THREE.DataUtils.toHalfFloat(crest[column]);
          data[(COLUMNS + column) * 4 + index] = THREE.DataUtils.toHalfFloat(shade[column]);
        }
      });
      texture = new THREE.DataTexture(data, COLUMNS, 2, THREE.RGBAFormat, THREE.HalfFloatType);
      texture.wrapS = THREE.RepeatWrapping;
      texture.magFilter = THREE.LinearFilter;
      texture.minFilter = THREE.LinearFilter;
      texture.needsUpdate = true;
      this.lands.set(key, texture);
    }
    return texture;
  }
}
