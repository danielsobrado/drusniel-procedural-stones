import { createCloud, cloudBounds, joinClouds, SH0, type SplatCloud } from './SplatCloud';

/** Khronos extension for splats in glTF; viewers without it show coloured points. */
export const SPLAT_EXTENSION = 'KHR_gaussian_splatting';
const GLB_MAGIC = 0x46546c67;
const JSON_CHUNK = 0x4e4f534a;
const BINARY_CHUNK = 0x004e4942;
const FLOAT = 5126;
const SHORT = 5122;
const UNSIGNED_BYTE = 5121;
const VERTICES = 34962;
const COUNTS: Readonly<Record<string, number>> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

interface Accessor {
  readonly bufferView?: number;
  readonly byteOffset?: number;
  readonly componentType: number;
  readonly normalized?: boolean;
  readonly count: number;
  readonly type: string;
  readonly min?: readonly number[];
  readonly max?: readonly number[];
}

interface Primitive {
  readonly attributes: Readonly<Record<string, number>>;
  readonly mode?: number;
  readonly extensions?: Readonly<Record<string, { readonly colorSpace?: string; readonly kernel?: string }>>;
}

interface GltfNode {
  readonly mesh?: number;
  readonly children?: readonly number[];
  readonly matrix?: readonly number[];
  readonly translation?: readonly number[];
  readonly rotation?: readonly number[];
  readonly scale?: readonly number[];
}

interface Gltf {
  readonly scene?: number;
  readonly scenes?: readonly { readonly nodes?: readonly number[] }[];
  readonly nodes?: readonly GltfNode[];
  readonly meshes?: readonly { readonly primitives: readonly Primitive[] }[];
  readonly accessors?: readonly Accessor[];
  readonly bufferViews?: readonly { readonly buffer: number; readonly byteOffset?: number; readonly byteLength: number; readonly byteStride?: number }[];
}

const linear = (value: number): number => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
const screen = (value: number): number => (value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055);
const share = (value: number): number => Math.min(1, Math.max(0, value));

/** Bytes of the numbers of a cloud in a GLB; the text before them adds about two kilobytes. */
export function glbSize(count: number, shiny: boolean): number {
  return count * (12 + 8 + 12 + 4 + 12 + 4 + (shiny ? 36 : 0));
}

