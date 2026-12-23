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
  /** Preference for the steps below sheet joints. */
  readonly ledges: number;
  /** Flattens patches into level bands. */
  readonly layered: number;
  /** Pull of the baked band below open edges. */
  readonly lip: number;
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
  /** Step below a sheet joint, 0 to 1. */
  readonly ledge?: number;
  /** Baked moss mask; its upper range marks the band below an open edge. */
  readonly baked?: number;
}

const OCTAVES = [
  { frequency: 1, weight: 0.56 },
  { frequency: 2.7, weight: 0.29 },
  { frequency: 7.3, weight: 0.15 }
] as const;
const NOISE_CONTRAST = 2.4;
const SHELTER = 0.3;
const LAYERING = 2.4;
const LEDGE_MEAN = 0.2;
const SLOPE: readonly [number, number] = [-0.45, 0.95];
/** Signal needed at no cover and at full cover. */
const EDGE: readonly [number, number] = [1.5, -0.35];
/** Baked values below this are ordinary moss, not an edge that it rolls over. */
const LIP: readonly [number, number] = [0.2, 1];
const RIM: readonly [number, number] = [-0.05, 0.12];

function smoothstep(from: number, to: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

function hash(x: number, y: number, z: number): number {
  let a = x * 0.1031;
  let b = y * 0.1031;
  let c = z * 0.1031;
  a -= Math.floor(a);
  b -= Math.floor(b);
  c -= Math.floor(c);
  const mixed = a * (c + 31.32) + b * (b + 31.32) + c * (a + 31.32);
  const value = (a + b + mixed * 2) * (c + mixed);
  return value - Math.floor(value);
}

/** The shader's stoneNoise3. */
export function stoneNoise(x: number, y: number, z: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const w = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iy, iz);
  const b = hash(ix, iy + 1, iz);
  const c = hash(ix, iy, iz + 1);
  const d = hash(ix, iy + 1, iz + 1);
  const near = a + (hash(ix + 1, iy, iz) - a) * u;
  const nearTop = b + (hash(ix + 1, iy + 1, iz) - b) * u;
  const far = c + (hash(ix + 1, iy, iz + 1) - c) * u;
  const farTop = d + (hash(ix + 1, iy + 1, iz + 1) - d) * u;
  const front = near + (nearTop - near) * v;
  return front + (far + (farTop - far) * v - front) * w;
}

/** Moss amount from 0 on bare rock to 1 well inside a patch. */
export function mossAmount(site: MossSite, growth: StoneMossGrowth): number {
  if (growth.cover <= 0) {
    return 0;
  }
  const slope = smoothstep(...SLOPE, site.up);
  const patch = OCTAVES.reduce((sum, { frequency, weight }) => {
    const scale = frequency / growth.patchSize;
    const level = scale * (1 + growth.layered * LAYERING);
    return sum + weight * stoneNoise(site.x * scale, site.y * level, site.z * scale);
  }, -0.5);
  const signal =
    slope +
    patch * NOISE_CONTRAST * growth.patchiness +
    site.occlusion * SHELTER * slope +
    ((site.ledge ?? 0) - LEDGE_MEAN) * growth.ledges +
    smoothstep(...LIP, site.baked ?? 0) * growth.lip;
  const edge = EDGE[0] + (EDGE[1] - EDGE[0]) * growth.cover;
  return smoothstep(edge + RIM[0], edge + RIM[1], signal);
}

const float = (value: number): string => value.toFixed(4);

/** Signal above the moss edge; the rim is where it crosses zero. `habit` holds ledges, layering and lip. */
export const STONE_MOSS_FIELD = `
float stoneMossSignal(vec3 point, float up, float occlusion, float ledge, float baked, vec4 growth, vec3 habit) {
  float slope = smoothstep(${float(SLOPE[0])}, ${float(SLOPE[1])}, up);
  vec3 p = point / growth.z;
  p.y *= 1.0 + habit.y * ${float(LAYERING)};
  float patches = ${OCTAVES.map(
    ({ frequency, weight }) => `${float(weight)} * stoneNoise3(p * ${float(frequency)})`
  ).join(' + ')} - 0.5;
  return slope + patches * ${float(NOISE_CONTRAST)} * growth.y +
    occlusion * ${float(SHELTER)} * slope + (ledge - ${float(LEDGE_MEAN)}) * habit.x +
    smoothstep(${float(LIP[0])}, ${float(LIP[1])}, baked) * habit.z -
    mix(${float(EDGE[0])}, ${float(EDGE[1])}, growth.x);
}

float stoneMossAmount(float signal) {
  return smoothstep(${float(RIM[0])}, ${float(RIM[1])}, signal);
}
`;
