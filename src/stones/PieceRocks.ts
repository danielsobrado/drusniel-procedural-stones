import { PIECE_CONFIG } from '../config/pieceConfig';
import type { CoreBody } from '../world/stones/formation/FormationMesh';
import { cladBody, prepareBodies } from '../world/stones/pieces/Cladding';
import { joinPieces, type LaidPiece } from '../world/stones/pieces/LaidBuilder';
import { standPiece, unevenScale, type Stance } from '../world/stones/pieces/LoosePieces';
import { dressLaid, type PieceLaying } from '../world/stones/pieces/PieceFormation';
import type { PieceSet } from '../world/stones/pieces/PieceGeometry';
import type { PieceShape } from '../world/stones/pieces/PieceShape';
import { shelfOf, type PieceShelf } from '../world/stones/pieces/PieceShelf';
import type { StoneMeshData } from '../world/stones/StoneGeometry';
import { hashStoneCell, StoneRandom } from '../world/stones/StoneRandom';
import { kitFor, piecesNeeded, type RockSource } from './RockSource';

const RADIANS = Math.PI / 180;
/** How freely a rock takes a piece of other proportions than its own. */
const WHIM = 0.5;
const YAW_JITTER = 0.3;
/** Size beyond which a rock is no finer than others, relative to that of the finest level. */
const LARGE = 1.25;
/** Seen size below which the level for far scenery will do, relative to that of the last near one. */
const FAR = 0.3;
/** Height of the widest part of a rock made of faces alone, as a share of its height. */
const WAIST = 0.32;

/** Kit and controls of the rock at a place. */
export function layingFor(source: RockSource, place: number): PieceLaying {
  const { cover, size, sink, boulders, loose, colour } = source;
  return { ...kitFor(source, place), cover, size, sink, boulders, loose, colour };
}

/** The supplied pieces of a source, or an error that names the ones that are missing. */
export function pieceShelfFor(source: RockSource, set: PieceSet = {}): PieceShelf {
  const shelf = shelfOf(set);
  const missing = shelf.missing(piecesNeeded(source));
  if (missing.length > 0) {
    throw new Error(
      `The recipe is built from detail pieces; supply the geometry of ${missing.map((key) => `"${key}"`).join(', ')} in the "pieces" option.`
    );
  }
  return shelf;
}

type Size = readonly [number, number, number];

/** Width, height above the ground and depth of a generated rock. */
function sizeOf({ positions }: StoneMeshData): Size {
  const low = [Infinity, Infinity];
  const high = [-Infinity, -Infinity];
  let top = 0;
  for (let at = 0; at < positions.length; at += 3) {
    [positions[at], positions[at + 2]].forEach((value, axis) => {
      low[axis] = Math.min(low[axis], value);
      high[axis] = Math.max(high[axis], value);
    });
    top = Math.max(top, positions[at + 1]);
  }
  return [high[0] - low[0], top, high[1] - low[1]];
}

/** The piece and quarter turn whose proportions suit a rock, with some whim. */
function fitPiece(shapes: readonly PieceShape[], size: Size, random: StoneRandom): { shape: PieceShape; stance: Omit<Stance, 'at'> } {
  const { stretch } = PIECE_CONFIG.laying.rock;
  const options = shapes.flatMap((shape) =>
    [0, 1, 2, 3].map((quarter) => {
      const [width, height, depth] = shape.size;
      const own: Size = quarter % 2 === 0 ? [width, height, depth] : [depth, height, width];
      const ratios = own.map((side, axis) => Math.log(size[axis] / side));
      const mean = ratios.reduce((sum, ratio) => sum + ratio, 0) / 3;
      const misfit = Math.hypot(...ratios.map((ratio) => ratio - mean));
      return { shape, quarter, ratios, mean, cost: misfit + random.next() * WHIM };
    })
  );
  const { shape, quarter, ratios, mean } = options.reduce((best, option) => (option.cost < best.cost ? option : best));
  const reach = Math.log(stretch);
  const [x, y, z] = ratios.map((ratio) => Math.exp(mean + Math.min(reach, Math.max(-reach, ratio - mean))));
  return {
    shape,
    stance: {
      scale: quarter % 2 === 0 ? [x, y, z] : [z, y, x],
      yaw: (quarter * Math.PI) / 2 + random.signed(YAW_JITTER),
      tilt: [0, 0]
    }
  };
}