/** Write a GLB with one node of splats, y up as glTF asks. */
export function writeSplatGlb({ count, position, scale, rotation, opacity, color, sh1, ...cloud }: SplatCloud, name = 'splats'): Uint8Array<ArrayBuffer> {
  void cloud;
  const turns = new Int16Array(rotation.length);
  rotation.forEach((value, index) => {
    turns[index] = Math.round(Math.max(-1, Math.min(1, value)) * 32767);
  });
  const constant = color.map((value) => (value - 0.5) / SH0);
  const points = new Uint8Array(count * 4);
  for (let index = 0; index < count; index += 1) {
    for (let channel = 0; channel < 3; channel += 1) {
      points[index * 4 + channel] = Math.round(linear(share(color[index * 3 + channel])) * 255);
    }
    points[index * 4 + 3] = Math.round(share(opacity[index]) * 255);
  }
  const { min, max } = count > 0 ? cloudBounds({ count, position } as SplatCloud) : { min: [0, 0, 0], max: [0, 0, 0] };
  const parts: { readonly name: string; readonly data: Float32Array | Int16Array | Uint8Array; readonly accessor: Omit<Accessor, 'count'> }[] = [
    { name: 'POSITION', data: position, accessor: { componentType: FLOAT, type: 'VEC3', min: [...min], max: [...max] } },
    { name: 'COLOR_0', data: points, accessor: { componentType: UNSIGNED_BYTE, normalized: true, type: 'VEC4' } },
    { name: `${SPLAT_EXTENSION}:ROTATION`, data: turns, accessor: { componentType: SHORT, normalized: true, type: 'VEC4' } },
    { name: `${SPLAT_EXTENSION}:SCALE`, data: scale, accessor: { componentType: FLOAT, type: 'VEC3' } },
    { name: `${SPLAT_EXTENSION}:OPACITY`, data: opacity.map(share), accessor: { componentType: FLOAT, type: 'SCALAR' } },
    { name: `${SPLAT_EXTENSION}:SH_DEGREE_0_COEF_0`, data: constant, accessor: { componentType: FLOAT, type: 'VEC3' } },
    ...(sh1 === null ? [] : [0, 1, 2]).map((order) => {
      const data = new Float32Array(count * 3);
      for (let index = 0; index < count; index += 1) {
        data.set((sh1 as Float32Array).subarray(index * 9 + order * 3, index * 9 + order * 3 + 3), index * 3);
      }
      return { name: `${SPLAT_EXTENSION}:SH_DEGREE_1_COEF_${order}`, data, accessor: { componentType: FLOAT, type: 'VEC3' } };
    })
  ];
  let length = 0;
  const views = parts.map(({ data }) => {
    const view = { buffer: 0, byteOffset: length, byteLength: data.byteLength, target: VERTICES };
    length += data.byteLength;
    return view;
  });
  const json = {
    asset: { version: '2.0', generator: 'Procedural Stone Lab' },
    extensionsUsed: [SPLAT_EXTENSION],
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name, mesh: 0 }],
    meshes: [{
      name,
      primitives: [{
        attributes: Object.fromEntries(parts.map(({ name: semantic }, index) => [semantic, index])),
        mode: 0,
        extensions: { [SPLAT_EXTENSION]: { kernel: 'ellipse', colorSpace: 'srgb_rec709_display', sortingMethod: 'cameraDistance', projection: 'perspective' } }
      }]
    }],
    accessors: parts.map(({ accessor }, index) => ({ bufferView: index, count, ...accessor })),
    bufferViews: views,
    buffers: [{ byteLength: length }]
  };
  const text = new TextEncoder().encode(JSON.stringify(json));
  const room = Math.ceil(text.length / 4) * 4;
  const file = new Uint8Array(12 + 8 + room + 8 + length);
  const head = new DataView(file.buffer);
  [GLB_MAGIC, 2, file.length, room, JSON_CHUNK].forEach((value, index) => head.setUint32(index * 4, value, true));
  file.fill(0x20, 20, 20 + room);
  file.set(text, 20);
  head.setUint32(20 + room, length, true);
  head.setUint32(24 + room, BINARY_CHUNK, true);
  parts.forEach(({ data }, index) => {
    file.set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), 28 + room + views[index].byteOffset);
  });
  return file;
}

export function isGlb(file: Uint8Array): boolean {
  return file.length > 20 && new DataView(file.buffer, file.byteOffset).getUint32(0, true) === GLB_MAGIC;
}

const COMPONENTS: Readonly<Record<number, readonly [size: number, most: number, read: (view: DataView, at: number) => number]>> = {
  5120: [1, 127, (view, at) => view.getInt8(at)],
  5121: [1, 255, (view, at) => view.getUint8(at)],
  5122: [2, 32767, (view, at) => view.getInt16(at, true)],
  5123: [2, 65535, (view, at) => view.getUint16(at, true)],
  5125: [4, 1, (view, at) => view.getUint32(at, true)],
  5126: [4, 1, (view, at) => view.getFloat32(at, true)]
};

function readNumbers({ accessors = [], bufferViews = [] }: Gltf, binary: DataView, index: number): Float32Array {
  const accessor = accessors[index];
  const view = bufferViews[accessor?.bufferView ?? -1];
  const component = COMPONENTS[accessor?.componentType];
  if (view === undefined || view.buffer !== 0 || component === undefined) {
    throw new Error('This GLB file is packed in a way that cannot be read here.');
  }
  const [size, most, read] = component;
  const width = COUNTS[accessor.type];
  const stride = view.byteStride ?? size * width;
  const start = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  if (start + (accessor.count - 1) * stride + size * width > binary.byteLength) {
    throw new Error('This GLB file is cut short.');
  }
  const numbers = new Float32Array(accessor.count * width);
  for (let item = 0; item < accessor.count; item += 1) {
    for (let part = 0; part < width; part += 1) {
      const value = read(binary, start + item * stride + part * size);
      numbers[item * width + part] = accessor.normalized === true ? Math.max(-1, value / most) : value;
    }
  }
  return numbers;
}

