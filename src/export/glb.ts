/** The parts of glTF that rocks are written with. */
export interface GltfView {
  buffer: number;
  byteOffset?: number;
  byteLength: number;
  byteStride?: number;
  target?: number;
  extensions?: Record<string, unknown>;
}

export interface GltfAccessor {
  bufferView?: number;
  byteOffset?: number;
  componentType: number;
  normalized?: boolean;
  count: number;
  type: 'SCALAR' | 'VEC2' | 'VEC3' | 'VEC4';
  min?: number[];
  max?: number[];
}

export interface GltfPrimitive {
  attributes: Record<string, number>;
  indices?: number;
  material?: number;
}

export interface GltfTextureInfo {
  index: number;
  extensions?: Record<string, unknown>;
}

export interface GltfMaterial {
  pbrMetallicRoughness?: { baseColorTexture?: GltfTextureInfo; metallicRoughnessTexture?: GltfTextureInfo };
  normalTexture?: GltfTextureInfo;
  occlusionTexture?: GltfTextureInfo;
  emissiveTexture?: GltfTextureInfo;
}

export interface GltfNode {
  name?: string;
  mesh?: number;
  children?: number[];
  matrix?: number[];
  translation?: number[];
  rotation?: number[];
  scale?: number[];
}

export interface Gltf {
  buffers: { byteLength: number; extensions?: Record<string, unknown> }[];
  bufferViews?: GltfView[];
  accessors?: GltfAccessor[];
  meshes?: { name?: string; primitives: GltfPrimitive[] }[];
  nodes?: GltfNode[];
  materials?: GltfMaterial[];
  textures?: { source?: number; extensions?: Record<string, unknown> }[];
  images?: { bufferView?: number; mimeType?: string }[];
  extensionsUsed?: string[];
  extensionsRequired?: string[];
}

export interface Glb {
  readonly json: Gltf;
  readonly bin: Uint8Array;
}

const MAGIC = 0x46546c67;
const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;
const HEADER = 12;
const CHUNK = 8;
const SPACE = 0x20;

export const FLOAT = 5126;
const TYPES: Readonly<Record<number, Float32ArrayConstructor | Uint32ArrayConstructor | Uint16ArrayConstructor | Uint8ArrayConstructor | Int16ArrayConstructor | Int8ArrayConstructor>> = {
  5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, [FLOAT]: Float32Array
};
export const WIDTHS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 } as const;

export const bytesOf = (componentType: number): number => TYPES[componentType].BYTES_PER_ELEMENT;
export const padded = (length: number): number => (length + 3) & ~3;

export function parseGlb(data: Uint8Array): Glb {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (view.getUint32(0, true) !== MAGIC) {
    throw new Error('Not a binary glTF file.');
  }
  const length = view.getUint32(HEADER, true);
  const start = HEADER + CHUNK;
  const json = JSON.parse(new TextDecoder().decode(data.subarray(start, start + length))) as Gltf;
  const bin = start + length + CHUNK;
  return { json, bin: bin <= data.length ? data.subarray(bin, bin + view.getUint32(start + length, true)) : new Uint8Array() };
}

export function packGlb({ json, bin }: Glb): Uint8Array<ArrayBuffer> {
  const text = new TextEncoder().encode(JSON.stringify(json));
  const [textLength, binLength] = [padded(text.length), padded(bin.length)];
  const data = new Uint8Array(HEADER + CHUNK * 2 + textLength + binLength);
  const view = new DataView(data.buffer);
  [MAGIC, 2, data.length, textLength, JSON_CHUNK].forEach((value, at) => view.setUint32(at * 4, value, true));
  data.fill(SPACE, HEADER + CHUNK, HEADER + CHUNK + textLength);
  data.set(text, HEADER + CHUNK);
  view.setUint32(HEADER + CHUNK + textLength, binLength, true);
  view.setUint32(HEADER + CHUNK + textLength + 4, BIN_CHUNK, true);
  data.set(bin, HEADER + CHUNK * 2 + textLength);
  return data;
}

/** Numbers of an accessor, one after another. */
export function readAccessor({ json, bin }: Glb, index: number): Float32Array | Uint32Array {
  const { bufferView = 0, byteOffset = 0, componentType, count, type } = json.accessors![index];
  const view = json.bufferViews![bufferView];
  const size = bytesOf(componentType);
  const width = WIDTHS[type];
  const stride = view.byteStride ?? size * width;
  const start = bin.byteOffset + (view.byteOffset ?? 0) + byteOffset;
  const data = new DataView(bin.buffer);
  const read = { 5121: 'getUint8', 5123: 'getUint16', 5125: 'getUint32', [FLOAT]: 'getFloat32' }[componentType] as 'getUint16' | 'getFloat32' | undefined;
  if (read === undefined) {
    throw new Error(`Numbers of type ${componentType} are not written by this exporter.`);
  }
  const values = componentType === FLOAT ? new Float32Array(count * width) : new Uint32Array(count * width);
  for (let item = 0; item < count; item += 1) {
    for (let axis = 0; axis < width; axis += 1) {
      values[item * width + axis] = data[read](start + item * stride + axis * size, true);
    }
  }
  return values;
}
