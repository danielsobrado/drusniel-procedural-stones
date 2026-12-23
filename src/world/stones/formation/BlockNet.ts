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
}

const FACE_WEAR = 0.1;
const TOP_TILT = 0.05;
/** Where a face is tested for being covered: a little inside its outline, just off the surface. */
const PROBE_INWARDS = 0.35;
const PROBE_OUTWARDS = 0.06;

/** Shortest turn that carries the upright axis onto the given one. */
function orient([x, y, z]: Vector3, [ax, ay, az]: Vector3): Vector3 {
  const across = (x * ax + z * az) / (1 + Math.max(ay, -0.99));
  return [x + ax * (y - across), ay * y - x * ax - z * az, z + az * (y - across)];
}

interface BlockPlane extends CutPlane {
  /** Shaves off an edge between two faces. */
  readonly bevel: boolean;
}

/** Planes that shave `width` off every edge of a block. */
function bevelPlanes(planes: readonly CutPlane[], faces: readonly CutFace[], width: number): BlockPlane[] {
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
      bevels.push({ normal, distance: dot(normal, point) - width * sinHalf * 0.5, bevel: true });
    });
  }
  return bevels;
}

function blockPlanes(block: RockBlock): BlockPlane[] {
  const { sides, halfHeight, chips, chipDepth, seed, axis, bevel } = block;
  const random = StoneRandom.fromSeed(seed).fork('block');
  const local: { normal: Vector3; distance: number }[] = [
    ...sides.map(({ nx, nz, reach }) => ({ normal: [nx, 0, nz] as Vector3, distance: reach })),
    { normal: normalize([random.signed(TOP_TILT), 1, random.signed(TOP_TILT)]), distance: halfHeight },
    { normal: [0, -1, 0], distance: halfHeight }
  ];
  const width = sides.reduce((most, { reach }) => Math.max(most, reach), 0);
  for (let index = 0; index < chips; index += 1) {
    const angle = random.range(0, Math.PI * 2);
    const normal = normalize([Math.cos(angle), random.range(0.3, 1.1) * (random.chance(0.8) ? 1 : -1), Math.sin(angle)]);
    const support = Math.hypot(normal[0], normal[2]) * width * 1.05 + Math.abs(normal[1]) * halfHeight;
    local.push({ normal, distance: support - chipDepth * width * random.range(0.35, 1) });
  }
  const planes = local.map(({ normal, distance }): BlockPlane => ({
    normal: orient(normal, axis),
    distance,
    bevel: false
  }));
  return bevel > 0 ? [...planes, ...bevelPlanes(planes, cutBody(planes), bevel)] : planes;
}

/** Mesh blocks with flat faces and narrow worn bevels, leaving out faces nobody can see. */
export function meshBlocks(
  blocks: readonly RockBlock[],
  hidden: (x: number, y: number, z: number) => boolean
): CreasedMesh {
  const positions: number[] = [];
  const normals: number[] = [];
  const ridge: number[] = [];
  const indices: number[] = [];
  for (const block of blocks) {
    const [cx, cy, cz] = block.centre;
    const planes = blockPlanes(block);
    for (const { plane, points } of cutBody(planes)) {
      const { normal, bevel } = planes[plane];
      const placed = points.map(([x, y, z]): Vector3 => [x + cx, y + cy, z + cz]);
      const middle = scale(placed.reduce<Vector3>(add, [0, 0, 0]), 1 / placed.length);
      const seen = [...placed.map((point) => mix(point, middle, PROBE_INWARDS)), middle].some((point) => {
        const [x, y, z] = add(point, scale(normal, PROBE_OUTWARDS));
        return y > 0 && !hidden(x, y, z);
      });
      if (!seen) {
        continue;
      }
      const first = positions.length / 3;
      for (const point of placed) {
        positions.push(...point);
        normals.push(...normal);
        ridge.push(bevel ? 1 : FACE_WEAR);
      }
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
    crease: new Float32Array(ridge.length)
  };
}
