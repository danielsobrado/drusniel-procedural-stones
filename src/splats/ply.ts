import { createCloud, SH0, turnedOver, type SplatCloud } from './SplatCloud';

/** Which way is up in a file: trained scans and most tools for them use y down. */
export type UpAxis = 'y-up' | 'y-down';

const LEAST_SHARE = 1e-6;
const LEAST_SCALE = 1e-9;
const MOST_HEADER = 65536;
const TYPES: Readonly<Record<string, readonly [size: number, read: (view: DataView, at: number) => number]>> = {
  float: [4, (view, at) => view.getFloat32(at, true)],
  float32: [4, (view, at) => view.getFloat32(at, true)],
  double: [8, (view, at) => view.getFloat64(at, true)],
  float64: [8, (view, at) => view.getFloat64(at, true)],
  uchar: [1, (view, at) => view.getUint8(at)],
  uint8: [1, (view, at) => view.getUint8(at)],
  char: [1, (view, at) => view.getInt8(at)],
  int8: [1, (view, at) => view.getInt8(at)],
  ushort: [2, (view, at) => view.getUint16(at, true)],
  uint16: [2, (view, at) => view.getUint16(at, true)],
  short: [2, (view, at) => view.getInt16(at, true)],
  int16: [2, (view, at) => view.getInt16(at, true)],
  uint: [4, (view, at) => view.getUint32(at, true)],
  uint32: [4, (view, at) => view.getUint32(at, true)],
  int: [4, (view, at) => view.getInt32(at, true)],
  int32: [4, (view, at) => view.getInt32(at, true)]
};

function columns(shiny: boolean): string[] {
  const row = (name: string, count: number): string[] => Array.from({ length: count }, (_, index) => `${name}_${index}`);
  return ['x', 'y', 'z', 'nx', 'ny', 'nz', ...row('f_dc', 3), ...(shiny ? row('f_rest', 9) : []), 'opacity', ...row('scale', 3), ...row('rot', 4)];
}

function plyHeader(count: number, shiny: boolean, up: UpAxis): Uint8Array {
  const lines = ['ply', 'format binary_little_endian 1.0', `comment ${up}`, `element vertex ${count}`, ...columns(shiny).map((name) => `property float ${name}`), 'end_header', ''];
  return new TextEncoder().encode(lines.join('\n'));
}

/** Bytes of a cloud as PLY. */
export function plySize(count: number, shiny: boolean): number {
  return plyHeader(count, shiny, 'y-down').length + count * columns(shiny).length * 4;
}

/** The layout of the original Gaussian splatting work, which every tool reads. */
export function writePly(cloud: SplatCloud, up: UpAxis = 'y-down'): Uint8Array<ArrayBuffer> {
  const { count, position, scale, rotation, opacity, color, sh1 } = up === 'y-down' ? turnedOver(cloud) : cloud;
  const header = plyHeader(count, sh1 !== null, up);
  const width = columns(sh1 !== null).length;
  const file = new Uint8Array(header.length + count * width * 4);
  file.set(header);
  const view = new DataView(file.buffer, header.length);
  let at = 0;
  const put = (value: number): void => {
    view.setFloat32(at, value, true);
    at += 4;
  };
  for (let index = 0; index < count; index += 1) {
    for (let axis = 0; axis < 3; axis += 1) {
      put(position[index * 3 + axis]);
    }
    at += 12;
    for (let channel = 0; channel < 3; channel += 1) {
      put((color[index * 3 + channel] - 0.5) / SH0);
    }
    if (sh1 !== null) {
      for (let channel = 0; channel < 3; channel += 1) {
        for (let order = 0; order < 3; order += 1) {
          put(sh1[index * 9 + order * 3 + channel]);
        }
      }
    }
    const share = Math.min(1 - LEAST_SHARE, Math.max(LEAST_SHARE, opacity[index]));
    put(Math.log(share / (1 - share)));
    for (let axis = 0; axis < 3; axis += 1) {
      put(Math.log(Math.max(LEAST_SCALE, scale[index * 3 + axis])));
    }
    put(rotation[index * 4 + 3]);
    for (let axis = 0; axis < 3; axis += 1) {
      put(rotation[index * 4 + axis]);
    }
  }
  return file;
}

