import {
  computeCurvature,
  computeSmoothNormals,
  creaseSignal,
  measureBody,
  ridgeSignal
} from '../world/stones/MeshSignals';
import { FRACTURED_ROCK_CONFIG } from '../config/fracturedRockConfig';
import type { StoneMeshData } from '../world/stones/StoneGeometry';

const WELD_PRECISION = 1e4;
const MAX_VERTICES = 65535;
/** Euler's bound: a closed mesh gains about two triangles per vertex. */
const VERTICES_PER_TRIANGLE = 0.5;
const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

const SCALAR_STREAMS = [
  'tones',
  'wears',
  'bounces',
  'mosses',
  'minerals',
  'weatherings',
  'cavities'
] as const;
type ScalarStream = (typeof SCALAR_STREAMS)[number];

/** Hand edits: one body-space offset per vertex of a known topology. */
export interface SculptLayer {
  readonly key: string;
  readonly offsets: string;
  /** Metres per stored step, where the usual one would not reach far enough. */
  readonly step?: number;
}

interface Working {
  positions: number[];
  indices: number[];
  streams: Record<ScalarStream, number[]>;
}

function weld(mesh: StoneMeshData): Working {
  const positions: number[] = [];
  const counts: number[] = [];
  const streams = Object.fromEntries(
    SCALAR_STREAMS.map((name) => [name, [] as number[]])
  ) as Working['streams'];
  const byPosition = new Map<string, number>();
  const remap = Array.from({ length: mesh.metrics.vertexCount }, (_, vertex) => {
    const point = [0, 1, 2].map((axis) => mesh.positions[vertex * 3 + axis]);
    const key = point.map((value) => Math.round(value * WELD_PRECISION)).join(',');
    let target = byPosition.get(key);
    if (target === undefined) {
      target = counts.length;
      byPosition.set(key, target);
      positions.push(...point);
      counts.push(0);
      for (const name of SCALAR_STREAMS) {
        streams[name].push(0);
      }
    }
    counts[target] += 1;
    for (const name of SCALAR_STREAMS) {
      streams[name][target] += mesh[name][vertex];
    }
    return target;
  });
  for (const name of SCALAR_STREAMS) {
    streams[name] = streams[name].map((sum, index) => sum / counts[index]);
  }
  const indices: number[] = [];
  for (let face = 0; face < mesh.indices.length; face += 3) {
    const [a, b, c] = [0, 1, 2].map((corner) => remap[mesh.indices[face + corner]]);
    if (a !== b && b !== c && c !== a) {
      indices.push(a, b, c);
    }
  }
  return { positions, indices, streams };
}

function subdivide(source: Working): Working {
  const positions = [...source.positions];
  const streams = Object.fromEntries(
    SCALAR_STREAMS.map((name) => [name, [...source.streams[name]]])
  ) as Working['streams'];
  const midpoints = new Map<number, number>();
  const base = source.positions.length / 3;
  const midpoint = (a: number, b: number): number => {
    const key = Math.min(a, b) * base + Math.max(a, b);
    let index = midpoints.get(key);
    if (index === undefined) {
      index = positions.length / 3;
      midpoints.set(key, index);
      for (let axis = 0; axis < 3; axis += 1) {
        positions.push((positions[a * 3 + axis] + positions[b * 3 + axis]) / 2);
      }
      for (const name of SCALAR_STREAMS) {
        streams[name].push((streams[name][a] + streams[name][b]) / 2);
      }
    }
    return index;
  };
  const indices: number[] = [];
  for (let face = 0; face < source.indices.length; face += 3) {
    const [a, b, c] = source.indices.slice(face, face + 3);
    const ab = midpoint(a, b);
    const bc = midpoint(b, c);
    const ca = midpoint(c, a);
    indices.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
  }
  return { positions, indices, streams };
}

function remeasure(mesh: StoneMeshData): StoneMeshData {
  const { height, footprintRadius } = measureBody(mesh.positions);
  return {
    ...mesh,
    metrics: {
      ...mesh.metrics,
      vertexCount: mesh.positions.length / 3,
      triangleCount: mesh.indices.length / 3,
      height,
      footprintRadius
    }
  };
}

/** Weld a stone and refine it until brushes have enough vertices to work with. */
export function prepareSculptMesh(mesh: StoneMeshData, minimumTriangles: number): StoneMeshData {
  let working = weld(mesh);
  while (
    working.indices.length / 3 < minimumTriangles &&
    (working.indices.length / 3) * 4 * VERTICES_PER_TRIANGLE < MAX_VERTICES
  ) {
    working = subdivide(working);
  }
  const positions = new Float32Array(working.positions);
  const indices = new Uint16Array(working.indices);
  const streams = Object.fromEntries(
    SCALAR_STREAMS.map((name) => [name, new Float32Array(working.streams[name])])
  ) as Record<ScalarStream, Float32Array>;
  return remeasure({
    ...mesh,
    ...streams,
    positions,
    indices,
    normals: computeSmoothNormals({ positions, indices })
  });
}

/** Identifies a topology, so edits are only replayed on the mesh they fit. */
export function sculptKey(mesh: StoneMeshData): string {
  let hash = FNV_OFFSET;
  for (const index of mesh.indices) {
    hash = Math.imul(hash ^ index, FNV_PRIME) >>> 0;
  }
  return `${mesh.metrics.vertexCount}:${hash.toString(36)}`;
}

/** Add offsets and refresh everything that follows from the changed shape. */
export function applySculptOffsets(mesh: StoneMeshData, offsets: Float32Array): StoneMeshData {
  const positions = mesh.positions.map((value, index) => value + offsets[index]);
  const geometry = { positions, indices: mesh.indices };
  const normals = computeSmoothNormals(geometry);
  const curvature = computeCurvature(geometry, normals);
  const { surface } = FRACTURED_ROCK_CONFIG;
  const touched = (vertex: number): boolean =>
    offsets[vertex * 3] !== 0 || offsets[vertex * 3 + 1] !== 0 || offsets[vertex * 3 + 2] !== 0;
  return remeasure({
    ...mesh,
    positions,
    normals,
    cavities: mesh.cavities.map((value, vertex) =>
      touched(vertex) ? Math.max(value, creaseSignal(curvature[vertex], surface) * 0.5) : value
    ),
    wears: mesh.wears.map((value, vertex) =>
      touched(vertex)
        ? Math.max(value, ridgeSignal(curvature[vertex], surface) * surface.edgeWear)
        : value
    )
  });
}
