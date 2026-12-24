import { MATERIAL_CONFIG } from '../config/materialConfig';
import type { StoneMeshData } from '../world/stones/StoneGeometry';
import { fractureOf, type Fracture } from './breakSolid';
import type { RockDamage, Solid } from './MiningTypes';
import { PAIR, pairKey, type Lump } from './Rubble';
import { skinMesh } from './ShardMesh';
import { crackStage, NO_DAMAGE } from './strikeRock';

/** Cracks over a solid, along the very lines it will later break on. */
export interface CrackField {
  /** The solid with vertices along its cracks; it looks the same. Draw it instead while there is damage. */
  readonly mesh: StoneMeshData;
  readonly fresh: Float32Array;
  readonly occlusion?: Float32Array;
  /** By vertex: metres to the nearest crack line, exact close to one. */
  readonly distance: Float32Array;
  /** By vertex: when the nearest crack gets there, from 0 at the first blow to 1 where it ends. */
  readonly arrival: Float32Array;
  readonly stage: number;
  /** Cracks are open where their arrival is below this. */
  readonly reach: number;
}

/** Cracks take this many times longer to appear away from the lines that lead there. */
const LEAP = 2.2;
/** Distances are measured up to this many times the spacing of vertices. */
const FAR = 2.5;

interface Line {
  readonly from: number;
  readonly to: number;
}

interface Network {
  readonly skin: Pick<Lump, 'corners' | 'tags'>;
  readonly lines: readonly Line[];
  readonly cell: number;
}

/** The skin of all pieces together, and the lines where they part. */
function crackNetwork({ rubble, lumps, breaks }: Fracture): Network {
  const { pointOf, points } = rubble;
  const skin = { corners: [] as number[], tags: [] as number[] };
  const lines = new Map<number, Line>();
  for (const { corners, tags } of lumps) {
    const edges = new Map<number, number>();
    tags.forEach((tag, triangle) => {
      if (tag > 0) {
        return;
      }
      const own = corners.slice(triangle * 3, triangle * 3 + 3);
      skin.corners.push(...own);
      skin.tags.push(0);
      own.forEach((vertex, corner) => {
        const [a, b] = [pointOf[vertex], pointOf[own[(corner + 1) % 3]]];
        edges.set(pairKey(a, b), (edges.get(pairKey(a, b)) ?? 0) + (a < b ? 1 : -1));
      });
    });
    for (const [key, excess] of edges) {
      if (excess !== 0) {
        lines.set(key, { from: Math.floor(key / PAIR), to: key % PAIR });
      }
    }
  }
  const onLine = new Set([...lines.values()].flatMap(({ from, to }) => [from, to]));
  // An edge between two cracks would look like one itself, so it gets a vertex of its own.
  const middles = new Map<number, number>();
  for (let at = 0; at < skin.corners.length; at += 3) {
    for (let corner = 0; corner < 3; corner += 1) {
      const [a, b] = [pointOf[skin.corners[at + corner]], pointOf[skin.corners[at + ((corner + 1) % 3)]]];
      const key = pairKey(a, b);
      if (onLine.has(a) && onLine.has(b) && !lines.has(key) && !middles.has(key)) {
        middles.set(key, rubble.addPoint((points[a * 3] + points[b * 3]) / 2, (points[a * 3 + 1] + points[b * 3 + 1]) / 2, (points[a * 3 + 2] + points[b * 3 + 2]) / 2));
      }
    }
  }
  rubble.growRound();
  const [first] = breaks.values();
  return { skin: rubble.splitEdges(skin, middles), lines: [...lines.values()], cell: (first?.spacing ?? 0.05) * FAR };
}

/** Least cost to reach each point on a line from the marks, along the lines where that is quicker. */
function spread({ rubble }: Fracture, lines: readonly Line[], damage: RockDamage): Map<number, number> {
  const { points } = rubble;
  const ways = new Map<number, { readonly to: number; readonly length: number }[]>();
  const join = (from: number, to: number, length: number): void => {
    const known = ways.get(from);
    if (known === undefined) {
      ways.set(from, [{ to, length }]);
    } else {
      known.push({ to, length });
    }
  };
  for (const { from, to } of lines) {
    const length = Math.hypot(points[from * 3] - points[to * 3], points[from * 3 + 1] - points[to * 3 + 1], points[from * 3 + 2] - points[to * 3 + 2]);
    join(from, to, length);
    join(to, from, length);
  }
  const costFrom = (marks: RockDamage['marks']): Map<number, number> => {
    const cost = new Map<number, number>();
    for (const point of ways.keys()) {
      cost.set(point, LEAP * Math.min(...marks.map(({ point: [x, y, z] }) => Math.hypot(points[point * 3] - x, points[point * 3 + 1] - y, points[point * 3 + 2] - z))));
    }
    // Points in order of their direct cost; a quicker way along a line sends a point through again.
    let queue = [...cost.keys()].sort((a, b) => cost.get(a)! - cost.get(b)!);
    while (queue.length > 0) {
      const improved = new Set<number>();
      for (const point of queue) {
        const own = cost.get(point)!;
        for (const { to, length } of ways.get(point)!) {
          if (own + length < cost.get(to)! - 1e-9) {
            cost.set(to, own + length);
            improved.add(to);
          }
        }
      }
      queue = [...improved];
    }
    return cost;
  };
  // Measured by the first mark alone, so that more marks only ever bring cracks closer.
  const scale = [...costFrom(damage.marks.slice(0, 1)).values()].reduce((most, value) => Math.max(most, value), 1e-9);
  const cost = costFrom(damage.marks);
  return new Map([...cost].map(([point, value]) => [point, value / scale]));
}

