import { bytesOf, parseGlb, WIDTHS, type Gltf, type GltfNode } from '../export/glb';
import { COMPRESSION } from '../export/meshTools';
import { COLLISION, levelOf, WALKABLE } from '../export/nodeNames';
import { PACK_CONFIG } from '../config/packConfig';
import { PACK_FORMAT, type PackInfo, type PackTint } from './packFormat';

type Numbers = Uint8Array | Int8Array | Uint16Array | Uint32Array | Float32Array;

/** Numbers as they lie in the file, ready for the graphics card. */
export interface PackedNumbers {
  readonly array: Numbers;
  readonly width: number;
  /** Numbers from one vertex to the next. */
  readonly stride: number;
  readonly normalized: boolean;
}

export interface PackedMesh {
  readonly name: string;
  readonly count: number;
  readonly attributes: Readonly<Record<string, PackedNumbers>>;
  readonly indices: Uint16Array | Uint32Array;
  /** Extent of the packed places. */
  readonly size: readonly number[];
  /** Leads packed places into the space of the rock, by columns. */
  readonly matrix: readonly number[];
  readonly tint?: PackTint;
}

export interface PackContent {
  readonly info: PackInfo;
  /** Meshes of each level, nearest first. */
  readonly levels: readonly (readonly PackedMesh[])[];
  readonly collision: PackedMesh;
  readonly walkable?: PackedMesh;
}

interface PackedView {
  readonly byteOffset: number;
  readonly byteLength: number;
  readonly byteStride: number;
  readonly count: number;
  readonly mode: 'ATTRIBUTES' | 'TRIANGLES';
  readonly filter?: 'OCTAHEDRAL';
}

const ARRAYS = { 5120: Int8Array, 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array } as const;

async function decodeViews({ bufferViews = [] }: Gltf, bin: Uint8Array): Promise<Uint8Array<ArrayBuffer>[]> {
  const { MeshoptDecoder: decoder } = await import('meshoptimizer/decoder');
  await decoder.ready;
  return Promise.all(bufferViews.map(({ extensions }) => {
    const { byteOffset, byteLength, byteStride, count, mode, filter } = extensions![COMPRESSION] as PackedView;
    return decoder.decodeGltfBufferAsync(count, byteStride, bin.subarray(byteOffset, byteOffset + byteLength), mode, filter) as Promise<Uint8Array<ArrayBuffer>>;
  }));
}

/** What a pack says about itself, without unpacking its meshes. */
export function readPackInfo(data: Uint8Array): PackInfo {
  return infoOf(parseGlb(data).json);
}

function infoOf(json: Gltf): PackInfo {
  const info = (json as Gltf & { extras?: PackInfo }).extras;
  if (info?.format !== PACK_FORMAT) {
    throw new Error('This file is not a rock pack.');
  }
  if (info.version !== PACK_CONFIG.version) {
    throw new Error(`The rock pack has version ${info.version}, and version ${PACK_CONFIG.version} is needed. Bake it again.`);
  }
  return info;
}

/** Take a pack apart. Nothing is built, only unpacked. */
export async function readRockPack(data: Uint8Array): Promise<PackContent> {
  const { json, bin } = parseGlb(data);
  const info = infoOf(json);
  const views = await decodeViews(json, bin);
  const numbersOf = (index: number): PackedNumbers => {
    const { bufferView, componentType, type, normalized = false } = json.accessors![index];
    const { buffer, byteOffset, byteLength } = views[bufferView!];
    const size = bytesOf(componentType);
    const width = WIDTHS[type];
    const array = new ARRAYS[componentType as keyof typeof ARRAYS](buffer, byteOffset, byteLength / size);
    return { array, width, stride: (json.bufferViews![bufferView!].byteStride ?? size * width) / size, normalized };
  };
  const meshOf = ({ name = '', mesh, matrix, extras }: GltfNode & { extras?: PackTint }): PackedMesh => {
    const { attributes, indices } = json.meshes![mesh!].primitives[0];
    const { count, max } = json.accessors![attributes.POSITION];
    return {
      name,
      count,
      attributes: Object.fromEntries(Object.entries(attributes).map(([attribute, accessor]) => [attribute, numbersOf(accessor)])),
      indices: numbersOf(indices!).array as Uint16Array | Uint32Array,
      size: max!.map((value) => value / 65535),
      matrix: matrix!,
      tint: extras
    };
  };
  const meshes = json.nodes!.map(meshOf);
  const seen = meshes.filter(({ tint }) => tint !== undefined);
  return {
    info,
    levels: info.levels.map((_, level) => seen.filter(({ name }) => levelOf(name) === level)),
    collision: meshes.find(({ name }) => name.includes(COLLISION))!,
    walkable: meshes.find(({ name }) => name.includes(WALKABLE))
  };
}

/** Places of a packed mesh in metres, for physics and navigation. */
export function unpackTriangles({ count, attributes, matrix, indices }: PackedMesh): { readonly positions: Float32Array; readonly indices: Uint32Array } {
  const { array, stride } = attributes.POSITION;
  const positions = new Float32Array(count * 3);
  for (let vertex = 0; vertex < count; vertex += 1) {
    const [x, y, z] = [0, 1, 2].map((axis) => array[vertex * stride + axis] / 65535);
    for (let axis = 0; axis < 3; axis += 1) {
      positions[vertex * 3 + axis] = matrix[axis] * x + matrix[4 + axis] * y + matrix[8 + axis] * z + matrix[12 + axis];
    }
  }
  return { positions, indices: Uint32Array.from(indices) };
}
