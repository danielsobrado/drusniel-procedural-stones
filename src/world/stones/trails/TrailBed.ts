import { SETTLEMENT_CONFIG, type TrailSurface } from '../../../config/settlementConfig';
import { sampleBlocks, type BlockSample } from '../formation/BlockRelief';
import { fieldNoise } from '../formation/FieldNoise';
import { smoothstep } from '../StoneVertexShading';
import type { FacetNet, SolidField } from '../formation/DualContour';
import type { Bounds } from '../formation/FormationField';
import type { TrailPlan, TrailPoint } from './TrailPlan';

const PITCH = 0.25;
/** Metres over which neighbouring points of a trail share their heights. */
const BLEND = 0.3;
/** Metres beside the bed over which it passes into its broken sides. */
const SHOULDER = 0.55;
const FAR = 1e3;
const OPEN_SKY = 60;
const ROOF_BLEND = 1.4;
const VERGE_PERIOD = 0.9;
/** Rock is carved this much below the bed, so that the two never lie in one plane. */
const BELOW_BED = 0.14;
const MOST_CELLS = 5e6;

interface Ground {
  /** Metres to the nearest edge of the bed, negative on it. */
  readonly edge: number;
  readonly height: number;
  /** Height of the bed itself, also beside it. */
  readonly level: number;
  readonly roof: number;
}

const NOWHERE: Ground = { edge: FAR, height: -FAR, level: -FAR, roof: -FAR };

/** Trails and sites as one piece of ground, and the space kept open over it. */
export class TrailBed {
  private readonly points: readonly TrailPoint[];
  private readonly minX: number;
  private readonly minZ: number;
  private readonly columns: number;
  private readonly rows: number;
  private readonly edges: Float32Array;
  private readonly heights: Float32Array;
  private readonly levels: Float32Array;
  private readonly roofs: Float32Array;
  /** Box of everything the bed can touch. */
  public readonly bounds: Bounds;

  /** `coverAt` tells how high rock stands over a spot. */
  public constructor(plan: TrailPlan, coverAt: (x: number, z: number) => number, private readonly seed: number) {
    const { trail, homes } = SETTLEMENT_CONFIG;
    this.points = [
      ...plan.trails.flatMap(({ points }) => points),
      ...plan.sites.map(({ x, y, z, radius }) => ({ x, y, z, half: radius, headroom: homes.site.headroom }))
    ];
    const covers = this.points.map(({ x, y, z, headroom }) => {
      const over = coverAt(x, z) - y - headroom;
      return over < trail.leastRoof ? OPEN_SKY : headroom;
    });
    const reach = (point: TrailPoint): number => point.half + 1.5 + Math.max(0, point.y) / trail.sides.fill;
    const [x0, x1] = [Math.min(...this.points.map((point) => point.x - reach(point))), Math.max(...this.points.map((point) => point.x + reach(point)))];
    const [z0, z1] = [Math.min(...this.points.map((point) => point.z - reach(point))), Math.max(...this.points.map((point) => point.z + reach(point)))];
    this.minX = x0;
    this.minZ = z0;
    this.columns = Math.ceil((x1 - x0) / PITCH) + 2;
    this.rows = Math.ceil((z1 - z0) / PITCH) + 2;
    const cells = Math.min(MOST_CELLS, this.columns * this.rows);
    this.edges = new Float32Array(cells).fill(FAR);
    this.heights = new Float32Array(cells);
    this.levels = new Float32Array(cells);
    this.roofs = new Float32Array(cells);
    this.bounds = { min: [x0, -1, z0], max: [x1, Math.max(...this.points.map(({ y }) => y)) + 1, z1] };
    this.settle(covers, reach);
  }