/** Data for a shader to draw the cracks of a solid with; nothing before the first mark. */
export function crackField(solid: Solid, damage: RockDamage = NO_DAMAGE): CrackField | undefined {
  if (damage.marks.length === 0) {
    return undefined;
  }
  const fracture = fractureOf(solid, { damage });
  const { rubble } = fracture;
  const { skin, lines, cell } = networkOf(fracture);
  const arrivals = spread(fracture, lines, damage);
  const { points } = rubble;

  const near = new Map<string, Line[]>();
  const keyOf = (x: number, y: number, z: number): string => `${x},${y},${z}`;
  for (const line of lines) {
    const [a, b] = [line.from * 3, line.to * 3];
    const span = (axis: number): readonly [number, number] => [
      Math.floor(Math.min(points[a + axis], points[b + axis]) / cell),
      Math.floor(Math.max(points[a + axis], points[b + axis]) / cell)
    ];
    const [[x0, x1], [y0, y1], [z0, z1]] = [span(0), span(1), span(2)];
    for (let x = x0; x <= x1; x += 1) {
      for (let y = y0; y <= y1; y += 1) {
        for (let z = z0; z <= z1; z += 1) {
          const key = keyOf(x, y, z);
          const found = near.get(key);
          if (found === undefined) {
            near.set(key, [line]);
          } else {
            found.push(line);
          }
        }
      }
    }
  }
  const nearest = (point: number): readonly [number, number] => {
    const own = arrivals.get(point);
    if (own !== undefined) {
      return [0, own];
    }
    const [x, y, z] = [points[point * 3], points[point * 3 + 1], points[point * 3 + 2]];
    const [cx, cy, cz] = [Math.floor(x / cell), Math.floor(y / cell), Math.floor(z / cell)];
    let [least, arrival] = [cell * cell, 1];
    for (let step = 0; step < 27; step += 1) {
      const found = near.get(keyOf(cx + (step % 3) - 1, cy + (Math.floor(step / 3) % 3) - 1, cz + Math.floor(step / 9) - 1));
      for (const { from, to } of found ?? []) {
        const [a, b] = [from * 3, to * 3];
        const [dx, dy, dz] = [points[b] - points[a], points[b + 1] - points[a + 1], points[b + 2] - points[a + 2]];
        const [px, py, pz] = [x - points[a], y - points[a + 1], z - points[a + 2]];
        const share = Math.min(1, Math.max(0, (px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz || 1)));
        const square = (px - dx * share) ** 2 + (py - dy * share) ** 2 + (pz - dz * share) ** 2;
        if (square < least) {
          least = square;
          arrival = arrivals.get(from)! * (1 - share) + arrivals.get(to)! * share;
        }
      }
    }
    return [Math.sqrt(least), arrival];
  };

  const { mesh, fresh, occlusion, sources } = skinMesh(solid, rubble, skin);
  const measured = new Map<number, readonly [number, number]>();
  const distance = new Float32Array(sources.length);
  const arrival = new Float32Array(sources.length);
  sources.forEach((source, vertex) => {
    const point = rubble.pointOf[source];
    let found = measured.get(point);
    if (found === undefined) {
      found = nearest(point);
      measured.set(point, found);
    }
    [distance[vertex], arrival[vertex]] = found;
  });
  const stage = crackStage(solid, damage);
  return { mesh, fresh, occlusion, distance, arrival, stage, reach: stage / MATERIAL_CONFIG.breaking.stages.length };
}

const networks = new WeakMap<Fracture, Network>();

function networkOf(fracture: Fracture): Network {
  let network = networks.get(fracture);
  if (network === undefined) {
    network = crackNetwork(fracture);
    networks.set(fracture, network);
  }
  return network;
}
