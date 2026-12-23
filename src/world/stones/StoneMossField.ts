/**
 * Where moss grows, as one formula written twice: the shader colours the carpet
 * with it and the scatter plants fronds with it, so both agree on every edge.
 */

export interface StoneMossGrowth {
  /** Share of the suitable surface that is covered, 0 to 1. */
  readonly cover: number;
  readonly patchiness: number;
  /** Size of a patch in metres. */
  readonly patchSize: number;
}

export interface MossSite {
  /** Position in metres, fixed to the stone and shifted by its seed. */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Vertical part of the surface normal. */
  readonly up: number;
  /** Baked occlusion, 0 in the open. */
  readonly occlusion: number;
}

const OCTAVES = [
  { frequency: 1, weight: 0.56 },
  { frequency: 2.7, weight: 0.29 },
  { frequency: 7.3, weight: 0.15 }
] as const;
const NOISE_CONTRAST = 2.4;
const SHELTER = 0.3;
const SLOPE: readonly [number, number] = [-0.45, 0.95];
/** Signal needed at no cover and at full cover. */
const EDGE: readonly [number, number] = [1.5, -0.35];
const RIM: readonly [number, number] = [-0.05, 0.12];

function smoothstep(from: number, to: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

function fract(value: number): number {
  return value - Math.floor(value);
}

function hash(x: number, y: number, z: number): number {
  let a = fract(x * 0.1031);
  let b = fract(y * 0.1031);
  let c = fract(z * 0.1031);
  const mixed = a * (c + 31.32) + b * (b + 31.32) + c * (a + 31.32);
  a += mixed;
  b += mixed;
  c += mixed;
  return fract((a + b) * c);
}

/** The shader's stoneNoise3. */
export function stoneNoise(x: number, y: number, z: number): number {
  const [ix, iy, iz] = [Math.floor(x), Math.floor(y), Math.floor(z)];
  const fade = (t: number): number => t * t * (3 - 2 * t);
  const [u, v, w] = [fade(x - ix), fade(y - iy), fade(z - iz)];
  const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
  const plane = (dz: number): number =>
    mix(
      mix(hash(ix, iy, iz + dz), hash(ix + 1, iy, iz + dz), u),
      mix(hash(ix, iy + 1, iz + dz), hash(ix + 1, iy + 1, iz + dz), u),
      v
    );
  return mix(plane(0), plane(1), w);
}

/** Moss amount from 0 on bare rock to 1 well inside a patch. */
export function mossAmount(site: MossSite, growth: StoneMossGrowth): number {
  if (growth.cover <= 0) {
    return 0;
  }
  const slope = smoothstep(...SLOPE, site.up);
  const patch = OCTAVES.reduce((sum, { frequency, weight }) => {
    const scale = frequency / growth.patchSize;
    return sum + weight * stoneNoise(site.x * scale, site.y * scale, site.z * scale);
  }, -0.5);
  const signal =
    slope + patch * NOISE_CONTRAST * growth.patchiness + site.occlusion * SHELTER * slope;
  const edge = EDGE[0] + (EDGE[1] - EDGE[0]) * growth.cover;
  return smoothstep(edge + RIM[0], edge + RIM[1], signal);
}

const float = (value: number): string => value.toFixed(4);

/** Signal above the moss edge; the rim is where it crosses zero. */
export const STONE_MOSS_FIELD = `
float stoneMossSignal(vec3 point, float up, float occlusion, vec4 growth) {
  float slope = smoothstep(${float(SLOPE[0])}, ${float(SLOPE[1])}, up);
  vec3 p = point / growth.z;
  float patches = ${OCTAVES.map(
    ({ frequency, weight }) => `${float(weight)} * stoneNoise3(p * ${float(frequency)})`
  ).join(' + ')} - 0.5;
  return slope + patches * ${float(NOISE_CONTRAST)} * growth.y +
    occlusion * ${float(SHELTER)} * slope -
    mix(${float(EDGE[0])}, ${float(EDGE[1])}, growth.x);
}

float stoneMossAmount(float signal) {
  return smoothstep(${float(RIM[0])}, ${float(RIM[1])}, signal);
}
`;
