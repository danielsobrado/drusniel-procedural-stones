import type { IndexedPositions } from '../world/stones/MeshSignals';

export const SCULPT_TOOLS = [
  { id: 'grab', label: 'Grab', hint: 'Pull a region with the pointer' },
  { id: 'vertex', label: 'Vertex', hint: 'Move the single nearest vertex' },
  { id: 'inflate', label: 'Build', hint: 'Add material along the surface' },
  { id: 'carve', label: 'Carve', hint: 'Remove material along the surface' },
  { id: 'crack', label: 'Crack', hint: 'Cut a narrow groove' },
  { id: 'smooth', label: 'Smooth', hint: 'Relax bumps' },
  { id: 'flatten', label: 'Flatten', hint: 'Level towards a plane' },
  { id: 'chip', label: 'Chip', hint: 'Shear off whatever stands proud' }
] as const;

export type SculptTool = (typeof SCULPT_TOOLS)[number]['id'];
export type Vector = readonly [number, number, number];

const DAB_DEPTH = 0.12;
const CRACK_DEPTH = 0.22;
const CRACK_WIDTH = 0.35;
const CHIP_DEPTH = 0.25;

export interface BrushDab {
  readonly tool: SculptTool;
  readonly centre: Vector;
  readonly normal: Vector;
  readonly radius: number;
  readonly strength: number;
  /** Pointer travel in body space, for the tools that drag. */
  readonly drag: Vector;
}

/** Vertex neighbours in compressed rows. */
export interface Adjacency {
  readonly starts: Uint32Array;
  readonly neighbours: Uint32Array;
}

export function isDragTool(tool: SculptTool): boolean {
  return tool === 'grab' || tool === 'vertex';
}

export function buildAdjacency({ positions, indices }: IndexedPositions): Adjacency {
  const sets = Array.from({ length: positions.length / 3 }, () => new Set<number>());
  for (let face = 0; face < indices.length; face += 3) {
    for (let corner = 0; corner < 3; corner += 1) {
      const from = indices[face + corner];
      const to = indices[face + ((corner + 1) % 3)];
      sets[from].add(to);
      sets[to].add(from);
    }
  }
  const starts = new Uint32Array(sets.length + 1);
  sets.forEach((set, vertex) => {
    starts[vertex + 1] = starts[vertex] + set.size;
  });
  return { starts, neighbours: Uint32Array.from(sets.flatMap((set) => [...set])) };
}

function falloff(distance: number, radius: number): number {
  const t = Math.max(0, 1 - (distance / radius) ** 2);
  return t * t;
}

export function mirrorDab(dab: BrushDab): BrushDab {
  const mirror = ([x, y, z]: Vector): Vector => [-x, y, z];
  return {
    ...dab,
    centre: mirror(dab.centre),
    normal: mirror(dab.normal),
    drag: mirror(dab.drag)
  };
}

export function nearestVertex(positions: Float32Array, [x, y, z]: Vector): number {
  let best = 0;
  let bestDistance = Infinity;
  for (let offset = 0; offset < positions.length; offset += 3) {
    const distance =
      (positions[offset] - x) ** 2 +
      (positions[offset + 1] - y) ** 2 +
      (positions[offset + 2] - z) ** 2;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = offset / 3;
    }
  }
  return best;
}

/**
 * Apply one dab in place and report whether anything moved.
 *
 * `selection` holds the vertices and weights a drag started with, so a grabbed
 * region stays the same region while the pointer travels.
 */
export function applyDab(
  positions: Float32Array,
  adjacency: Adjacency,
  dab: BrushDab,
  selection?: ReadonlyMap<number, number>
): boolean {
  const { tool, centre, normal, radius, strength, drag } = dab;
  if (isDragTool(tool)) {
    for (const [vertex, weight] of selection ?? []) {
      for (let axis = 0; axis < 3; axis += 1) {
        positions[vertex * 3 + axis] += drag[axis] * weight;
      }
    }
    return (selection?.size ?? 0) > 0;
  }

  const reach = tool === 'crack' ? radius * CRACK_WIDTH : radius;
  const source = tool === 'smooth' ? positions.slice() : positions;
  let moved = false;
  for (let vertex = 0; vertex < positions.length / 3; vertex += 1) {
    const offset = vertex * 3;
    const dx = source[offset] - centre[0];
    const dy = source[offset + 1] - centre[1];
    const dz = source[offset + 2] - centre[2];
    const distance = Math.hypot(dx, dy, dz);
    if (distance >= reach) {
      continue;
    }
    moved = true;
    const weight = falloff(distance, reach) * strength;
    if (tool === 'smooth') {
      const start = adjacency.starts[vertex];
      const end = adjacency.starts[vertex + 1];
      for (let axis = 0; axis < 3; axis += 1) {
        let sum = 0;
        for (let entry = start; entry < end; entry += 1) {
          sum += source[adjacency.neighbours[entry] * 3 + axis];
        }
        const average = sum / Math.max(1, end - start);
        positions[offset + axis] += (average - source[offset + axis]) * weight;
      }
      continue;
    }
    const above = dx * normal[0] + dy * normal[1] + dz * normal[2];
    let travel = 0;
    if (tool === 'inflate') {
      travel = weight * radius * DAB_DEPTH;
    } else if (tool === 'carve') {
      travel = -weight * radius * DAB_DEPTH;
    } else if (tool === 'crack') {
      travel = -weight * radius * CRACK_DEPTH;
    } else if (tool === 'flatten') {
      travel = -above * weight;
    } else {
      travel = -Math.max(0, above + radius * CHIP_DEPTH * strength);
    }
    for (let axis = 0; axis < 3; axis += 1) {
      positions[offset + axis] += normal[axis] * travel;
    }
  }
  return moved;
}

/** Vertices a drag will carry, with their weights. */
export function selectForDrag(
  positions: Float32Array,
  tool: SculptTool,
  centre: Vector,
  radius: number
): Map<number, number> {
  if (tool === 'vertex') {
    return new Map([[nearestVertex(positions, centre), 1]]);
  }
  const selection = new Map<number, number>();
  for (let vertex = 0; vertex < positions.length / 3; vertex += 1) {
    const offset = vertex * 3;
    const weight = falloff(
      Math.hypot(
        positions[offset] - centre[0],
        positions[offset + 1] - centre[1],
        positions[offset + 2] - centre[2]
      ),
      radius
    );
    if (weight > 0) {
      selection.set(vertex, weight);
    }
  }
  return selection;
}