  /** Work out the ground at every point of the lattice that a trail reaches. */
  private settle(covers: readonly number[], reach: (point: TrailPoint) => number): void {
    const { sides } = SETTLEMENT_CONFIG.trail;
    const { points, columns, rows, minX, minZ } = this;
    const near: number[][] = Array.from({ length: columns * rows }, () => []);
    points.forEach((point, index) => {
      const span = reach(point);
      for (let row = Math.max(0, Math.floor((point.z - span - minZ) / PITCH)); row <= Math.min(rows - 1, (point.z + span - minZ) / PITCH); row += 1) {
        for (let column = Math.max(0, Math.floor((point.x - span - minX) / PITCH)); column <= Math.min(columns - 1, (point.x + span - minX) / PITCH); column += 1) {
          if (Math.hypot(minX + column * PITCH - point.x, minZ + row * PITCH - point.z) < span) {
            near[column + row * columns].push(index);
          }
        }
      }
    });
    near.forEach((indices, at) => {
      if (indices.length === 0) {
        return;
      }
      const [x, z] = [minX + (at % columns) * PITCH, minZ + Math.floor(at / columns) * PITCH];
      let edge = FAR;
      const aways = indices.map((index) => {
        const { x: px, z: pz, half } = points[index];
        const away = Math.hypot(x - px, z - pz) - half;
        edge = Math.min(edge, away);
        return away;
      });
      let [weights, blended, roofWeights, roof, built, cut] = [0, 0, 0, 0, -FAR, FAR];
      indices.forEach((index, near) => {
        const { y } = points[index];
        const away = aways[near];
        const weight = Math.exp((edge - away) / BLEND);
        weights += weight;
        blended += y * weight;
        const roofWeight = Math.exp((edge - away) / ROOF_BLEND);
        roofWeights += roofWeight;
        roof += covers[index] * roofWeight;
        const out = Math.max(0, away);
        built = Math.max(built, y - out * sides.fill);
        cut = Math.min(cut, y + out * sides.cut);
      });
      const level = blended / weights;
      const share = Math.min(1, Math.max(0, edge / SHOULDER));
      const eased = share * share * (3 - 2 * share);
      this.edges[at] = edge;
      this.levels[at] = level;
      this.heights[at] = level + (Math.min(built, cut) - level) * eased;
      this.roofs[at] = this.heights[at] + roof / roofWeights;
    });
  }

  /** Ground at a spot, smooth between the points of the lattice. */
  public at(x: number, z: number): Ground {
    const { columns, rows, edges, heights, levels, roofs } = this;
    const u = (x - this.minX) / PITCH;
    const v = (z - this.minZ) / PITCH;
    if (!(u >= 0 && v >= 0 && u < columns - 1 && v < rows - 1)) {
      return NOWHERE;
    }
    const [column, row] = [Math.floor(u), Math.floor(v)];
    const at = column + row * columns;
    const [s, t] = [u - column, v - row];
    const mix = (values: Float32Array): number =>
      (values[at] * (1 - s) + values[at + 1] * s) * (1 - t) + (values[at + columns] * (1 - s) + values[at + columns + 1] * s) * t;
    const edge = mix(edges);
    return edge > FAR / 8 ? NOWHERE : { edge, height: mix(heights), level: mix(levels), roof: mix(roofs) };
  }

  /** Signed distance to the space kept open, negative inside. */
  public open(x: number, y: number, z: number): number {
    const { min, max } = this.bounds;
    if (x < min[0] || x > max[0] || z < min[2] || z > max[2] || y < min[1]) {
      return Infinity;
    }
    const { edge, height, roof } = this.at(x, z);
    if (edge > 3) {
      return edge;
    }
    const { room, ragged } = SETTLEMENT_CONFIG.trail.verge;
    const waver = (fieldNoise(x / VERGE_PERIOD, y / VERGE_PERIOD, z / VERGE_PERIOD, this.seed) - 0.3) * ragged;
    const rise = y - height;
    // Walls lean back a little and close to a rounded roof.
    const wall = edge - room - waver - Math.min(0.5, Math.max(0, rise) * 0.12);
    const over = y - roof;
    return Math.max(roundMax(wall, over + waver, 1.1), -BELOW_BED - rise);
  }
}

function roundMax(a: number, b: number, radius: number): number {
  const overlap = radius - Math.abs(a - b);
  const larger = Math.max(a, b);
  return overlap <= 0 ? larger : larger + (overlap * overlap) / (4 * radius);
}

/** Rock built up under the trails where the ground falls away, broken into blocks like the rest. */
export class BankField implements SolidField<number> {
  public readonly parts = [0] as const;
  public readonly bounds: Bounds;
  public readonly slack = 0.9;
  private readonly blocks: BlockSample = { depth: 0, joint: 0, seam: 0 };

  public constructor(private readonly bed: TrailBed, private readonly seed: number) {
    this.bounds = bed.bounds;
  }

  public boxOf(): ReturnType<SolidField<number>['boxOf']> {
    const { min, max } = this.bounds;
    return [[min[0] - 2, min[1] - 2, min[2] - 2], [max[0] + 2, max[1] + 2, max[2] + 2]];
  }

  public shape(x: number, y: number, z: number): number {
    return this.lean(x, y, z, this.bed.at(x, z), 0);
  }

