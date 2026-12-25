import * as THREE from 'three';
import { SNOW_CONFIG } from '../config/snowConfig';
import type { SnowSettings } from './SnowSettings';

const DEGREE = Math.PI / 180;
/** Metres after which the wind starts over, which keeps the shader's numbers precise. */
const WIND_WRAP = 512;
const WIND_SPEED = 2.4;
/** Colour of light that has travelled through snow: how much of the hue it takes. */
const GLOW_DEPTH = 0.62;

/** Shared by reference with every material that carries snow. */
export const SNOW_UNIFORMS = {
  uSnowBody: { value: new THREE.Vector4() },
  uSnowDry: { value: new THREE.Color() },
  uSnowPressed: { value: new THREE.Color() },
  uSnowGlow: { value: new THREE.Color() },
  uSnowRelief: { value: new THREE.Vector4() },
  uSnowSparkle: { value: new THREE.Vector2() },
  uSnowWind: { value: new THREE.Vector3() }
} as const;

export interface SnowSurroundings {
  /** Bearing the wind comes from, in degrees. */
  readonly windBearing: number;
  readonly brightness: number;
  readonly octaves: number;
}

export function setSnowLook(snow: SnowSettings, { windBearing, brightness, octaves }: SnowSurroundings): void {
  const { dry, pressed } = SNOW_CONFIG.colors;
  const tone = snow.tone * brightness;
  SNOW_UNIFORMS.uSnowBody.value.set(snow.fluff, snow.glow, snow.sheen, snow.streaming);
  SNOW_UNIFORMS.uSnowDry.value.setRGB(...dry).multiplyScalar(tone);
  SNOW_UNIFORMS.uSnowPressed.value.setRGB(...pressed).multiplyScalar(tone);
  const glow = SNOW_UNIFORMS.uSnowGlow.value.setHSL(snow.glowHue / 360, GLOW_DEPTH, 0.6);
  glow.multiplyScalar(1 / Math.max(glow.r, glow.g, glow.b));
  SNOW_UNIFORMS.uSnowRelief.value.set(snow.grain, 1 / snow.grainSize, snow.swell, octaves);
  SNOW_UNIFORMS.uSnowSparkle.value.set(snow.sparkle, snow.sparkleSize);
  const wind = SNOW_UNIFORMS.uSnowWind.value;
  wind.setX(-Math.sin(windBearing * DEGREE)).setY(-Math.cos(windBearing * DEGREE));
}

/** Let the wind blow on. */
export function blowSnow(seconds: number): void {
  const wind = SNOW_UNIFORMS.uSnowWind.value;
  wind.setZ((wind.z + seconds * WIND_SPEED) % WIND_WRAP);
}
