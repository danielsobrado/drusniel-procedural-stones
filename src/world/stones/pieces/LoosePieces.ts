import { PIECE_CONFIG } from '../../../config/pieceConfig';
import type { LooseSpot } from '../formation/FormationMesh';
import { StoneRandom } from '../StoneRandom';
import type { PreparedBody } from './Cladding';
import type { LaidPiece } from './LaidBuilder';
import { finestNormals, type PieceShape } from './PieceShape';
import type { Point } from './PieceTypes';
import { raise } from '../../raise';

const RADIANS = Math.PI / 180;
const SAMPLED_FOOT = 0.6;
const LEDGE_SLOPE = 0.85;
const STEEP = 0.6;
/** Samples of a prepared body per square metre. */
const SAMPLES = 9;

export interface Stance {
  /** Where the middle of the foot goes. */
  readonly at: Point;
  readonly scale: Point;
  readonly yaw: number;
  /** Leaning towards x and z, in radians. */
  readonly tilt: readonly [number, number];
}

/** Put a piece down as it is, without bending it. */
export function standPiece(shape: PieceShape, { at, scale, yaw, tilt: [tiltX, tiltZ] }: Stance, level: number): LaidPiece {
  const [cosYaw, sinYaw] = [Math.cos(yaw), Math.sin(yaw)];
  const [cosX, sinX, cosZ, sinZ] = [Math.cos(tiltX), Math.sin(tiltX), Math.cos(tiltZ), Math.sin(tiltZ)];
  const positions = new Float32Array(shape.positions.length);
  for (let index = 0; index < positions.length; index += 3) {
    const x = shape.positions[index] * scale[0];
    const y = shape.positions[index + 1] * scale[1];
    const z = shape.positions[index + 2] * scale[2];
    const turnedX = x * cosYaw + z * sinYaw;
    const turnedZ = z * cosYaw - x * sinYaw;
    const leanX = turnedX * cosX + y * sinX;
    const high = y * cosX - turnedX * sinX;
    positions[index] = at[0] + leanX;
    positions[index + 1] = at[1] + high * cosZ - turnedZ * sinZ;
    positions[index + 2] = at[2] + turnedZ * cosZ + high * sinZ;
  }
  return {
    shape,
    positions,
    normals: finestNormals(positions, shape.levels),
    indices: [...shape.levels[Math.min(level, shape.levels.length - 1)]]
  };
}

/** Uneven scale that keeps a piece recognisable. */
export function unevenScale(random: StoneRandom, scale: number, stretch: number): Point {
  const vary = (): number => scale * raise(stretch, random.signed(0.5));
  return [vary(), vary(), vary()];
}

function pickFrom<T>(random: StoneRandom, options: readonly T[], last: T | undefined): T {
  const free = options.length > 1 ? options.filter((option) => option !== last) : options;
  return free[random.integer(0, free.length - 1)];
}

/** Boulders at the foot of a body and on its ledges. */
export function layBoulders(
  { spots, height, surface, around }: PreparedBody, shapes: readonly PieceShape[], seed: number, amount: number, size: number
): { shape: PieceShape; stance: Stance; longest: number }[] {
  const { boulder } = PIECE_CONFIG.laying;
  if (shapes.length === 0 || amount <= 0) {
    return [];
  }
  const random = StoneRandom.fromSeed(seed).fork('boulders');
  const foot = spots.filter(({ point, normal }) => point[1] < SAMPLED_FOOT && normal[1] < STEEP);
  const ledges = spots.filter(({ point, normal }) => point[1] > SAMPLED_FOOT && normal[1] > LEDGE_SLOPE);
  const groups = [
    { from: foot, count: (amount * foot.length) / SAMPLES / SAMPLED_FOOT / boulder.foot, grow: 1 },
    { from: ledges, count: (amount * ledges.length) / SAMPLES / boulder.ledge, grow: 0.6 }
  ];
  let last: PieceShape | undefined;
  return groups.flatMap(({ from, count, grow }, group) =>
    Array.from({ length: from.length === 0 ? 0 : Math.round(count) }, (_, index) => {
      const stream = random.fork(`${group}:${index}`);
      const { point, normal } = from[stream.integer(0, from.length - 1)];
      const shape = pickFrom(stream, shapes, last);
      last = shape;
      const wanted = boulder.size[0] + (boulder.size[1] - boulder.size[0]) * raise(stream.next(), 1.7);
      const longest = Math.min(wanted, height * boulder.most) * size * grow;
      const ground = group === 0 ? 0 : point[1];
      const out = group === 0 ? longest * 0.25 : 0;
      const at: Point = [point[0] + normal[0] * out, 0, point[2] + normal[2] * out];
      const clear = Math.min(around(at[0], ground + longest * 0.5, at[2]), surface.distance(at[0], ground + longest, at[2]));
      if (clear < -longest * 0.3) {
        return undefined;
      }
      const scale = unevenScale(stream, longest / Math.max(...shape.size), boulder.stretch);
      return {
        shape,
        longest,
        stance: {
          at: [at[0], ground - shape.size[1] * scale[1] * boulder.sink, at[2]] as Point,
          scale,
          yaw: stream.range(0, Math.PI * 2),
          tilt: [stream.signed(boulder.tilt * RADIANS), stream.signed(boulder.tilt * RADIANS)] as const
        }
      };
    }).filter((item) => item !== undefined)
  );
}

/** Loose rock on the spots a plan gives it, smaller the farther it lies from the rock. */
export function layLoose(
  spots: readonly { readonly spot: LooseSpot; readonly index: number; readonly away: number }[],
  shapes: readonly PieceShape[], seed: number, size: number
): { shape: PieceShape; stance: Stance; longest: number }[] {
  const { loose } = PIECE_CONFIG.laying;
  if (shapes.length === 0) {
    return [];
  }
  const random = StoneRandom.fromSeed(seed).fork('loose');
  return spots.map(({ spot, index, away }) => {
    const stream = random.fork(`stone:${index}`);
    const shape = shapes[stream.integer(0, shapes.length - 1)];
    const share = Math.min(1, Math.max(0, away) / loose.fade);
    const longest = spot.size * (loose.size[0] + (loose.size[1] - loose.size[0]) * share) * size;
    const scale = unevenScale(stream, longest / Math.max(...shape.size), PIECE_CONFIG.laying.boulder.stretch);
    return {
      shape,
      longest,
      stance: {
        at: [spot.x, spot.y - shape.size[1] * scale[1] * loose.sink, spot.z],
        scale,
        yaw: stream.range(0, Math.PI * 2),
        tilt: [stream.signed(loose.tilt * RADIANS), stream.signed(loose.tilt * RADIANS)]
      }
    };
  });
}
