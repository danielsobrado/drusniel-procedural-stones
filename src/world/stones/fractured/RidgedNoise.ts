const OCTAVES = 4;
const LACUNARITY = 2.1;
const GAIN = 0.5;

function lattice(x: number, y: number, z: number, seed: number): number {
  const value = Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + seed * 53.3) * 43758.5453;
  return value - Math.floor(value);
}

function fade(value: number): number {
  return value * value * (3 - 2 * value);
}

export function valueNoise3(x: number, y: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const u = fade(x - ix);
  const v = fade(y - iy);
  const w = fade(z - iz);
  const row = (dy: number, dz: number): number => {
    const start = lattice(ix, iy + dy, iz + dz, seed);
    return start + (lattice(ix + 1, iy + dy, iz + dz, seed) - start) * u;
  };
  const plane = (dz: number): number => {
    const start = row(0, dz);
    return start + (row(1, dz) - start) * v;
  };
  const near = plane(0);
  return near + (plane(1) - near) * w;
}

/** Fractal noise folded into sharp crests. */
export function ridgedNoise3(x: number, y: number, z: number, seed: number): number {
  let sum = 0;
  let amplitude = GAIN;
  let frequency = 1;
  for (let octave = 0; octave < OCTAVES; octave += 1) {
    const noise = valueNoise3(x * frequency, y * frequency, z * frequency, seed + octave);
    const ridge = 1 - Math.abs(noise * 2 - 1);
    sum += ridge * ridge * amplitude;
    amplitude *= GAIN;
    frequency *= LACUNARITY;
  }
  return sum;
}
