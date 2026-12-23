const UNIT = 1 / 4294967296;

function lattice(x: number, y: number, z: number, seed: number): number {
  let value = Math.imul(x, 374761393) ^ Math.imul(y, 1103515245) ^ Math.imul(z, 668265263) ^ seed;
  value = Math.imul(value ^ (value >>> 13), 1274126177);
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
  return ((value ^ (value >>> 15)) >>> 0) * UNIT;
}

/** Value noise in 0..1 on an integer lattice, quick enough for field sampling. */
export function fieldNoise(x: number, y: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const w = fz * fz * (3 - 2 * fz);
  const a = lattice(ix, iy, iz, seed);
  const b = lattice(ix, iy + 1, iz, seed);
  const c = lattice(ix, iy, iz + 1, seed);
  const d = lattice(ix, iy + 1, iz + 1, seed);
  const near = a + (lattice(ix + 1, iy, iz, seed) - a) * u;
  const nearTop = b + (lattice(ix + 1, iy + 1, iz, seed) - b) * u;
  const far = c + (lattice(ix + 1, iy, iz + 1, seed) - c) * u;
  const farTop = d + (lattice(ix + 1, iy + 1, iz + 1, seed) - d) * u;
  const front = near + (nearTop - near) * v;
  return front + (far + (farTop - far) * v - front) * w;
}
