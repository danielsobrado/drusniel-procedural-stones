/**
 * Turn downloaded scans into the light pieces the Lab loads.
 *
 *   node tools/pieces/build.mjs <folder with scans> [piece ...]
 *
 * The folder holds <source>.gltf, <source>.bin and <source>_diff_1k.jpg as
 * published by Poly Haven. Each piece keeps its shape and the colour of the
 * scan per vertex, stands on y = 0 and, if it is a face, looks towards +z.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const LEVELS = [1, 0.32, 0.1];
/** Share of the level for far scenery, which is made from the last one and needs no vertices of its own. */
const FAR = 0.03;
const ERROR_LIMIT = 0.05;
const QUANTUM = 32767;
const COMPONENTS = { 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array, 5121: Uint8Array };
const WIDTH = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

const [folder, ...wanted] = process.argv.slice(2);
if (folder === undefined) {
  throw new Error('Usage: node tools/pieces/build.mjs <folder with scans> [piece ...]');
}
const config = parse(readFileSync('config/pieces.yaml', 'utf8'));

function readScan(source, nodeName) {
  const gltf = JSON.parse(readFileSync(join(folder, `${source}.gltf`), 'utf8'));
  const bin = readFileSync(join(folder, `${source}.bin`));
  const node = gltf.nodes.find(({ name, mesh }) => mesh !== undefined && (nodeName === undefined || name === nodeName));
  const [primitive] = gltf.meshes[node.mesh].primitives;
  const read = (index) => {
    const { bufferView, byteOffset = 0, componentType, count, type } = gltf.accessors[index];
    const view = gltf.bufferViews[bufferView];
    const Kind = COMPONENTS[componentType];
    const width = WIDTH[type];
    const stride = view.byteStride ?? width * Kind.BYTES_PER_ELEMENT;
    const out = new Kind(count * width);
    for (let item = 0; item < count; item += 1) {
      const at = (view.byteOffset ?? 0) + byteOffset + item * stride;
      out.set(new Kind(bin.buffer.slice(bin.byteOffset + at, bin.byteOffset + at + width * Kind.BYTES_PER_ELEMENT)), item * width);
    }
    return out;
  };
  return {
    positions: read(primitive.attributes.POSITION),
    uvs: read(primitive.attributes.TEXCOORD_0),
    indices: Uint32Array.from(read(primitive.indices))
  };
}

/** Join vertices that only texture seams part, with the mean colour of their copies. */
async function weld({ positions, uvs, indices }, source) {
  const { data, info } = await sharp(join(folder, `${source}_diff_1k.jpg`)).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const places = new Map();
  const points = [];
  const sums = [];
  const remap = new Uint32Array(positions.length / 3);
  for (let vertex = 0; vertex < remap.length; vertex += 1) {
    const point = positions.subarray(vertex * 3, vertex * 3 + 3);
    const key = point.join();
    let at = places.get(key);
    if (at === undefined) {
      at = points.length / 3;
      places.set(key, at);
      points.push(...point);
      sums.push(0, 0, 0, 0);
    }
    remap[vertex] = at;
    const wrap = (value) => value - Math.floor(value);
    const column = Math.min(info.width - 1, Math.floor(wrap(uvs[vertex * 2]) * info.width));
    const row = Math.min(info.height - 1, Math.floor(wrap(uvs[vertex * 2 + 1]) * info.height));
    const pixel = (row * info.width + column) * info.channels;
    for (let channel = 0; channel < 3; channel += 1) {
      sums[at * 4 + channel] += data[pixel + channel];
    }
    sums[at * 4 + 3] += 1;
  }
  const colors = new Uint8Array((sums.length / 4) * 3);
  for (let vertex = 0; vertex < sums.length / 4; vertex += 1) {
    for (let channel = 0; channel < 3; channel += 1) {
      colors[vertex * 3 + channel] = Math.round(sums[vertex * 4 + channel] / sums[vertex * 4 + 3]);
    }
  }
  return { positions: Float32Array.from(points), colors, indices: indices.map((index) => remap[index]) };
}

/** Horizontal direction the surface looks towards, weighted by area. */
function facing(positions, indices) {
  let [x, z] = [0, 0];
  for (let face = 0; face < indices.length; face += 3) {
    const [a, b, c] = [0, 1, 2].map((corner) => indices[face + corner] * 3);
    const [ux, uy, uz] = [0, 1, 2].map((axis) => positions[b + axis] - positions[a + axis]);
    const [vx, vy, vz] = [0, 1, 2].map((axis) => positions[c + axis] - positions[a + axis]);
    x += uy * vz - uz * vy;
    z += ux * vy - uy * vx;
  }
  return Math.atan2(x, z);
}

/** Turn, scale to the wanted size and stand on the ground. */
function settle(positions, turn, size) {
  const [sin, cos] = [Math.sin(-turn), Math.cos(-turn)];
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  const out = new Float32Array(positions.length);
  for (let at = 0; at < positions.length; at += 3) {
    const [x, y, z] = positions.subarray(at, at + 3);
    out.set([x * cos + z * sin, y, z * cos - x * sin], at);
    for (let axis = 0; axis < 3; axis += 1) {
      low[axis] = Math.min(low[axis], out[at + axis]);
      high[axis] = Math.max(high[axis], out[at + axis]);
    }
  }
  const scale = size / Math.max(...high.map((value, axis) => value - low[axis]));
  const origin = [(low[0] + high[0]) / 2, low[1], (low[2] + high[2]) / 2];
  return out.map((value, at) => (value - origin[at % 3]) * scale);
}

