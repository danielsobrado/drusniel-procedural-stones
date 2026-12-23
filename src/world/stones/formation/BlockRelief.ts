const UNIT = 1 / 1023;
const JITTER = 0.8;

function cellHash(x: number, y: number, z: number, seed: number): number {
  let value = Math.imul(x, 374761393) ^ Math.imul(y, 1103515245) ^ Math.imul(z, 668265263) ^ seed;
  value = Math.imul(value ^ (value >>> 13), 1274126177);
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
  return (value ^ (value >>> 15)) >>> 0;
}

export interface BlockSample {
  /** Depth of the block's face below the original surface, in 0..1, tilted across the block. */
  depth: number;
  /** Closeness to the joint between two blocks: 0 on it, about 1 in a block's middle. */
  joint: number;
  /** Steady random share of the nearest block and of the joint to its neighbour. */
  block: number;
  seam: number;
}

/**
 * Rock breaks into blocks: find the jittered block around a point. Every block
 * keeps a flat, slightly tilted face, so neighbours meet in hard steps.
 */
export function sampleBlocks(x: number, y: number, z: number, seed: number, out: BlockSample): void {
  const baseX = Math.floor(x - 0.5);
  const baseY = Math.floor(y - 0.5);
  const baseZ = Math.floor(z - 0.5);
  let first = Infinity;
  let second = Infinity;
  let nearest = 0;
  let other = 0;
  let offsetX = 0;
  let offsetY = 0;
  let offsetZ = 0;
  for (let corner = 0; corner < 8; corner += 1) {
    const cellX = baseX + (corner & 1);
    const cellY = baseY + ((corner >> 1) & 1);
    const cellZ = baseZ + (corner >> 2);
    const hash = cellHash(cellX, cellY, cellZ, seed);
    const dx = x - cellX - 0.5 - ((hash & 1023) * UNIT - 0.5) * JITTER;
    const dy = y - cellY - 0.5 - (((hash >>> 10) & 1023) * UNIT - 0.5) * JITTER;
    const dz = z - cellZ - 0.5 - (((hash >>> 20) & 1023) * UNIT - 0.5) * JITTER;
    const distance = dx * dx + dy * dy + dz * dz;
    if (distance < first) {
      second = first;
      other = nearest;
      first = distance;
      nearest = hash;
      offsetX = dx;
      offsetY = dy;
      offsetZ = dz;
    } else if (distance < second) {
      second = distance;
      other = hash;
    }
  }
  const mixed = Math.imul(nearest, 0x2c1b3c6d) >>> 0;
  const share = (mixed & 1023) * UNIT;
  const tilt =
    offsetX * (((mixed >>> 10) & 1023) * UNIT - 0.5) +
    offsetZ * (((mixed >>> 20) & 1023) * UNIT - 0.5) +
    offsetY * ((nearest & 1023) * UNIT - 0.5);
  out.depth = share * share + tilt;
  out.joint = Math.sqrt(second) - Math.sqrt(first);
  out.block = share;
  out.seam = ((Math.imul(nearest ^ other, 0x297a2d39) >>> 8) & 1023) * UNIT;
}
