import { StoneRandom } from '../StoneRandom';
import {
  add,
  cutBody,
  dot,
  mix,
  normalize,
  pointKey,
  scale,
  type CutFace,
  type CutPlane,
  type Vector3
} from '../faceted/ConvexCut';
import type { CreasedMesh } from './CreaseNormals';
import type { PlanSide } from './PlanCells';

/** A loose or stacked convex block: a prism with some corners knocked off. */
export interface RockBlock {
  readonly seed: number;
  readonly centre: Vector3;
  /** Sides seen along the block's own axis, relative to the centre. */
  readonly sides: readonly PlanSide[];
  readonly halfHeight: number;
  /** Direction of the block's axis; [0, 1, 0] stands upright. */
  readonly axis: Vector3;
  readonly bevel: number;
  /** Corners broken off, and how deep as a share of the block's width. */
  readonly chips: number;
  readonly chipDepth: number;
  /** Shared joint planes with the blocks above and below, seen along the axis; joints stay dark and thin. */
  readonly joined?: { readonly top?: Vector3; readonly bottom?: Vector3; readonly width: number };
  /** Height of the middle of the top above its rim; negative values dish it. */
  readonly dome?: number;
}

const FACE_WEAR = 0.1;
/** Packed columns keep softer edges and show paler, weathered tops. */
const PACKED_WEAR = 0.45;
const TOP_WEAR = 0.55;
const RIM_SHARE = 0.35;
const RIM_RISE = 0.75;
const TOP_TILT = 0.05;
/** Where a face is tested for being covered: a little inside its outline, just off the surface. */
const PROBE_INWARDS = 0.06;
const PROBE_OUTWARDS = 0.06;

/** Shortest turn that carries the upright axis onto the given one. */
function orient([x, y, z]: Vector3, [ax, ay, az]: Vector3): Vector3 {
  const across = (x * ax + z * az) / (1 + Math.max(ay, -0.99));
  return [x + ax * (y - across), ay * y - x * ax - z * az, z + az * (y - across)];
}

interface BlockPlane extends CutPlane {
  /** Shaves off an edge between two faces. */
  readonly bevel: boolean;
  readonly role: 'side' | 'top' | 'joint' | 'bevel';
}

/** Planes that shave `width` off every edge of a block. */
function bevelPlanes(
  planes: readonly BlockPlane[],
  faces: readonly CutFace[],
  width: number,
  jointWidth: number
): BlockPlane[] {
  const owners = new Map<string, number>();
  const bevels: BlockPlane[] = [];
  for (const { plane, points } of faces) {
    points.forEach((point, index) => {
      const from = pointKey(point);
      const to = pointKey(points[(index + 1) % points.length]);
      const other = owners.get(`${to}|${from}`);
      if (other === undefined) {
        owners.set(`${from}|${to}`, plane);
        return;
      }
      const normal = normalize(add(planes[plane].normal, planes[other].normal));
      const cosHalf = dot(planes[plane].normal, normal);
      const sinHalf = Math.sqrt(Math.max(0, 1 - cosHalf * cosHalf));
      const atJoint = planes[plane].role === 'joint' || planes[other].role === 'joint';
      bevels.push({
        normal,
        distance: dot(normal, point) - (atJoint ? jointWidth : width) * sinHalf * 0.5,
        bevel: true,
        role: atJoint ? 'joint' : 'bevel'
      });
    });
  }
  return bevels;
}

