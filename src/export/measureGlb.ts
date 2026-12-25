import { bytesOf, parseGlb, WIDTHS, type Gltf } from './glb';
import { COLLISION, HULL, levelOf, WALKABLE } from './optimiseGlb';

export interface MeshSize {
  readonly triangles: number;
  readonly vertices: number;
  /** Bytes in the file, and once uploaded. */
  readonly bytes: number;
  readonly memory: number;
}

export interface ModelSize {
  readonly file: number;
  readonly levels: ReadonlyMap<number, MeshSize>;
  readonly collision: MeshSize;
  readonly walkable: MeshSize;
  readonly ground: MeshSize;
  /** Bytes of the pictures in the file, and once uploaded with their smaller copies. */
  readonly textures: Pick<MeshSize, 'bytes' | 'memory'>;
}

export const NOTHING: MeshSize = { triangles: 0, vertices: 0, bytes: 0, memory: 0 };
/** Ends the name of the ground. */
export const GROUND = '-ground';
/** Smaller copies of a picture take a third of it again. */
const COPIES = 4 / 3;
/** Bytes for a texel: as numbers, and in the packed forms of graphics cards. */
const UNPACKED = 4;
const PACKED = 1;

const sum = (a: MeshSize, b: MeshSize): MeshSize => ({
  triangles: a.triangles + b.triangles, vertices: a.vertices + b.vertices, bytes: a.bytes + b.bytes, memory: a.memory + b.memory
});

function sizeOf(json: Gltf, mesh: number): MeshSize {
  return json.meshes![mesh].primitives.reduce((total, { attributes, indices }) => {
    const accessors = [...Object.values(attributes), ...(indices === undefined ? [] : [indices])].map((at) => json.accessors![at]);
    const views = [...new Set(accessors.map(({ bufferView }) => bufferView!))].map((at) => json.bufferViews![at]);
    const vertices = json.accessors![attributes.POSITION].count;
    return sum(total, {
      triangles: (indices === undefined ? vertices : json.accessors![indices].count) / 3,
      vertices,
      bytes: views.reduce((bytes, view) => bytes + ((view.extensions?.EXT_meshopt_compression as { byteLength: number } | undefined)?.byteLength ?? view.byteLength), 0),
      memory: accessors.reduce((memory, { bufferView, count, type, componentType }) => memory + count * (json.bufferViews![bufferView!].byteStride ?? bytesOf(componentType) * WIDTHS[type]), 0)
    });
  }, NOTHING);
}

const letters = (data: Uint8Array, from: number, to: number): string => String.fromCharCode(...data.subarray(from, to));

/** Bytes that a picture takes once uploaded, from the size it states. */
function pictureMemory(data: Uint8Array): number {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (letters(data, 1, 4) === 'KTX') {
    return view.getUint32(20, true) * view.getUint32(24, true) * PACKED;
  }
  const [width, height] = pictureSize(data, view);
  return width * height * UNPACKED;
}

/** Width and height that a PNG, WebP or JPEG states. */
function pictureSize(data: Uint8Array, view: DataView): readonly [number, number] {
  if (data[0] === 0x89) {
    return [view.getUint32(16), view.getUint32(20)];
  }
  if (letters(data, 8, 12) === 'WEBP') {
    const kind = letters(data, 12, 16);
    const wide = (at: number): number => view.getUint16(at, true);
    return kind === 'VP8X'
      ? [(view.getUint32(24, true) & 0xffffff) + 1, (view.getUint32(26, true) >>> 8) + 1]
      : kind === 'VP8L'
        ? [(view.getUint32(21, true) & 0x3fff) + 1, ((view.getUint32(21, true) >>> 14) & 0x3fff) + 1]
        : [wide(26) & 0x3fff, wide(28) & 0x3fff];
  }
  for (let at = 2; at < data.length - 9; at += 2 + view.getUint16(at + 2)) {
    const marker = data[at + 1];
    if (marker >= 0xc0 && marker <= 0xc3) {
      return [view.getUint16(at + 7), view.getUint16(at + 5)];
    }
  }
  return [0, 0];
}

/** What takes how much room in a model. */
export function measureGlb(data: Uint8Array): ModelSize {
  const { json, bin } = parseGlb(data);
  const levels = new Map<number, MeshSize>();
  let [collision, walkable, ground] = [NOTHING, NOTHING, NOTHING];
  for (const { mesh, name = '' } of json.nodes ?? []) {
    if (mesh === undefined) {
      continue;
    }
    const size = sizeOf(json, mesh);
    if (name.includes(COLLISION) || name.startsWith(HULL)) {
      collision = sum(collision, size);
    } else if (name.includes(WALKABLE)) {
      walkable = sum(walkable, size);
    } else if (name.endsWith(GROUND)) {
      ground = sum(ground, size);
    } else {
      const level = levelOf(name);
      levels.set(level, sum(levels.get(level) ?? NOTHING, size));
    }
  }
  const pictures = (json.images ?? []).filter(({ bufferView }) => bufferView !== undefined).map(({ bufferView }) => json.bufferViews![bufferView!]);
  return {
    file: data.length,
    levels,
    collision,
    walkable,
    ground,
    textures: {
      bytes: pictures.reduce((bytes, { byteLength }) => bytes + byteLength, 0),
      memory: pictures.reduce((memory, { byteOffset = 0, byteLength }) => {
        return memory + pictureMemory(bin.subarray(byteOffset, byteOffset + byteLength)) * COPIES;
      }, 0)
    }
  };
}