/** Level of a piece that suits how large it stands in the scene. */
function levelFor(longest: number, detail: number): number {
  const { fineFrom, coarseBelow } = PIECE_CONFIG.laying.rock;
  // Large rocks get lighter from level to level too.
  const seen = Math.min(longest, fineFrom * LARGE) * detail;
  return seen >= fineFrom ? 0 : seen >= coarseBelow ? 1 : seen >= coarseBelow * FAR ? 2 : 3;
}

/** A rounded body for kits that only have faces, which need something to lie on. */
function roundBody([width, height, depth]: Size): CoreBody {
  const radii: Size = [width / 2, height * (1 - WAIST), depth / 2];
  const middle = height * WAIST;
  return {
    part: 'block',
    distant: false,
    bounds: { min: [-radii[0], middle - radii[1], -radii[2]], max: [radii[0], height, radii[2]] },
    distance: (x, y, z) => {
      const [u, v, w] = [x / radii[0], (y - middle) / radii[1], z / radii[2]];
      const share = Math.hypot(u, v, w);
      return share < 1e-3 ? -Math.min(...radii) : (share * (share - 1)) / Math.hypot(u / radii[0], v / radii[1], w / radii[2]);
    }
  };
}

/**
 * Build one rock from its kit in the place of a generated one: a piece of like
 * proportions, with smaller ones leaning on it. `scale` is the rock's size in its scene.
 */
export function rockFromPieces(
  shelf: PieceShelf, laying: PieceLaying, generated: StoneMeshData, { seed: rockSeed }: { readonly seed: number }, place: number, scale: number, detail: number
): StoneMeshData {
  const { rock, budget, boulder } = PIECE_CONFIG.laying;
  const seed = hashStoneCell(laying.seed, place, rockSeed) >>> 0;
  const random = StoneRandom.fromSeed(seed).fork('rock');
  const size = sizeOf(generated);
  const shapes = shelf.standing(laying.pieces, 'boulder');
  const laid: LaidPiece[] = [];
  if (shapes.length === 0) {
    const [prepared] = prepareBodies([roundBody(size)], rockSeed);
    laid.push(...cladBody(prepared, shelf.fronts(laying.pieces), [], {
      seed, cover: 1, size: laying.size, sink: laying.sink, budget: budget.boulder * detail, near: budget.boulder, kept: 1
    }));
  } else {
    const { shape, stance } = fitPiece(shapes, size, random);
    const deep = shape.size[1] * stance.scale[1] * rock.sink;
    laid.push(standPiece(shape, { ...stance, at: [0, -deep, 0] }, levelFor(Math.max(...size) * scale, detail)));
    const { from, count, size: share } = rock.companions;
    const wide = Math.max(size[0], size[2]);
    const wanted = wide * scale < from ? 0 : Math.round(count * laying.boulders);
    for (let index = 0; index < wanted; index += 1) {
      const stream = random.fork(`companion:${index}`);
      const longest = wide * stream.range(share[0], share[1]) * laying.size;
      const own = shapes[stream.integer(0, shapes.length - 1)];
      const angle = stream.range(0, Math.PI * 2);
      const uneven = unevenScale(stream, longest / Math.max(...own.size), boulder.stretch);
      laid.push(standPiece(own, {
        at: [Math.cos(angle) * size[0] * 0.42, -own.size[1] * uneven[1] * boulder.sink, Math.sin(angle) * size[2] * 0.42],
        scale: uneven,
        yaw: stream.range(0, Math.PI * 2),
        tilt: [stream.signed(boulder.tilt * RADIANS), stream.signed(boulder.tilt * RADIANS)]
      }, levelFor(longest * scale, detail)));
    }
  }
  const [mesh] = joinPieces(laid);
  const dressed = dressLaid(mesh, 'block', {
    index: { distance: () => Infinity }, seed: rockSeed, height: size[1], moss: PIECE_CONFIG.surface.moss
  }, laying.colour);
  return { ...dressed, metrics: { ...dressed.metrics, embed: generated.metrics.embed } };
}