export function isPly(file: Uint8Array): boolean {
  return file[0] === 0x70 && file[1] === 0x6c && file[2] === 0x79;
}

/**
 * Read a splat PLY. Harmonics beyond the linear ones are left out. The result has y up:
 * files that do not say are taken for y down.
 */
export function readPly(file: Uint8Array, up?: UpAxis): SplatCloud {
  const text = new TextDecoder('latin1').decode(file.subarray(0, MOST_HEADER));
  const end = /end_header\r?\n/.exec(text);
  if (!isPly(file) || end === null) {
    throw new Error('This is not a PLY file.');
  }
  const lines = text.slice(0, end.index).split(/\r?\n/);
  if (!lines.includes('format binary_little_endian 1.0')) {
    throw new Error('Only binary little-endian PLY files can be read.');
  }
  let start = end.index + end[0].length;
  let element = '';
  let count = 0;
  let stride = 0;
  const fields = new Map<string, readonly [number, (view: DataView, at: number) => number]>();
  let skipped = 0;
  let other = 0;
  for (const line of lines) {
    const [word, kind, name] = line.trim().split(/\s+/);
    if (word === 'element') {
      if (element === 'vertex') {
        break;
      }
      skipped += other * stride;
      stride = 0;
      element = kind;
      other = Number(name);
      if (kind === 'vertex') {
        count = Number(name);
      }
    } else if (word === 'property') {
      const type = TYPES[kind];
      if (type === undefined) {
        throw new Error('This PLY file is packed in a way that cannot be read here.');
      }
      if (element === 'vertex') {
        fields.set(name, [stride, type[1]]);
      }
      stride += type[0];
    }
  }
  start += skipped;
  for (const name of ['x', 'y', 'z', 'f_dc_0', 'opacity', 'scale_0', 'rot_0']) {
    if (!fields.has(name)) {
      throw new Error('This PLY file holds points or a mesh, but no splats.');
    }
  }
  if (!Number.isInteger(count) || count < 0 || start + count * stride > file.length) {
    throw new Error('This PLY file is cut short.');
  }
  // The rest holds all of red, then green, then blue; how many each has tells the degree.
  const rest = [...fields.keys()].filter((name) => name.startsWith('f_rest_')).length / 3;
  const cloud = createCloud(count, rest >= 3);
  const view = new DataView(file.buffer, file.byteOffset);
  const reader = (name: string): ((index: number) => number) => {
    const [offset, read] = fields.get(name) as readonly [number, (view: DataView, at: number) => number];
    return (index) => read(view, start + index * stride + offset);
  };
  const fill = (target: Float32Array, width: number, part: number, name: string, change: (value: number) => number): void => {
    const read = reader(name);
    for (let index = 0; index < count; index += 1) {
      target[index * width + part] = change(read(index));
    }
  };
  const same = (value: number): number => value;
  ['x', 'y', 'z'].forEach((name, axis) => fill(cloud.position, 3, axis, name, same));
  for (let part = 0; part < 3; part += 1) {
    fill(cloud.color, 3, part, `f_dc_${part}`, (value) => value * SH0 + 0.5);
    fill(cloud.scale, 3, part, `scale_${part}`, Math.exp);
    fill(cloud.rotation, 4, part, `rot_${part + 1}`, same);
    if (cloud.sh1 !== null) {
      for (let order = 0; order < 3; order += 1) {
        fill(cloud.sh1, 9, order * 3 + part, `f_rest_${part * rest + order}`, same);
      }
    }
  }
  fill(cloud.rotation, 4, 3, 'rot_0', same);
  fill(cloud.opacity, 1, 0, 'opacity', (value) => 1 / (1 + Math.exp(-value)));
  for (let at = 0; at < cloud.rotation.length; at += 4) {
    const [x, y, z, w] = cloud.rotation.subarray(at, at + 4);
    const length = Math.hypot(x, y, z, w);
    cloud.rotation.set(length > 0 ? [x / length, y / length, z / length, w / length] : [0, 0, 0, 1], at);
  }
  const said = lines.includes('comment y-up') ? 'y-up' : 'y-down';
  return (up ?? said) === 'y-down' ? turnedOver(cloud) : cloud;
}