  public surface(x: number, y: number, z: number): number {
    const { bank } = SETTLEMENT_CONFIG.trail;
    const ground = this.bed.at(x, z);
    if (y - ground.height > 3 || ground.edge > FAR / 8) {
      return Math.min(FAR, Math.max(1, (y - ground.height) / 3));
    }
    const { blocks, seed } = this;
    sampleBlocks(x / bank.block[0], y / bank.block[1], z / bank.block[0], seed + 23, blocks);
    const joint = blocks.joint < CRACK_WIDTH ? bank.crack * (1 - blocks.joint / CRACK_WIDTH) : 0;
    const bulge = (fieldNoise(x / BULGE_PERIOD, y / BULGE_PERIOD, z / BULGE_PERIOD, seed + 29) - 0.5) * 2 * bank.swell;
    return this.lean(x, y, z, ground, blocks.depth * bank.breaks + joint + bulge);
  }

  private lean(x: number, y: number, z: number, { edge, height }: Ground, inset: number): number {
    if (edge > FAR / 8) {
      return FAR;
    }
    const { fill } = SETTLEMENT_CONFIG.trail.sides;
    const side = Math.min(1, Math.max(0, (edge + 0.1) / SHOULDER));
    // Level ground needs no rock under it.
    const sunk = UNDER_BED + Math.max(0, 0.45 - height) * 2;
    const lumps = (fieldNoise(x / 0.6, y / 0.6, z / 0.6, this.seed + 31) - 0.5) * 0.12;
    const tucked = side > 0 ? TUCKED * (1 - smoothstep(edge, ...HANDOVER)) * side : 0;
    return (y - height + sunk + tucked + inset * side * fill * 0.7 + lumps) / Math.hypot(1, fill * side);
  }
}

const UNDER_BED = 0.1;
const CRACK_WIDTH = 0.16;
const BULGE_PERIOD = 2.4;

/** A solid with the open space of trails taken out of it. */
export function carved<Part>(field: SolidField<Part>, bed: TrailBed): SolidField<Part> {
  const { min, max } = bed.bounds;
  const [low, high] = [field.bounds.min, field.bounds.max];
  if (min[0] > high[0] || max[0] < low[0] || min[2] > high[2] || max[2] < low[2]) {
    return field;
  }
  return {
    parts: field.parts,
    bounds: field.bounds,
    slack: field.slack,
    proud: field.proud,
    exact: field.exact,
    boxOf: (part, margin) => field.boxOf(part, margin),
    shape: (x, y, z, parts) => Math.max(field.shape(x, y, z, parts), -bed.open(x, y, z)),
    surface: (x, y, z, parts) => Math.max(field.surface(x, y, z, parts), -bed.open(x, y, z))
  };
}

/** Colour of the bed at a vertex, and the share that it takes over the rock's own. */
export interface BedPaint {
  readonly colours: Float32Array;
  readonly shares: Float32Array;
}

const JITTER = 0.32;
const BED_PERIOD = 0.8;

/** Edge of the bed over which the bank comes out from under it, in metres; past it the bed dives away, so that the two cross once. */
const HANDOVER = [0.3, 0.6] as const;
const TUCKED = 0.3;
const DIVE = 2.6;

