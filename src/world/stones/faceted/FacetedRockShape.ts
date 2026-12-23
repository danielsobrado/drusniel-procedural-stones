import {
  FACETED_ROCK_CONFIG,
  type FacetedRockId,
  type FacetedRockSpec
} from '../../../config/facetedRockConfig';
import { StoneRandom } from '../StoneRandom';
import { add, cutBody, dot, normalize, pointKey, scale, subtract, type CutPlane, type Vector3 } from './ConvexCut';
import type { CrackControls } from './CrackField';
import type { Mass } from './RockBody';

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const TWO_PI = Math.PI * 2;
const MINIMUM_PLANES = 5;
const FOOT_DEPTH = 0.5;
const TOP_HEIGHT = 0.88;
const FLAT_TOP_HEIGHT = 0.72;
const VARIATION = 0.12;
const DAMAGE_DEPTH = 0.13;
/** Smaller bodies carry fewer cracks and pits. */
const FULL_DETAIL_EXTENT = 1;
const LEVEL_TOP = 0.75;
/** How far block tops may sink, relative to their slip. */
const BLOCK_DROP = 10;
const SEAM_SHADE = 2;
const SIDE_DETAIL = 0.34;
/** Softness of the bend, relative to the height. */
const KINK_SOFTNESS = 0.05;

/** Authoring controls over an authored rock; the defaults leave it untouched. */
export interface FacetedRockControls {
  readonly heightScale: number;
  readonly depthScale: number;
  readonly taperScale: number;
  readonly topScale: number;
  readonly topTiltScale: number;
  readonly leanScale: number;
  readonly embedScale: number;
  readonly edgeWearScale: number;
  readonly extraPlanes: number;
  readonly bevelScale: number;
  readonly irregularity: number;
  readonly extraMasses: number;
  readonly extraLevels: number;
  readonly levelHeight: number;
  readonly walkability: number;
  readonly waistScale: number;
  readonly kinkScale: number;
  readonly curvatureScale: number;
  readonly extraDamage: number;
  readonly extraBlocks: number;
  readonly blockGapScale: number;
  readonly blockOffsetScale: number;
  readonly cracks: CrackControls;
  /** Mesh density; 1 suits a rock that fills the view. */
  readonly detail: number;
}

export const NEUTRAL_FACETED_ROCK_CONTROLS: FacetedRockControls = {
  heightScale: 1,
  depthScale: 1,
  taperScale: 1,
  topScale: 1,
  topTiltScale: 1,
  leanScale: 1,
  embedScale: 1,
  edgeWearScale: 1,
  extraPlanes: 0,
  bevelScale: 1,
  irregularity: 1,
  extraMasses: 0,
  extraLevels: 0,
  levelHeight: 1,
  walkability: 0,
  waistScale: 1,
  kinkScale: 1,
  curvatureScale: 1,
  extraDamage: 0,
  extraBlocks: 0,
  blockGapScale: 1,
  blockOffsetScale: 1,
  cracks: { count: 0, rings: 0, width: 0, depth: 0, length: 0, wander: 0, branches: 0, pits: 0 },
  detail: 1
};

/** A rock in its straight pose, and the bend that gives it its stance. */
export interface RockShape {
  readonly masses: readonly Mass[];
  /** Height of the bend in the straight pose, where a crack is most likely. */
  readonly seamHeight?: number;
  bend(point: Vector3, normal: Vector3): { readonly point: Vector3; readonly normal: Vector3 };
}

