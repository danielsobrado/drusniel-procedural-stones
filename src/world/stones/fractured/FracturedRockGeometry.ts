import type { FracturedRockSpec } from '../../../config/fracturedRockConfig';
import { smoothstep } from '../StoneVertexShading';
import { createIcosphere, type IndexedMesh } from './Icosphere';
import { ridgedNoise3 } from './RidgedNoise';
import type { FracturedRockControls } from './FracturedRockShape';

const BASE_RADIUS = 1.06;
const MINIMUM_RADIUS = 0.4;
const PLANE_FACING_START = 0.1;
const PLANE_FACING_FLOOR = 0.26;
const UNSET_RADIUS = 10;

const PRIMARY_RELIEF = { frequency: [1.65, 1.55, 1.65], mean: 0.46 } as const;
const FINE_RELIEF = {
  frequency: 4.1,
  offset: [4.1, -2.7, 1.9],
  mean: 0.45,
  share: 0.3,
  seedOffset: 37
} as const;
const CHIP = { reach: 2.5, width: 0.11, threshold: 0.38, gain: 2.2 } as const;
const CRACK_WANDER = 0.12;
const STRATA = { warp: 0.2, riser: [0.16, 0.84], gain: 4.2 } as const;
const FOOT = { top: 0.15, bottom: -0.58, floor: 0.85, rib: 0.32, frequency: 2.4, plane: 0.2, seedOffset: 73 } as const;
const CROWN = { start: 0.35, flatten: 0.1 } as const;

const TAPER_WEIGHT = 0.35;
const CROWN_BLEND_START = 0.55;
const LEAN_SHEAR = 0.18;
const MINIMUM_WIDTH_FACTOR = 0.15;

function smoothMin(a: number, b: number, blend: number): number {
  const overlap = Math.max(blend - Math.abs(a - b), 0) / blend;
  return Math.min(a, b) - overlap * overlap * blend * 0.25;
}

/** Distance from the centre to the cleaved surface, before relief. */
function cleave(
  x: number,
  y: number,
  z: number,
  spec: FracturedRockSpec
): { radius: number; seam: number } {
  const [lobeX, lobeY, lobeZ] = spec.lobeShift;
  let radius = BASE_RADIUS * (1 + x * lobeX + y * lobeY + z * lobeZ);
  let closest = UNSET_RADIUS;
  let second = UNSET_RADIUS;
  for (const [normalX, normalY, normalZ, distance] of spec.planes) {
    const facing = x * normalX + y * normalY + z * normalZ;
    if (facing <= PLANE_FACING_START) {
      continue;
    }
    const planeRadius = distance / Math.max(PLANE_FACING_FLOOR, facing);
    if (planeRadius < closest) {
      second = closest;
      closest = planeRadius;
    } else if (planeRadius < second) {
      second = planeRadius;
    }
    radius = smoothMin(radius, planeRadius, spec.cleaveSmooth);
  }
  const seam =
    second < CHIP.reach ? Math.exp(-(((second - closest) / CHIP.width) ** 2)) : 0;
  return { radius, seam };
}

function bedShelf(bed: number, frequency: number): number {
  const phase = bed * frequency;
  const layer = Math.floor(phase);
  return (layer + smoothstep(phase - layer, STRATA.riser[0], STRATA.riser[1])) / frequency;
}

/** Displace a unit direction onto the fractured surface. */
function sculpt(
  x: number,
  y: number,
  z: number,
  spec: FracturedRockSpec
): readonly [number, number, number] {
  const { seed, shatter, size } = spec;
  const cleaved = cleave(x, y, z, spec);
  let radius = cleaved.radius;

  const primary = ridgedNoise3(
    x * PRIMARY_RELIEF.frequency[0],
    y * PRIMARY_RELIEF.frequency[1],
    z * PRIMARY_RELIEF.frequency[2],
    seed
  );
  const fine = ridgedNoise3(
    x * FINE_RELIEF.frequency + FINE_RELIEF.offset[0],
    y * FINE_RELIEF.frequency + FINE_RELIEF.offset[1],
    z * FINE_RELIEF.frequency + FINE_RELIEF.offset[2],
    seed + FINE_RELIEF.seedOffset
  );
  radius +=
    (primary - PRIMARY_RELIEF.mean) * shatter +
    (fine - FINE_RELIEF.mean) * (shatter * FINE_RELIEF.share);
  radius -= cleaved.seam * Math.max(0, fine - CHIP.threshold) * spec.chipDepth * CHIP.gain;

  for (const [normalX, normalY, normalZ, offset, width, depth] of spec.cracks) {
    const distance =
      x * normalX + y * normalY + z * normalZ - offset + (primary - 0.5) * CRACK_WANDER;
    radius -= Math.exp(-((distance / width) ** 2)) * depth;
  }

  const bed =
    y + x * spec.strataTilt[0] + z * spec.strataTilt[1] + (primary - 0.5) * STRATA.warp;
  radius += (bedShelf(bed, spec.strataFreq) - bed) * spec.strataDepth * STRATA.gain;

  const footWeight = 1 - smoothstep(y, FOOT.bottom, FOOT.top);
  const rib =
    FOOT.floor +
    FOOT.rib *
      ridgedNoise3(x * FOOT.frequency, FOOT.plane, z * FOOT.frequency, seed + FOOT.seedOffset);
  const crown = y > CROWN.start ? 1 - CROWN.flatten * (y - CROWN.start) : 1;
  const horizontal = Math.max(MINIMUM_RADIUS, radius * (1 + footWeight * spec.baseFlare * rib));
  const vertical = Math.max(MINIMUM_RADIUS, radius * crown);
  return [x * horizontal * size[0], y * vertical * size[1], z * horizontal * size[2]];
}