function blockPlanes(block: RockBlock): BlockPlane[] {
  const { sides, halfHeight, chips, chipDepth, seed, axis, bevel, joined } = block;
  const random = StoneRandom.fromSeed(seed).fork('block');
  const tilted: Vector3 = normalize([random.signed(TOP_TILT), 1, random.signed(TOP_TILT)]);
  const top = joined?.top;
  const bottom = joined?.bottom;
  const local: { normal: Vector3; distance: number; role: BlockPlane['role'] }[] = [
    ...sides.map(({ nx, nz, reach }) => ({ normal: [nx, 0, nz] as Vector3, distance: reach, role: 'side' as const })),
    { normal: top ?? tilted, distance: halfHeight * (top ?? tilted)[1], role: top === undefined ? 'top' : 'joint' },
    bottom === undefined
      ? { normal: [0, -1, 0], distance: halfHeight, role: 'side' }
      : { normal: scale(bottom, -1), distance: halfHeight * bottom[1], role: 'joint' }
  ];
  const width = sides.reduce((most, { reach }) => Math.max(most, reach), 0);
  for (let index = 0; index < chips; index += 1) {
    const angle = random.range(0, Math.PI * 2);
    const normal = normalize([Math.cos(angle), random.range(0.3, 1.1) * (random.chance(0.8) ? 1 : -1), Math.sin(angle)]);
    const support = Math.hypot(normal[0], normal[2]) * width * 1.05 + Math.abs(normal[1]) * halfHeight;
    local.push({ normal, distance: support - chipDepth * width * random.range(0.35, 1), role: 'side' });
  }
  const planes = local.map(({ normal, distance, role }): BlockPlane => ({
    role,
    normal: orient(normal, axis),
    distance,
    bevel: false
  }));
  return bevel > 0 ? [...planes, ...bevelPlanes(planes, cutBody(planes), bevel, joined?.width ?? bevel)] : planes;
}

/** Mesh blocks with flat faces and narrow worn bevels, leaving out faces nobody can see. */
export function meshBlocks(
  blocks: readonly RockBlock[],
  hidden: (x: number, y: number, z: number) => boolean
): CreasedMesh {
  const positions: number[] = [];
  const normals: number[] = [];
  const ridge: number[] = [];
  const crease: number[] = [];
  const indices: number[] = [];
  for (const block of blocks) {
    const [cx, cy, cz] = block.centre;
    const planes = blockPlanes(block);
    for (const { plane, points } of cutBody(planes)) {
      const { normal, role } = planes[plane];
      const placed = points.map(([x, y, z]): Vector3 => [x + cx, y + cy, z + cz]);
      const packed = block.joined !== undefined;
      const middle = scale(placed.reduce<Vector3>(add, [0, 0, 0]), 1 / placed.length);
      const seen = [...placed.map((point) => mix(point, middle, PROBE_INWARDS)), middle].some((point) => {
        const [x, y, z] = add(point, scale(normal, PROBE_OUTWARDS));
        // Seen through a joint, the side of a packed column closes the view.
        return y > 0 && ((packed && role !== 'joint') || !hidden(x, y, z));
      });
      if (!seen) {
        continue;
      }
      const first = positions.length / 3;
      const put = (point: Vector3, facing: Vector3, wear: number): void => {
        positions.push(...point);
        normals.push(...facing);
        ridge.push(wear);
        crease.push(role === 'joint' ? 1 : 0);
      };
      const wear = role === 'bevel' ? (packed ? PACKED_WEAR : 1) : role === 'top' && packed ? TOP_WEAR : FACE_WEAR;
      if (role === 'top' && block.dome) {
        // A worn top: a sloping rim round a domed or dished middle.
        const raise = (point: Vector3, share: number): Vector3 => add(point, scale(normal, (block.dome ?? 0) * share));
        const inner = placed.map((point) => raise(mix(point, middle, RIM_SHARE), RIM_RISE));
        const slope = (point: Vector3): Vector3 => {
          const out = add(point, scale(middle, -1));
          const reach = Math.hypot(...out) || 1;
          return normalize(add(normal, scale(out, ((block.dome ?? 0) * 1.6) / (reach * reach))));
        };
        placed.forEach((point) => put(point, slope(point), wear));
        inner.forEach((point, index) => put(point, slope(placed[index]), wear * 0.6));
        put(raise(middle, 1), normal, wear * 0.4);
        const count = placed.length;
        for (let index = 0; index < count; index += 1) {
          const next = (index + 1) % count;
          indices.push(first + index, first + next, first + count + next);
          indices.push(first + index, first + count + next, first + count + index);
          indices.push(first + count + index, first + count + next, first + count * 2);
        }
        continue;
      }
      placed.forEach((point) => put(point, normal, wear));
      for (let index = 1; index < placed.length - 1; index += 1) {
        indices.push(first, first + index, first + index + 1);
      }
    }
  }
  return {
    positions: Float32Array.from(positions),
    normals: Float32Array.from(normals),
    indices,
    ridge: Float32Array.from(ridge),
    crease: Float32Array.from(crease)
  };
}