function levelsOf(indices, positions, triangles) {
  const lighter = (from, share) => {
    const target = Math.round(triangles * share) * 3;
    return MeshoptSimplifier.simplify(from, positions, 3, Math.min(target, from.length), ERROR_LIMIT / share, ['Prune'])[0];
  };
  const levels = LEVELS.map((share) => lighter(indices, share));
  return [...levels, lighter(levels[levels.length - 1], FAR)];
}

/** Keep only the vertices some level uses. */
function compact(levels, positions, colors) {
  const order = new Map();
  const mapped = levels.map((level) =>
    Uint16Array.from(level, (index) => {
      if (!order.has(index)) {
        order.set(index, order.size);
      }
      return order.get(index);
    })
  );
  const kept = [...order.keys()];
  return {
    levels: mapped,
    positions: Float32Array.from(kept.flatMap((index) => [...positions.subarray(index * 3, index * 3 + 3)])),
    colors: Uint8Array.from(kept.flatMap((index) => [...colors.subarray(index * 3, index * 3 + 3), 255]))
  };
}

function toGlb({ levels, positions, colors }) {
  const reach = positions.reduce((most, value) => Math.max(most, Math.abs(value)), 0);
  const count = positions.length / 3;
  const packed = new Int16Array(count * 4);
  for (let at = 0; at < positions.length; at += 1) {
    packed[Math.floor(at / 3) * 4 + (at % 3)] = Math.round((positions[at] / reach) * QUANTUM);
  }
  const bounds = [Math.min, Math.max].map((pick) =>
    [0, 1, 2].map((axis) => {
      let best = packed[axis];
      for (let at = axis; at < packed.length; at += 4) {
        best = pick(best, packed[at]);
      }
      return best;
    })
  );
  const chunks = [];
  const bufferViews = [];
  let offset = 0;
  const push = (array, extra) => {
    const bytes = Buffer.from(array.buffer, array.byteOffset, array.byteLength);
    const padded = Buffer.concat([bytes, Buffer.alloc((4 - (bytes.length % 4)) % 4)]);
    bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: bytes.length, ...extra });
    chunks.push(padded);
    offset += padded.length;
    return bufferViews.length - 1;
  };
  const accessors = [
    { bufferView: push(packed, { byteStride: 8, target: 34962 }), componentType: 5122, normalized: true, count, type: 'VEC3', min: bounds[0], max: bounds[1] },
    { bufferView: push(colors, { byteStride: 4, target: 34962 }), componentType: 5121, normalized: true, count, type: 'VEC4' },
    ...levels.map((level) => ({ bufferView: push(level, { target: 34963 }), componentType: 5123, count: level.length, type: 'SCALAR' }))
  ];
  const json = {
    asset: { version: '2.0', generator: 'tools/pieces/build.mjs' },
    extensionsUsed: ['KHR_mesh_quantization'],
    extensionsRequired: ['KHR_mesh_quantization'],
    scene: 0,
    scenes: [{ nodes: levels.map((_, level) => level) }],
    nodes: levels.map((_, level) => ({ name: `level-${level}`, mesh: level, scale: [reach, reach, reach] })),
    meshes: levels.map((_, level) => ({ primitives: [{ attributes: { POSITION: 0, COLOR_0: 1 }, indices: level + 2 }] })),
    accessors,
    bufferViews,
    buffers: [{ byteLength: offset }]
  };
  const text = Buffer.from(JSON.stringify(json));
  const head = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, ' ')]);
  const body = Buffer.concat(chunks);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + head.length + 8 + body.length, 8);
  const chunk = (data, type) => {
    const lead = Buffer.alloc(8);
    lead.writeUInt32LE(data.length, 0);
    lead.writeUInt32LE(type, 4);
    return Buffer.concat([lead, data]);
  };
  return Buffer.concat([header, chunk(head, 0x4e4f534a), chunk(body, 0x004e4942)]);
}

await MeshoptSimplifier.ready;
MeshoptSimplifier.useExperimentalFeatures = true;
for (const [key, piece] of Object.entries(config.pieces)) {
  if (piece.source === undefined || (wanted.length > 0 && !wanted.includes(key))) {
    continue;
  }
  const welded = await weld(readScan(piece.source, piece.node), piece.source);
  const turn = piece.turn === undefined ? (piece.role === 'face' ? facing(welded.positions, welded.indices) : 0) : (piece.turn * Math.PI) / 180;
  const positions = settle(welded.positions, turn, piece.size);
  const light = compact(levelsOf(welded.indices, positions, piece.triangles), positions, welded.colors);
  const glb = toGlb(light);
  writeFileSync(join('public', config.directory, `${piece.file}.glb`), glb);
  console.log(`${key}: ${light.levels.map((level) => level.length / 3).join(' / ')} triangles, ${Math.round(glb.length / 1024)} KB`);
}
