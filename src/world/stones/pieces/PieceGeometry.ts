/** Geometry of a detail piece as plain arrays, which a host loads and hands over. */
export interface PieceGeometry {
  /** Metres or any other unit; pieces are scaled to the size their description gives. */
  readonly positions: Float32Array;
  /** Colour of the scan, three sRGB bytes per vertex. */
  readonly colors?: Uint8Array;
  /** Triangles over the same vertices, finest first. */
  readonly levels: readonly Uint16Array[];
}

/** Piece geometry by key. */
export type PieceSet = Readonly<Record<string, PieceGeometry>>;

interface Accessor {
  readonly bufferView: number;
  readonly byteOffset?: number;
  readonly componentType: number;
  readonly normalized?: boolean;
  readonly count: number;
  readonly type: 'SCALAR' | 'VEC3' | 'VEC4';
}

interface GltfDocument {
  readonly nodes: readonly { readonly mesh?: number; readonly scale?: readonly number[] }[];
  readonly meshes: readonly {
    readonly primitives: readonly { readonly attributes: Readonly<Record<string, number>>; readonly indices?: number }[];
  }[];
  readonly accessors: readonly Accessor[];
  readonly bufferViews: readonly { readonly byteOffset?: number; readonly byteStride?: number }[];
}

const GLB_MAGIC = 0x46546c67;
const HEADER = 12;
const CHUNK_HEADER = 8;
const WIDTH = { SCALAR: 1, VEC3: 3, VEC4: 4 } as const;
const MOST_VERTICES = 65535;

type Reader = readonly [bytes: number, most: number, read: (view: DataView, at: number) => number];

const READERS: Readonly<Record<number, Reader>> = {
  5120: [1, 127, (view, at) => view.getInt8(at)],
  5121: [1, 255, (view, at) => view.getUint8(at)],
  5122: [2, 32767, (view, at) => view.getInt16(at, true)],
  5123: [2, 65535, (view, at) => view.getUint16(at, true)],
  5125: [4, 1, (view, at) => view.getUint32(at, true)],
  5126: [4, 1, (view, at) => view.getFloat32(at, true)]
};

/**
 * Read a detail piece from the bytes of a binary glTF file: one mesh per level,
 * finest first, over shared vertices, with the colour of the scan if it has one.
 */
export function decodePiece(file: ArrayBuffer): PieceGeometry {
  const view = new DataView(file);
  if (file.byteLength < HEADER + CHUNK_HEADER || view.getUint32(0, true) !== GLB_MAGIC) {
    throw new Error('A detail piece must be a binary glTF file.');
  }
  const jsonLength = view.getUint32(HEADER, true);
  const start = HEADER + CHUNK_HEADER;
  const gltf = JSON.parse(new TextDecoder().decode(new Uint8Array(file, start, jsonLength))) as GltfDocument;
  const body = start + jsonLength + CHUNK_HEADER;

  const readAll = (index: number, width: number, put: (value: number, at: number, most: number) => void): void => {
    const { bufferView, byteOffset = 0, componentType, count, type } = gltf.accessors[index];
    const [bytes, most, read] = READERS[componentType];
    const { byteOffset: from = 0, byteStride = bytes * WIDTH[type] } = gltf.bufferViews[bufferView];
    for (let item = 0; item < count; item += 1) {
      for (let part = 0; part < width; part += 1) {
        put(read(view, body + from + byteOffset + item * byteStride + part * bytes), item * width + part, most);
      }
    }
  };

  const levels = gltf.nodes.filter(({ mesh }) => mesh !== undefined);
  const primitives = levels.map(({ mesh = 0 }) => gltf.meshes[mesh].primitives[0]);
  const [first] = primitives;
  if (first?.indices === undefined) {
    throw new Error('A detail piece needs an indexed mesh.');
  }
  const { POSITION, COLOR_0 } = first.attributes;
  const { count, normalized } = gltf.accessors[POSITION];
  if (count > MOST_VERTICES) {
    throw new Error(`A detail piece may have ${MOST_VERTICES} vertices at most.`);
  }
  const { scale = [1, 1, 1] } = levels[0];
  const positions = new Float32Array(count * 3);
  readAll(POSITION, 3, (value, at, most) => {
    positions[at] = (normalized ? value / most : value) * scale[at % 3];
  });
  let colors: Uint8Array | undefined;
  if (COLOR_0 !== undefined) {
    const target = new Uint8Array(count * 3);
    readAll(COLOR_0, 3, (value, at, most) => {
      target[at] = Math.round((value / most) * 255);
    });
    colors = target;
  }
  return {
    positions,
    colors,
    levels: primitives
      .filter(({ attributes, indices }) => attributes.POSITION === POSITION && indices !== undefined)
      .map(({ indices = 0 }) => {
        const target = new Uint16Array(gltf.accessors[indices].count);
        readAll(indices, 1, (value, at) => {
          target[at] = value;
        });
        return target;
      })
  };
}