interface MassFrame {
  readonly centre: Vector3;
  readonly size: Vector3;
  readonly yaw: number;
  readonly taper: number;
  readonly lean: number;
  readonly walkability: number;
  /** 0 spreads planes over the sphere, 1 stands them upright like a column. */
  readonly upright: number;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

/** Planes tangent to a scattered sphere, in a unit frame standing on y = 0. */
function unitPlanes(
  random: StoneRandom,
  count: number,
  frame: MassFrame,
  controls: FacetedRockControls
): { normal: Vector3; distance: number }[] {
  const { planeSpread, planeDepth, topTilt } = FACETED_ROCK_CONFIG.controls;
  const spread = planeSpread * controls.irregularity;
  const turn = random.range(0, TWO_PI);
  const sides = Array.from({ length: count }, (_, index) => {
    const stream = random.fork(`plane:${index}`);
    const share = (index + 0.5) / count;
    // Few planes point down: rocks rest on broad bases.
    const elevation =
      clamp(share ** 1.5 * 1.3 - 0.42 + stream.signed(0.22 * spread), -0.5, 0.86) * (1 - frame.upright);
    const azimuth = turn + index * GOLDEN_ANGLE + stream.signed(0.7 * spread);
    const horizontal = Math.sqrt(1 - elevation * elevation);
    return {
      normal: normalize([
        Math.cos(azimuth) * horizontal,
        elevation + frame.taper * horizontal,
        Math.sin(azimuth) * horizontal
      ]),
      distance: 1 - (1 - stream.range(...planeDepth)) * controls.irregularity
    };
  });
  const tops = random.fork('top');
  const tilt = topTilt * (1 - frame.walkability) * controls.topTiltScale;
  return [
    ...sides,
    {
      normal: normalize([tops.signed(tilt), 1, tops.signed(tilt)]),
      distance: TOP_HEIGHT + (FLAT_TOP_HEIGHT - TOP_HEIGHT) * frame.walkability
    }
  ];
}

/** Break off some of the sharpest corners. */
function damagePlanes(random: StoneRandom, body: readonly CutPlane[], count: number, depth: number): CutPlane[] {
  const corners = new Map<string, { point: Vector3; normal: Vector3 }>();
  for (const { plane, points } of cutBody(body)) {
    for (const point of points) {
      const key = pointKey(point);
      const normal = add(corners.get(key)?.normal ?? [0, 0, 0], body[plane].normal);
      corners.set(key, { point, normal });
    }
  }
  // The shorter the summed normals, the sharper the corner they meet in.
  const sharpest = [...corners.values()]
    .filter(({ normal }) => normal[1] > 0)
    .sort((a, b) => Math.hypot(...a.normal) - Math.hypot(...b.normal));
  return sharpest.slice(0, count).map(({ point, normal: outward }, index) => {
    const stream = random.fork(`damage:${index}`);
    const normal = normalize(
      add(normalize(outward), [stream.signed(0.45), stream.signed(0.45), stream.signed(0.45)])
    );
    return { normal, distance: dot(normal, point) - depth * stream.range(0.5, 1.4) };
  });
}

/** Place unit planes into body space. */
function buildMass(
  random: StoneRandom,
  count: number,
  damage: number,
  frame: MassFrame,
  controls: FacetedRockControls,
  finish: Pick<Mass, 'bevel' | 'curvature' | 'detail'>
): Mass {
  const { size, centre, yaw, lean } = frame;
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  const planes = unitPlanes(random, count, frame, controls).map(
    ({ normal: [x, y, z], distance }): CutPlane => {
      // Covectors of the stretch, lean and turn that carry the unit body into place.
      const stretched: Vector3 = [x / size[0], y / size[1] - (x / size[0]) * lean, z / size[2]];
      const turned: Vector3 = [
        stretched[0] * cos + stretched[2] * sin,
        stretched[1],
        -stretched[0] * sin + stretched[2] * cos
      ];
      const length = Math.hypot(...turned);
      const normal: Vector3 = [turned[0] / length, turned[1] / length, turned[2] / length];
      return {
        normal,
        distance:
          distance / length + normal[0] * centre[0] + normal[1] * centre[1] + normal[2] * centre[2]
      };
    }
  );
  const foot: CutPlane = { normal: [0, -1, 0], distance: size[1] * FOOT_DEPTH - centre[1] };
  const body = [...planes, foot];
  const extent = Math.cbrt(size[0] * size[1] * size[2]);
  return {
    ...finish,
    detail: finish.detail * Math.min(1, extent / FULL_DETAIL_EXTENT),
    curvature: finish.curvature / extent,
    planes: [...body, ...damagePlanes(random.fork('damage'), body, damage, extent * DAMAGE_DEPTH)],
    centre,
    size,
    creaseReach: FACETED_ROCK_CONFIG.mesh.creaseReach
  };
}

/** Recentre a cut body and measure it again. */
function fitted(mass: Mass): Mass | undefined {
  const points = cutBody(mass.planes).flatMap((face) => face.points);
  if (points.length === 0) {
    return undefined;
  }
  const low = [0, 1, 2].map((axis) => Math.min(...points.map((point) => point[axis])));
  const high = [0, 1, 2].map((axis) => Math.max(...points.map((point) => point[axis])));
  const centre = scale(points.reduce<Vector3>((sum, point) => add(sum, point), [0, 0, 0]), 1 / points.length);
  return {
    ...mass,
    centre,
    size: [(high[0] - low[0]) / 2, (high[1] - low[1]) / 2, (high[2] - low[2]) / 2]
  };
}

/** Split a body along crack planes and let the blocks slip a little. */
function splitMass(
  random: StoneRandom,
  whole: Mass,
  count: number,
  upright: number,
  gap: number,
  offset: number
): Mass[] {
  let blocks: Mass[] = [whole];
  for (let index = 1; index < count; index += 1) {
    const stream = random.fork(`split:${index}`);
    const volume = ({ size }: Mass): number => size[0] * size[1] * size[2];
    const target = blocks.reduce((largest, block) => (volume(block) > volume(largest) ? block : largest));
    const { size, centre } = target;
    const isTall = size[1] > Math.max(size[0], size[2]) * (1 + upright * 1.3);
    const turn = stream.range(0, TWO_PI);
    const alongX = size[0] >= size[2];
    const normal = normalize(
      isTall
        ? [Math.cos(turn) * 0.3, 1, Math.sin(turn) * 0.3]
        : [alongX ? 1 : stream.signed(0.5), stream.signed(0.22) * (1 - upright), alongX ? stream.signed(0.5) : 1]
    );
    const reach = Math.abs(normal[0]) * size[0] + Math.abs(normal[1]) * size[1] + Math.abs(normal[2]) * size[2];
    const distance = dot(normal, centre) + stream.signed(0.22) * reach;
    const isCovered = target.planes.some(({ normal: up, isJoint }) => isJoint && up[1] > LEVEL_TOP);
    const parts = [1, -1].flatMap((side) => {
      const slip: Vector3 = [stream.signed(offset), 0, stream.signed(offset)];
      const along = subtract(slip, scale(normal, dot(slip, normal)));
      const drop = isTall || isCovered ? 0 : stream.next() * offset * BLOCK_DROP;
      const planes = [
        ...target.planes.map((plane) => ({
          ...plane,
          distance:
            plane.distance + dot(plane.normal, along) - (plane.normal[1] > LEVEL_TOP ? drop : 0)
        })),
        { normal: scale(normal, side), distance: distance * side - gap / 2, isJoint: true }
      ];
      return fitted({ ...target, planes, shell: whole.planes, creaseReach: gap * SEAM_SHADE }) ?? [];
    });
    if (parts.length === 2) {
      blocks = [...blocks.filter((block) => block !== target), ...parts];
    }
  }
  return blocks.length === 1 ? blocks : blocks.map((block) => ({ ...block, detail: block.detail / blocks.length }));
}

function varied(size: Vector3, random: StoneRandom): Vector3 {
  return [
    size[0] * (1 + random.signed(VARIATION)),
    size[1] * (1 + random.signed(VARIATION)),
    size[2] * (1 + random.signed(VARIATION))
  ];
}

/** A straight body leans one way below the seam and the other way above it. */
function createBend(
  seamHeight: number,
  height: number,
  waist: number,
  kink: Vector3
): RockShape['bend'] {
  const soft = height * KINK_SOFTNESS;
  return (point, normal) => {
    const above = point[1] - seamHeight;
    const reach = Math.hypot(above, soft);
    const away = reach / height;
    const slope = above / reach / height;
    // The girth is smallest at the seam and grows towards both ends.
    const girth = 1 - waist * Math.max(0, 1 - away * 1.6);
    const girthSlope = away < 1 / 1.6 ? waist * 1.6 * slope : 0;
    const [x, , z] = point;
    const upward =
      normal[1] -
      ((girthSlope * x + kink[0] * slope * height) * normal[0] +
        (girthSlope * z + kink[2] * slope * height) * normal[2]) /
        girth;
    return {
      point: [x * girth + kink[0] * reach, point[1], z * girth + kink[2] * reach],
      normal: normalize([normal[0] / girth, upward, normal[2] / girth])
    };
  };
}

/** Compose a rock: a main body, its upper levels and side masses, split into blocks. */
export function composeRock(
  id: FacetedRockId,
  seed: number,
  controls: FacetedRockControls
): RockShape {
  const spec: FacetedRockSpec = FACETED_ROCK_CONFIG.rocks[id];
  const { controls: tuning, mesh } = FACETED_ROCK_CONFIG;
  const random = StoneRandom.fromSeed(seed + spec.seed * 7919).fork(id);
  const count = clamp(spec.planes + controls.extraPlanes, MINIMUM_PLANES, mesh.maxPlanes);
  const levels = Math.max(1, spec.levels + controls.extraLevels);
  const sides = Math.max(1, spec.masses + controls.extraMasses);
  const blocks = clamp(spec.blocks + controls.extraBlocks, 1, tuning.maxBlocks);
  const damage = Math.max(0, spec.damage + controls.extraDamage);
  const walkability = clamp(spec.walkability + controls.walkability, 0, 1);
  const base = varied(spec.size, random.fork('size'));
  const size: Vector3 = [base[0], base[1] * controls.heightScale, base[2] * controls.depthScale];
  const taper = spec.taper * controls.taperScale + (1 - controls.topScale) * 0.4;
  const lean = spec.lean * controls.leanScale;
  const finish = {
    bevel: spec.bevel * controls.bevelScale,
    curvature: spec.curvature * controls.curvatureScale,
    detail: 1
  };

  const result: Mass[] = [];
  const gap = tuning.blockGap * controls.blockGapScale;
  const offset = tuning.blockOffset * controls.blockOffsetScale;
  let centre: Vector3 = [0, size[1] * FOOT_DEPTH, 0];
  let levelSize = size;
  for (let level = 0; level < levels; level += 1) {
    const stream = random.fork(`level:${level}`);
    if (level > 0) {
      const shrink = stream.range(...tuning.levelShrink);
      const previous = levelSize;
      levelSize = [previous[0] * shrink, previous[1] * Math.sqrt(shrink), previous[2] * shrink];
      const room = 1 - shrink;
      const azimuth = stream.range(0, TWO_PI);
      centre = [
        centre[0] + Math.cos(azimuth) * previous[0] * room * 0.6,
        centre[1] + previous[1] * tuning.levelRise * controls.levelHeight,
        centre[2] + Math.sin(azimuth) * previous[2] * room * 0.6
      ];
    }
    const mass = buildMass(
      stream,
      count,
      damage,
      { centre, size: levelSize, yaw: level * 1.3, taper, lean, walkability, upright: spec.upright },
      controls,
      { ...finish, detail: level === 0 ? 1 : SIDE_DETAIL }
    );
    result.push(...splitMass(stream.fork('blocks'), mass, blocks, spec.upright, gap, offset));
  }

  for (let side = 1; side < sides; side += 1) {
    const stream = random.fork(`side:${side}`);
    const share = stream.range(...tuning.sideScale);
    const azimuth = side * GOLDEN_ANGLE + stream.signed(0.5);
    const sideSize: Vector3 = [size[0] * share, size[1] * share * stream.range(0.8, 1.25), size[2] * share];
    result.push(
      buildMass(
        stream,
        Math.max(MINIMUM_PLANES, count - 1),
        Math.min(1, damage),
        {
          centre: [
            Math.cos(azimuth) * size[0] * tuning.sideReach * stream.range(0.85, 1.15),
            sideSize[1] * FOOT_DEPTH,
            Math.sin(azimuth) * size[2] * tuning.sideReach * stream.range(0.85, 1.15)
          ],
          size: sideSize,
          yaw: stream.range(0, TWO_PI),
          taper,
          lean: 0,
          walkability,
          upright: spec.upright
        },
        controls,
        { ...finish, bevel: finish.bevel * 0.85, detail: SIDE_DETAIL }
      )
    );
  }

  const stance = random.fork('stance');
  const waist = clamp(spec.waist * controls.waistScale, -0.6, 0.6);
  const kink = spec.kink * controls.kinkScale;
  if (waist === 0 && kink === 0) {
    return { masses: result, bend: (point, normal) => ({ point, normal }) };
  }
  const seamHeight = size[1] * (FOOT_DEPTH + stance.range(-0.05, 0.25));
  const towards = stance.range(0, TWO_PI);
  return {
    masses: result,
    seamHeight,
    bend: createBend(seamHeight, size[1], waist, [Math.cos(towards) * kink, 0, Math.sin(towards) * kink])
  };
}
