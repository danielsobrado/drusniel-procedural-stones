import { createCloud, SH0, type SplatCloud } from './SplatCloud';

const MAGIC = 0x5053474e;
const HEADER = 16;
/** Version 3 is the newest that is packed with gzip, which every browser and tool can undo. */
const VERSION = 3;
const MOST_FRACTION = 12;
const COLOR_SCALE = 0.15;
const SH1_BUCKET = 1 << 3;
const HALF_ROOT = Math.SQRT1_2;
const SMALL_STEPS = (1 << 9) - 1;
const MOST_SPLATS = 20_000_000;

const byte = (value: number): number => Math.min(255, Math.max(0, Math.round(value)));

async function through(bytes: Uint8Array<ArrayBuffer>, stream: CompressionStream | DecompressionStream): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
}

/** Three smaller parts of a unit quaternion and which one is left out, in 32 bits. */
function packRotation(parts: ArrayLike<number>, at: number): number {
  let largest = 0;
  for (let part = 1; part < 4; part += 1) {
    if (Math.abs(parts[at + part]) > Math.abs(parts[at + largest])) {
      largest = part;
    }
  }
  const flipped = parts[at + largest] < 0;
  let packed = largest;
  for (let part = 0; part < 4; part += 1) {
    if (part !== largest) {
      const negative = parts[at + part] < 0 !== flipped ? 1 : 0;
      const size = Math.min(SMALL_STEPS, Math.floor((SMALL_STEPS * Math.abs(parts[at + part])) / HALF_ROOT + 0.5));
      packed = packed * 1024 + negative * 512 + size;
    }
  }
  return packed;
}

function unpackRotation(packed: number, target: Float32Array, at: number): void {
  const largest = Math.floor(packed / 2 ** 30);
  let left = packed % 2 ** 30;
  let sum = 0;
  for (let part = 3; part >= 0; part -= 1) {
    if (part !== largest) {
      const bits = left % 1024;
      left = Math.floor(left / 1024);
      const value = ((bits % 512) / SMALL_STEPS) * HALF_ROOT;
      target[at + part] = bits >= 512 ? -value : value;
      sum += value * value;
    }
  }
  target[at + largest] = Math.sqrt(Math.max(0, 1 - sum));
}

/** Write SPZ, about a tenth of the size of PLY. */
export async function writeSpz(cloud: SplatCloud): Promise<Uint8Array<ArrayBuffer>> {
  const { count, position, scale, rotation, opacity, color, sh1 } = cloud;
  let farthest = 0;
  for (const value of position) {
    farthest = Math.max(farthest, Math.abs(value));
  }
  const fraction = Math.max(0, Math.min(MOST_FRACTION, Math.floor(Math.log2((2 ** 23 - 1) / Math.max(1e-6, farthest)))));
  const packed = new Uint8Array(HEADER + count * (9 + 1 + 3 + 3 + 4 + (sh1 === null ? 0 : 9)));
  const view = new DataView(packed.buffer);
  view.setUint32(0, MAGIC, true);
  view.setUint32(4, VERSION, true);
  view.setUint32(8, count, true);
  packed.set([sh1 === null ? 0 : 1, fraction], 12);
  let at = HEADER;
  for (const value of position) {
    const fixed = Math.round(value * 2 ** fraction);
    packed[at] = fixed & 255;
    packed[at + 1] = (fixed >> 8) & 255;
    packed[at + 2] = (fixed >> 16) & 255;
    at += 3;
  }
  const put = (values: Float32Array, pack: (value: number) => number): void => {
    for (const value of values) {
      packed[at] = pack(value);
      at += 1;
    }
  };
  put(opacity, (value) => byte(value * 255));
  put(color, (value) => byte(((value - 0.5) / SH0) * COLOR_SCALE * 255 + 127.5));
  put(scale, (value) => byte((Math.log(Math.max(1e-9, value)) + 10) * 16));
  for (let index = 0; index < count; index += 1) {
    view.setUint32(at, packRotation(rotation, index * 4), true);
    at += 4;
  }
  if (sh1 !== null) {
    put(sh1, (value) => byte(Math.floor((Math.round(value * 128) + 128 + SH1_BUCKET / 2) / SH1_BUCKET) * SH1_BUCKET));
  }
  return through(packed, new CompressionStream('gzip'));
}

export function isSpz(file: Uint8Array): boolean {
  return (file[0] === 0x1f && file[1] === 0x8b) || new TextDecoder('latin1').decode(file.subarray(0, 4)) === 'NGSP';
}

/** Read SPZ of versions 2 and 3; harmonics beyond the linear ones are left out. */
export async function readSpz(file: Uint8Array<ArrayBuffer>): Promise<SplatCloud> {
  if (file[0] !== 0x1f || file[1] !== 0x8b) {
    throw new Error('This SPZ file is of version 4 or no SPZ file. Save it as version 3 or as PLY.');
  }
  const packed = await through(file, new DecompressionStream('gzip'));
  const view = new DataView(packed.buffer);
  if (packed.length < HEADER || view.getUint32(0, true) !== MAGIC) {
    throw new Error('This is not an SPZ file.');
  }
  const version = view.getUint32(4, true);
  const count = view.getUint32(8, true);
  const [degree, fraction] = packed.subarray(12, 14);
  if (version !== 2 && version !== 3) {
    throw new Error(`SPZ version ${version} cannot be read here.`);
  }
  const turns = version === 3 ? 4 : 3;
  const harmonics = (degree * (degree + 2)) * 3;
  if (count > MOST_SPLATS || degree > 4 || packed.length < HEADER + count * (16 + turns + harmonics)) {
    throw new Error('This SPZ file is damaged.');
  }
  const cloud = createCloud(count, degree > 0);
  let at = HEADER;
  const unit = 2 ** -fraction;
  for (let index = 0; index < count * 3; index += 1) {
    cloud.position[index] = (((packed[at] | (packed[at + 1] << 8) | (packed[at + 2] << 16)) << 8) >> 8) * unit;
    at += 3;
  }
  const take = (target: Float32Array, unpack: (value: number) => number): void => {
    for (let index = 0; index < target.length; index += 1) {
      target[index] = unpack(packed[at + index]);
    }
    at += target.length;
  };
  take(cloud.opacity, (value) => value / 255);
  take(cloud.color, (value) => ((value / 255 - 0.5) / COLOR_SCALE) * SH0 + 0.5);
  take(cloud.scale, (value) => Math.exp(value / 16 - 10));
  for (let index = 0; index < count; index += 1) {
    if (turns === 4) {
      unpackRotation(view.getUint32(at, true), cloud.rotation, index * 4);
    } else {
      const [x, y, z] = [packed[at], packed[at + 1], packed[at + 2]].map((value) => value / 127.5 - 1);
      cloud.rotation.set([x, y, z, Math.sqrt(Math.max(0, 1 - x * x - y * y - z * z))], index * 4);
    }
    at += turns;
  }
  if (cloud.sh1 !== null) {
    for (let index = 0; index < count; index += 1) {
      for (let part = 0; part < 9; part += 1) {
        cloud.sh1[index * 9 + part] = (packed[at + index * harmonics + part] - 128) / 128;
      }
    }
  }
  return cloud;
}
