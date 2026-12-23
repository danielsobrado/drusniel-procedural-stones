import {
  FACETED_ROCK_CONFIG,
  type FacetedRockId,
  type FacetedRockSpec
} from '../../../config/facetedRockConfig';
import { StoneRandom } from '../StoneRandom';
import { bevelPlanes, cutBody, normalize, type CutPlane, type Vector3 } from './ConvexCut';

const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
const TWO_PI = Math.PI * 2;
const MINIMUM_PLANES = 5;
const FOOT_DEPTH = 0.5;
const TOP_HEIGHT = 0.88;
const FLAT_TOP_HEIGHT = 0.72;
const VARIATION = 0.12;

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
  walkability: 0
};

/** One convex part of a rock, in body space with bevels included. */
export interface Mass {
  readonly planes: readonly CutPlane[];
}

interface MassFrame {
  readonly centre: Vector3;
  readonly size: Vector3;
  readonly yaw: number;
  readonly taper: number;
  readonly lean: number;
  readonly walkability: number;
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
    const elevation = clamp(share ** 1.5 * 1.3 - 0.42 + stream.signed(0.22 * spread), -0.5, 0.86);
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

/** Place unit planes into body space. */
function buildMass(
  random: StoneRandom,
  count: number,
  bevel: number,
  frame: MassFrame,
  controls: FacetedRockControls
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
          distance / length + normal[0] * centre[0] + normal[1] * centre[1] + normal[2] * centre[2],
        bevel: false
      };
    }
  );
  const foot: CutPlane = { normal: [0, -1, 0], distance: size[1] * FOOT_DEPTH - centre[1], bevel: false };
  const body = [...planes, foot];
  return { planes: bevel > 0 ? [...body, ...bevelPlanes(body, cutBody(body), bevel)] : body };
}

function varied(size: Vector3, random: StoneRandom): Vector3 {
  return [
    size[0] * (1 + random.signed(VARIATION)),
    size[1] * (1 + random.signed(VARIATION)),
    size[2] * (1 + random.signed(VARIATION))
  ];
}

/** Compose the masses of a rock: a main body, its upper levels and its side masses. */
export function composeMasses(
  id: FacetedRockId,
  seed: number,
  controls: FacetedRockControls
): Mass[] {
  const spec: FacetedRockSpec = FACETED_ROCK_CONFIG.rocks[id];
  const { controls: tuning, mesh } = FACETED_ROCK_CONFIG;
  const random = StoneRandom.fromSeed(seed + spec.seed * 7919).fork(id);
  const count = clamp(spec.planes + controls.extraPlanes, MINIMUM_PLANES, mesh.maxPlanes);
  const levels = Math.max(1, spec.levels + controls.extraLevels);
  const masses = Math.max(1, spec.masses + controls.extraMasses);
  const walkability = clamp(spec.walkability + controls.walkability, 0, 1);
  const base = varied(spec.size, random.fork('size'));
  const size: Vector3 = [base[0], base[1] * controls.heightScale, base[2] * controls.depthScale];
  const bevel = spec.bevel * controls.bevelScale;
  const taper = spec.taper * controls.taperScale + (1 - controls.topScale) * 0.4;
  const lean = spec.lean * controls.leanScale;

  const result: Mass[] = [];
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
    result.push(
      buildMass(stream, count, bevel, {
        centre,
        size: levelSize,
        yaw: level * 1.3,
        taper,
        lean,
        walkability
      }, controls)
    );
  }

  for (let side = 1; side < masses; side += 1) {
    const stream = random.fork(`side:${side}`);
    const share = stream.range(...tuning.sideScale);
    const azimuth = side * GOLDEN_ANGLE + stream.signed(0.5);
    const sideSize: Vector3 = [size[0] * share, size[1] * share * stream.range(0.8, 1.25), size[2] * share];
    result.push(
      buildMass(stream, Math.max(MINIMUM_PLANES, count - 2), bevel * 0.85, {
        centre: [
          Math.cos(azimuth) * size[0] * tuning.sideReach * stream.range(0.85, 1.15),
          sideSize[1] * FOOT_DEPTH,
          Math.sin(azimuth) * size[2] * tuning.sideReach * stream.range(0.85, 1.15)
        ],
        size: sideSize,
        yaw: stream.range(0, TWO_PI),
        taper,
        lean: 0,
        walkability
      }, controls)
    );
  }
  return result;
}
