import * as THREE from 'three';
import { StoneRandom } from '../world/stones/StoneRandom';

const SIZE = 1024;
const RIPPLE_SIZE = 512;
const TAU = Math.PI * 2;

/** Smooth noise that repeats after `period` steps. */
function tiled(seed: number, period: number): (x: number, y: number) => number {
  const random = StoneRandom.fromSeed(seed);
  const table = Float32Array.from({ length: period * period }, () => random.range(0, 1));
  const wrap = (value: number): number => ((value % period) + period) % period;
  return (x, y) => {
    const [ix, iy] = [Math.floor(x), Math.floor(y)];
    const [fx, fy] = [x - ix, y - iy];
    const [u, v] = [fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)];
    const [x0, x1, y0, y1] = [wrap(ix), wrap(ix + 1), wrap(iy) * period, wrap(iy + 1) * period];
    const low = table[x0 + y0] + (table[x1 + y0] - table[x0 + y0]) * u;
    const high = table[x0 + y1] + (table[x1 + y1] - table[x0 + y1]) * u;
    return low + (high - low) * v;
  };
}

/** Adds soft dots to one layer; everything wraps round at the edges. */
class Layer {
  public readonly values = new Float32Array(SIZE * SIZE);

  public dot(x: number, y: number, radius: number, strength: number): void {
    const reach = Math.ceil(radius * 2);
    const [cx, cy] = [Math.round(x), Math.round(y)];
    for (let dy = -reach; dy <= reach; dy += 1) {
      for (let dx = -reach; dx <= reach; dx += 1) {
        const [ax, ay] = [cx + dx - x, cy + dy - y];
        const fall = Math.exp(-(ax * ax + ay * ay) / (radius * radius));
        const at = ((cx + dx) & (SIZE - 1)) + ((cy + dy) & (SIZE - 1)) * SIZE;
        this.values[at] = Math.max(this.values[at], strength * fall) + strength * fall * 0.12;
      }
    }
  }
}

/** What is frozen into clear ice: fibres, white fracture sheets, bubbles and cloudiness. Along v runs the round of the vault. */
export function createIceStructure(seed = 5): THREE.DataTexture {
  const random = StoneRandom.fromSeed(seed);
  const turn = tiled(seed + 1, 5);
  const [fibres, sheets, bubbles] = [new Layer(), new Layer(), new Layer()];
  const headingAt = (x: number, y: number): number => Math.PI / 2 + (turn((x / SIZE) * 5, (y / SIZE) * 5) - 0.5) * 2.6;

  // Healed cracks: uneven threads that fork, break off and start again.
  const thread = (x: number, y: number, bearing: number, length: number, width: number, shade: number, forks: number): void => {
    let heading = bearing;
    let drift = random.signed(0.006);
    let pause = 0;
    let level = 1;
    for (let far = 0; far < length; far += 0.8) {
      if (random.range(0, 1) < 0.012) {
        drift = random.signed(0.012);
        level = random.range(0.25, 1);
      }
      if (random.range(0, 1) < 0.006) {
        pause = random.range(6, 40);
      }
      if (random.range(0, 1) < 0.004) {
        heading += random.signed(0.8);
      }
      heading += drift * 0.8;
      x += Math.cos(heading) * 0.8;
      y += Math.sin(heading) * 0.8;
      pause -= 0.8;
      const share = far / length;
      if (pause <= 0) {
        fibres.dot(x, y, width * (1 - 0.6 * share), shade * level * Math.min(1, share * 12) * (1 - share) ** 0.5);
      }
      if (forks > 0 && random.range(0, 1) < 0.007) {
        thread(x, y, heading + random.signed(0.9), length * random.range(0.15, 0.5) * (1 - share), width * 0.75, shade * 0.75, forks - 1);
      }
    }
  };
  for (let group = 0; group < 26; group += 1) {
    const [gx, gy] = [random.range(0, SIZE), random.range(0, SIZE)];
    const bearing = headingAt(gx, gy) + random.signed(0.9);
    const many = 1 + Math.floor(random.range(0, 1) ** 2 * 7);
    for (let strand = 0; strand < many; strand += 1) {
      thread(gx + random.signed(70), gy + random.signed(70), bearing + random.signed(0.35), random.range(60, 520), random.range(0.6, 1.5), random.range(0.25, 1) ** 1.4, 2);
    }
  }

  // Cracks run straight, fork, and carry a pale sheet on one side.
  const crack = (x: number, y: number, heading: number, length: number, strength: number, depth: number): void => {
    const side = random.range(0, 1) < 0.5 ? -1 : 1;
    const veil = random.range(0, 1) < 0.45 ? random.range(40, 120) : random.range(3, 24);
    let bearing = heading;
    for (let far = 0; far < length; far += 1) {
      const fade = 1 - far / length;
      if (random.range(0, 1) < 0.03) {
        bearing += random.signed(0.4);
      }
      x += Math.cos(bearing);
      y += Math.sin(bearing);
      sheets.dot(x, y, 0.75, strength * (0.35 + 0.65 * fade));
      const reach = veil * Math.sin(Math.PI * fade) * (0.6 + 0.4 * Math.sin(far * 0.05 + veil));
      for (let step = 2; step < reach; step += 1) {
        const px = Math.round(x - Math.sin(bearing) * step * side) & (SIZE - 1);
        const py = Math.round(y + Math.cos(bearing) * step * side) & (SIZE - 1);
        const at = px + py * SIZE;
        sheets.values[at] = Math.max(sheets.values[at], strength * 0.42 * (1 - step / reach) ** 1.6);
      }
      if (depth > 0 && random.range(0, 1) < 0.012) {
        crack(x, y, bearing + random.signed(1.2), length * random.range(0.2, 0.5), strength * 0.7, depth - 1);
      }
    }
  };
  for (let index = 0; index < 22; index += 1) {
    crack(random.range(0, SIZE), random.range(0, SIZE), random.range(0, TAU), random.range(90, 420), random.range(0.35, 1), 2);
  }

  for (let trail = 0; trail < 130; trail += 1) {
    let [x, y] = [random.range(0, SIZE), random.range(0, SIZE)];
    const many = random.range(8, 60);
    const loose = random.range(1, 14);
    for (let index = 0; index < many; index += 1) {
      const heading = headingAt(x, y);
      x += Math.cos(heading) * random.range(2, 9);
      y += Math.sin(heading) * random.range(2, 9);
      bubbles.dot(x + random.signed(loose), y + random.signed(loose), random.range(0.6, 1.1) + random.range(0, 1) ** 6 * 2.6, random.range(0.35, 1));
    }
  }

  const octaves = [4, 9, 17].map((period, index) => [tiled(seed + 11 + index, period), period, 0.42 ** index] as const);
  const data = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      const at = x + y * SIZE;
      const cloud = octaves.reduce((sum, [noise, period, share]) => sum + noise((x / SIZE) * period, (y / SIZE) * period) * share, 0) / 1.5964;
      data[at * 4] = Math.min(1, fibres.values[at] * 0.8) * 255;
      data[at * 4 + 1] = Math.min(1, sheets.values[at]) * 255;
      data[at * 4 + 2] = Math.min(1, bubbles.values[at]) * 255;
      data[at * 4 + 3] = cloud * 255;
    }
  }
  return finished(data, SIZE);
}