/** Rest the rock on y = 0, centred on its footprint. */
function ground(positions: Float32Array): void {
  const minimum = [Infinity, Infinity, Infinity];
  const maximum = [-Infinity, -Infinity, -Infinity];
  for (let index = 0; index < positions.length; index += 1) {
    const axis = index % 3;
    minimum[axis] = Math.min(minimum[axis], positions[index]);
    maximum[axis] = Math.max(maximum[axis], positions[index]);
  }
  const offset = [
    (minimum[0] + maximum[0]) / 2,
    minimum[1],
    (minimum[2] + maximum[2]) / 2
  ];
  for (let index = 0; index < positions.length; index += 1) {
    positions[index] -= offset[index % 3];
  }
}

/** Taper, crown width and lean, applied to the grounded body by height. */
function reshape(positions: Float32Array, controls: FracturedRockControls): void {
  const { taperScale, topScale, leanScale } = controls;
  if (taperScale === 1 && topScale === 1 && leanScale === 1) {
    return;
  }
  let height = 0;
  for (let offset = 1; offset < positions.length; offset += 3) {
    height = Math.max(height, positions[offset]);
  }
  for (let offset = 0; offset < positions.length; offset += 3) {
    const y = positions[offset + 1];
    const level = y / height;
    const crownBlend = Math.max(0, (level - CROWN_BLEND_START) / (1 - CROWN_BLEND_START));
    const factor = Math.max(
      MINIMUM_WIDTH_FACTOR,
      (1 - (taperScale - 1) * TAPER_WEIGHT * level) * (1 + (topScale - 1) * crownBlend)
    );
    positions[offset] = positions[offset] * factor + (leanScale - 1) * LEAN_SHEAR * y;
    positions[offset + 2] *= factor;
  }
}

export function buildFracturedRockGeometry(
  spec: FracturedRockSpec,
  detail: number,
  controls: FracturedRockControls
): IndexedMesh {
  const mesh = createIcosphere(detail);
  const { positions } = mesh;
  for (let offset = 0; offset < positions.length; offset += 3) {
    const point = sculpt(positions[offset], positions[offset + 1], positions[offset + 2], spec);
    positions[offset] = point[0] * spec.scale;
    positions[offset + 1] = point[1] * spec.scale;
    positions[offset + 2] = point[2] * spec.scale;
  }
  ground(positions);
  reshape(positions, controls);
  return mesh;
}

/** Area-weighted smooth normals of a welded mesh. */
export function computeSmoothNormals({ positions, indices }: IndexedMesh): Float32Array {
  const normals = new Float32Array(positions.length);
  for (let face = 0; face < indices.length; face += 3) {
    const a = indices[face] * 3;
    const b = indices[face + 1] * 3;
    const c = indices[face + 2] * 3;
    const ux = positions[c] - positions[b];
    const uy = positions[c + 1] - positions[b + 1];
    const uz = positions[c + 2] - positions[b + 2];
    const vx = positions[a] - positions[b];
    const vy = positions[a + 1] - positions[b + 1];
    const vz = positions[a + 2] - positions[b + 2];
    const normal = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    for (const corner of [a, b, c]) {
      normals[corner] += normal[0];
      normals[corner + 1] += normal[1];
      normals[corner + 2] += normal[2];
    }
  }
  for (let offset = 0; offset < normals.length; offset += 3) {
    const length = Math.hypot(normals[offset], normals[offset + 1], normals[offset + 2]) || 1;
    normals[offset] /= length;
    normals[offset + 1] /= length;
    normals[offset + 2] /= length;
  }
  return normals;
}