function readPrimitive(gltf: Gltf, binary: DataView, { attributes, extensions }: Primitive): SplatCloud {
  const numbers = (name: string): Float32Array => {
    const index = attributes[name === 'POSITION' ? name : `${SPLAT_EXTENSION}:${name}`];
    if (index === undefined) {
      throw new Error(`This GLB file has splats without ${name}.`);
    }
    return readNumbers(gltf, binary, index);
  };
  const position = numbers('POSITION');
  const count = position.length / 3;
  const shiny = attributes[`${SPLAT_EXTENSION}:SH_DEGREE_1_COEF_0`] !== undefined;
  const lit = extensions?.[SPLAT_EXTENSION]?.colorSpace === 'lin_rec709_display';
  const cloud = createCloud(count, shiny && !lit);
  cloud.position.set(position);
  cloud.scale.set(numbers('SCALE'));
  cloud.rotation.set(numbers('ROTATION'));
  cloud.opacity.set(numbers('OPACITY'));
  numbers('SH_DEGREE_0_COEF_0').forEach((value, index) => {
    const seen = value * SH0 + 0.5;
    cloud.color[index] = lit ? screen(Math.max(0, seen)) : seen;
  });
  if (cloud.sh1 !== null) {
    for (let order = 0; order < 3; order += 1) {
      const values = numbers(`SH_DEGREE_1_COEF_${order}`);
      for (let index = 0; index < count; index += 1) {
        cloud.sh1.set(values.subarray(index * 3, index * 3 + 3), index * 9 + order * 3);
      }
    }
  }
  return cloud;
}

/** Read all splats of a GLB. Nodes must stand at the origin unless they hold a plain offset. */
export function readSplatGlb(file: Uint8Array): SplatCloud {
  if (!isGlb(file)) {
    throw new Error('This is not a GLB file.');
  }
  const head = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const room = head.getUint32(12, true);
  const gltf = JSON.parse(new TextDecoder().decode(file.subarray(20, 20 + room))) as Gltf;
  const binary = new DataView(file.buffer, file.byteOffset + Math.min(file.length, 28 + room), Math.max(0, file.length - 28 - room));
  const clouds: SplatCloud[] = [];
  const visit = (index: number, [x, y, z]: readonly number[]): void => {
    const node = gltf.nodes?.[index];
    if (node === undefined) {
      return;
    }
    const plain = node.matrix === undefined && node.rotation === undefined && node.scale === undefined;
    const [dx, dy, dz] = node.translation ?? [0, 0, 0];
    const offset = [x + dx, y + dy, z + dz];
    for (const primitive of gltf.meshes?.[node.mesh ?? -1]?.primitives ?? []) {
      if (primitive.extensions?.[SPLAT_EXTENSION] !== undefined) {
        if (!plain) {
          throw new Error('The splats of this GLB file are turned or scaled by their node, which cannot be read here.');
        }
        const cloud = readPrimitive(gltf, binary, primitive);
        for (let at = 0; at < cloud.position.length; at += 1) {
          cloud.position[at] += offset[at % 3];
        }
        clouds.push(cloud);
      }
    }
    node.children?.forEach((child) => visit(child, offset));
  };
  gltf.scenes?.[gltf.scene ?? 0]?.nodes?.forEach((index) => visit(index, [0, 0, 0]));
  if (clouds.length === 0) {
    throw new Error('This GLB file holds no splats.');
  }
  return clouds.length === 1 ? clouds[0] : joinClouds(clouds);
}