/** Small melt cups as a slope (red, green), their height (blue) and speckles (alpha). */
export function createRippleMap(seed = 9): THREE.DataTexture {
  const random = StoneRandom.fromSeed(seed);
  const cells = 13;
  const points = Array.from({ length: cells * cells }, () => [random.range(0.1, 0.9), random.range(0.1, 0.9), random.range(0.7, 1.2)] as const);
  const height = new Float32Array(RIPPLE_SIZE * RIPPLE_SIZE);
  const sway = tiled(seed + 3, 7);
  const speck = tiled(seed + 4, 128);
  for (let y = 0; y < RIPPLE_SIZE; y += 1) {
    for (let x = 0; x < RIPPLE_SIZE; x += 1) {
      const [px, py] = [(x / RIPPLE_SIZE) * 7, (y / RIPPLE_SIZE) * 7];
      const u = (x / RIPPLE_SIZE) * cells + (sway(px, py) - 0.5) * 1.3;
      const v = (y / RIPPLE_SIZE) * cells + (sway(py + 3, px + 1) - 0.5) * 1.3;
      const [iu, iv] = [Math.floor(u), Math.floor(v)];
      let least = 9;
      for (let dv = -1; dv <= 1; dv += 1) {
        for (let du = -1; du <= 1; du += 1) {
          const [cx, cy, wide] = points[(((iu + du) % cells) + cells) % cells + ((((iv + dv) % cells) + cells) % cells) * cells];
          least = Math.min(least, ((iu + du + cx - u) ** 2 + (iv + dv + cy - v) ** 2) * wide);
        }
      }
      height[x + y * RIPPLE_SIZE] = Math.min(1, least * 1.4);
    }
  }
  const data = new Uint8Array(RIPPLE_SIZE * RIPPLE_SIZE * 4);
  const mask = RIPPLE_SIZE - 1;
  for (let y = 0; y < RIPPLE_SIZE; y += 1) {
    for (let x = 0; x < RIPPLE_SIZE; x += 1) {
      const at = x + y * RIPPLE_SIZE;
      const dx = height[((x + 1) & mask) + y * RIPPLE_SIZE] - height[((x - 1) & mask) + y * RIPPLE_SIZE];
      const dy = height[x + ((y + 1) & mask) * RIPPLE_SIZE] - height[x + ((y - 1) & mask) * RIPPLE_SIZE];
      data[at * 4] = Math.min(255, Math.max(0, 127.5 + dx * 900));
      data[at * 4 + 1] = Math.min(255, Math.max(0, 127.5 + dy * 900));
      data[at * 4 + 2] = height[at] * 255;
      data[at * 4 + 3] = speck(x / 4, y / 4) * 255;
    }
  }
  return finished(data, RIPPLE_SIZE);
}

function finished(data: Uint8Array, size: number): THREE.DataTexture {
  const texture = new THREE.DataTexture(data as Uint8Array<ArrayBuffer>, size, size);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}
