import * as THREE from 'three';
import { SKYLINE_LAYERS, type SkylineLayer } from '../config/looksConfig';
import { AIR_COMMON, AIR_UNIFORMS } from './Air';
import { skylineProfile } from './Skyline';

export const SKY_NAME = 'lab-sky';

const COLUMNS = 4096;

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
uniform vec3 uLandColor;
/** Colour of snow on the heights, and whether there is any. */
uniform vec4 uLandCap;
uniform float uLandHeight;
uniform vec3 uSun;
uniform vec2 uSunShape;
varying vec3 vSkyDirection;
${AIR_COMMON}

const float FAR = 20000.0;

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

  if (uLandHeight > 0.0) {
    vec4 crest = texture2D(uLand, vec2(place.x, 0.25)) * uLandHeight;
    vec4 shade = texture2D(uLand, vec2(place.x, 0.75));
    vec4 over = crest - degreesUp;
    vec4 cover = clamp(over / max(fwidth(over), vec4(1e-4)) + 0.5, 0.0, 1.0) * step(0.01, crest);
    for (int layer = 0; layer < ${SKYLINE_LAYERS}; layer += 1) {
      float height = clamp(degreesUp / max(crest[layer], 0.01), 0.0, 1.0);
      // Cliffs catch less light than the scree below them.
      float tone = shade[layer] * mix(1.12, 0.92, smoothstep(0.3, 0.4, height));
      vec3 rock = uLandColor * tone;
      float cap = smoothstep(0.45, 0.85, height + (shade[layer] - 1.0) * 1.1);
      rock = mix(rock, uLandCap.rgb * mix(1.0, tone, 0.5), cap * uLandCap.a);
      rock = mix(rock, horizon, clamp(uLandHaze[layer] * (1.15 - 0.3 * height), 0.0, 1.0));
      rock = mix(rock, air, airShare(direction * uLandDistance[layer], uLandDistance[layer]));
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

  public constructor() {
    const material = new THREE.ShaderMaterial({
      name: SKY_NAME,
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      side: THREE.BackSide,
      depthWrite: false,
      toneMapped: false,
      uniforms: {
        ...AIR_UNIFORMS,
        uSky: { value: null },
        uLand: { value: null },
        uLandHaze: { value: new THREE.Vector4() },
        uLandDistance: { value: new THREE.Vector4() },
        uLandColor: { value: new THREE.Color() },
        uLandCap: { value: new THREE.Vector4() },
        uLandHeight: { value: 0 },
        uSun: { value: new THREE.Color() },
        uSunShape: { value: new THREE.Vector2() }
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
    const { layers, sky, skyline, land, cap, landHeight, reach, sun, disc, glow } = settings;
    const { uniforms } = this.mesh.material;
    const onScreen = (color: THREE.Color, value: THREE.ColorRepresentation): void => {
      color.set(value).getRGB(color, THREE.SRGBColorSpace);
    };
    uniforms.uSky.value = sky;
    uniforms.uLandHeight.value = layers.length > 0 ? landHeight : 0;
    if (layers.length > 0) {
      uniforms.uLand.value = this.landTexture(skyline, layers);
      layers.forEach(({ haze, distance }, index) => {
        (uniforms.uLandHaze.value as THREE.Vector4).setComponent(index, haze);
        (uniforms.uLandDistance.value as THREE.Vector4).setComponent(index, distance * reach);
      });
    }
    onScreen(uniforms.uLandColor.value as THREE.Color, land);
    const { r, g, b } = new THREE.Color(cap).getRGB(new THREE.Color(), THREE.SRGBColorSpace);
    (uniforms.uLandCap.value as THREE.Vector4).set(r, g, b, cap === undefined ? 0 : 1);
    onScreen(uniforms.uSun.value as THREE.Color, sun);
    (uniforms.uSunShape.value as THREE.Vector2).set(disc, glow);
    this.mesh.visible = true;
  }

  public hide(): void {
    this.mesh.visible = false;
  }

  public dispose(): void {
    this.lands.forEach((texture) => texture.dispose());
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