/** Triangles of the trodden ground; its rim dives into the rock and the floor around it. */
export function meshBed(bed: TrailBed, wear: number, seed: number, detail: number): FacetNet {
  const { mesh, relief } = SETTLEMENT_CONFIG.trail;
  const cell = mesh.cell / Math.sqrt(Math.max(0.05, detail));
  const { min, max } = bed.bounds;
  const [columns, rows] = [Math.ceil((max[0] - min[0]) / cell) + 1, Math.ceil((max[2] - min[2]) / cell) + 1];
  const positions: number[] = [];
  const known = new Map<number, number>();
  /** Index of the vertex at a point of the grid, or -1 off the bed. */
  const vertexAt = (column: number, row: number): number => {
    const key = column + row * columns;
    const found = known.get(key);
    if (found !== undefined) {
      return found;
    }
    const sway = (salt: number): number => (fieldNoise(column * 0.73 + 0.2, salt, row * 0.73 + 0.2, seed) - 0.5) * 2 * JITTER * cell;
    const [x, z] = [min[0] + column * cell + sway(0.5), min[2] + row * cell + sway(7.5)];
    const { edge, height, level } = bed.at(x, z);
    let index = -1;
    if (edge < mesh.reach + cell) {
      const lump = fieldNoise(x / BED_PERIOD, 0.5, z / BED_PERIOD, seed + 3) - 0.5;
      const ragged = fieldNoise(x / 0.55, 0.5, z / 0.55, seed + 5) * 0.3;
      const trodden = edge < 0 ? Math.min(1, -edge / 0.5) : 0;
      index = positions.length / 3;
      positions.push(
        x,
        // The bed stays level where the rock beside it climbs.
        Math.min(height, level) + 0.03 + lump * 2 * relief.bed * (1 + wear) - trodden * relief.rut * wear - Math.max(0, edge + 0.1 - ragged) * 0.8 - Math.max(0, edge - HANDOVER[0] - ragged) * DIVE,
        z
      );
    }
    known.set(key, index);
    return index;
  };
  const indices: number[] = [];
  const facings: number[] = [];
  const add = (a: number, b: number, c: number): void => {
    const [ax, ay, az] = [positions[a * 3], positions[a * 3 + 1], positions[a * 3 + 2]];
    const [ux, uy, uz] = [positions[b * 3] - ax, positions[b * 3 + 1] - ay, positions[b * 3 + 2] - az];
    const [vx, vy, vz] = [positions[c * 3] - ax, positions[c * 3 + 1] - ay, positions[c * 3 + 2] - az];
    const [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const length = Math.hypot(nx, ny, nz) || 1;
    indices.push(a, b, c);
    facings.push(nx / length, ny / length, nz / length);
  };
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const [a, b, c, d] = [vertexAt(column, row), vertexAt(column + 1, row), vertexAt(column, row + 1), vertexAt(column + 1, row + 1)];
      const heightOf = (index: number): number => positions[index * 3 + 1];
      if (a >= 0 && b >= 0 && c >= 0 && d >= 0) {
        if (Math.abs(heightOf(a) - heightOf(d)) < Math.abs(heightOf(b) - heightOf(c))) {
          add(a, c, d);
          add(a, d, b);
        } else {
          add(a, c, b);
          add(b, c, d);
        }
      } else if (a >= 0 && b >= 0 && c >= 0) {
        add(a, c, b);
      } else if (b >= 0 && c >= 0 && d >= 0) {
        add(b, c, d);
      } else if (a >= 0 && b >= 0 && d >= 0) {
        add(a, d, b);
      } else if (a >= 0 && c >= 0 && d >= 0) {
        add(a, c, d);
      }
    }
  }
  return { positions, indices, facings };
}

/** Trodden ground in the middle, passing into the rock's own colour at the ragged edge. */
export function paintBed(positions: Float32Array, normals: Float32Array, bed: TrailBed, surface: TrailSurface, wear: number, seed: number): BedPaint {
  const { middle, edge: rim } = SETTLEMENT_CONFIG.surfaces[surface];
  const count = positions.length / 3;
  const colours = new Float32Array(count * 3);
  const shares = new Float32Array(count);
  for (let vertex = 0; vertex < count; vertex += 1) {
    const [x, y, z] = [positions[vertex * 3], positions[vertex * 3 + 1], positions[vertex * 3 + 2]];
    const { edge } = bed.at(x, z);
    const patch = fieldNoise(x / 0.7, y / 0.7, z / 0.7, seed + 11) - 0.5;
    const fine = fieldNoise(x / 0.24, y / 0.24, z / 0.24, seed + 13) - 0.5;
    const out = edge + patch * (0.35 + wear * 0.6) + fine * 0.2;
    const share = 1 - Math.min(1, Math.max(0, (out + 0.12) / 0.5));
    const trodden = Math.min(1, Math.max(0, (-out - 0.05) / 0.45)) * (0.35 + 0.65 * wear);
    const light = 1 + patch * 0.3 + fine * 0.22;
    for (let channel = 0; channel < 3; channel += 1) {
      colours[vertex * 3 + channel] = (rim[channel] + (middle[channel] - rim[channel]) * trodden) * light;
    }
    // Loose ground does not cling to steep sides.
    shares[vertex] = share * Math.min(1, Math.max(0, (normals[vertex * 3 + 1] - 0.45) / 0.3));
  }
  return { colours, shares };
}

/** Where trails run and how high, for a floor that meets them. */
export function groundOfTrails(plan: TrailPlan): (x: number, z: number) => { readonly edge: number; readonly height: number } {
  const bed = new TrailBed(plan, () => 0, 0);
  return (x, z) => {
    const { edge, level } = bed.at(x, z);
    return { edge, height: level };
  };
}
