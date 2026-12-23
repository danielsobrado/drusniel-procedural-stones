import * as THREE from 'three';
import type { GradientBackdrop } from '../config/looksConfig';
import { fieldNoise } from '../world/stones/formation/FieldNoise';

const WIDTH = 1024;
const HEIGHT = 512;
/** Elevations, in degrees, where the colour bands sit. */
const MIDDLE_AT = 13;
const TOP_AT = 48;
const CLOUD_BAND = [1, 30] as const;
const CLOUD_STRETCH = 3.4;
const CLOUD_SEED = 911;

function smooth(value: number, from: number, to: number): number {
  const share = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return share * share * (3 - 2 * share);
}

/** Paint a dusk sky: three colour bands from the horizon up, crossed by soft clouds. */
export function createGradientSky({ horizon, middle, top, cloud, cover }: GradientBackdrop): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context = canvas.getContext('2d');
  if (context === null) {
    throw new Error('A 2D canvas is needed to paint the sky.');
  }
  const image = context.createImageData(WIDTH, HEIGHT);
  const channels = [horizon, middle, top, cloud].map((hex) => {
    const value = parseInt(hex.slice(1), 16);
    return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
  });
  for (let row = 0; row < HEIGHT; row += 1) {
    const elevation = 90 - ((row + 0.5) / HEIGHT) * 180;
    const lower = smooth(elevation, -2, MIDDLE_AT);
    const upper = smooth(elevation, MIDDLE_AT * 0.6, TOP_AT);
    const band = smooth(elevation, CLOUD_BAND[0], 9) * (1 - smooth(elevation, 18, CLOUD_BAND[1]));
    for (let column = 0; column < WIDTH; column += 1) {
      let amount = 0;
      if (band > 0) {
        const turn = (column / WIDTH) * Math.PI * 2;
        const x = Math.cos(turn) * CLOUD_STRETCH;
        const z = Math.sin(turn) * CLOUD_STRETCH;
        const y = elevation * 0.19;
        let sum = 0;
        let weight = 0.5;
        for (let octave = 0, scale = 1; octave < 5; octave += 1, scale *= 2.1) {
          sum += fieldNoise(x * scale, y * scale, z * scale, CLOUD_SEED + octave) * weight;
          weight *= 0.5;
        }
        amount = smooth(sum, 0.66 - cover * 0.3, 0.78 - cover * 0.3) * band * 0.85;
      }
      const at = (row * WIDTH + column) * 4;
      for (let channel = 0; channel < 3; channel += 1) {
        const base = channels[0][channel] + (channels[1][channel] - channels[0][channel]) * lower;
        const sky = base + (channels[2][channel] - base) * upper;
        image.data[at + channel] = sky + (channels[3][channel] - sky) * amount;
      }
      image.data[at + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
