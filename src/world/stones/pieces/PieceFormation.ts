import type { FormationControls, FormationId } from '../../../config/formationConfig';
import { PIECE_CONFIG, type PieceRole } from '../../../config/pieceConfig';
import type { PathPlan } from '../../../settlement/PathSettings';
import { splitCreases } from '../formation/CreaseNormals';
import { dress, dressMantle, planFormationCore, type Formation, type FormationCore, type FormationPiece, type NearbyRock, type Surroundings } from '../formation/FormationMesh';
import { drape } from './Drape';
import { hashStoneCell } from '../StoneRandom';
import type { StoneMeshData } from '../StoneGeometry';
import { cladBody, levelsWithin, NEAR_LEVELS, prepareBodies, type PreparedBody } from './Cladding';
import { joinPieces, type LaidPiece } from './LaidBuilder';
import { layBoulders, layLoose, standPiece } from './LoosePieces';
import type { PieceShelf } from './PieceShelf';
import type { PieceShape } from './PieceShape';
import { intrudes, type LaidMesh, type ReservedSpace } from './PieceTypes';
import { raise } from '../../raise';

/** How the pieces of one rock are laid. */
export interface PieceLaying {
  readonly pieces: readonly string[];
  readonly seed: number;
  readonly cover: number;
  readonly size: number;
  readonly sink: number;
  readonly boulders: number;
  readonly loose: number;
  /** Share of the scans' own colour. */
  readonly colour: number;
}

/** A formation planned and measured, ready for any kit. */
export interface PreparedFormation {
  readonly core: FormationCore;
  readonly bodies: readonly PreparedBody[];
  readonly controls: FormationControls;
  readonly seed: number;
}

/** Patches of light and dark that a scan may add, relative to its mean. */
const GAIN = [0.55, 1.6] as const;
/** Size of the cells of snow on far scenery, relative to the near ones. */
const DISTANT_CELL = 2.5;
/** Power of the growth of a coarser core that snow and moss follow; rock would pierce larger cells. */
const MANTLE_GROWTH = 0.25;
const SMOOTH_CORE = Math.cos(Math.PI / 3);

/** Everything about a formation that no kit changes. */
export function prepareFormation(id: FormationId, seed: number, controls: FormationControls, loose = 1, bridge = 0, paths?: PathPlan): PreparedFormation {
  const core = planFormationCore(id, seed, { ...controls, rubble: controls.rubble * loose }, paths);
  return { core, bodies: prepareBodies(core.bodies, seed, bridge), controls, seed };
}

/** Give laid pieces their surface streams and the colours of their scans. */
export function dressLaid(mesh: LaidMesh, part: FormationPiece['part'], around: Surroundings, colour: number): StoneMeshData {
  // Up to the middle the scan adds its light and dark, then its hues; beyond it the photograph takes over.
  const pattern = Math.min(1, colour * 2);
  const { positions, normals, ridge, crease, colors, gains } = mesh;
  return {
    ...dress({ positions, normals, ridge, crease, indices: mesh.indices }, part, around),
    scanGains: gains.map((gain, at) => {
      const first = at - (at % 3);
      const light = gains[first] * 0.3 + gains[first + 1] * 0.59 + gains[first + 2] * 0.11;
      const mixed = 1 + (light + (gain - light) * pattern - 1) * pattern;
      return colour > 0.5 ? mixed : Math.min(GAIN[1], Math.max(GAIN[0], mixed));
    }),
    scanColors: colors,
    scanShare: Math.max(0, colour * 2 - 1)
  };
}

/** Pick levels for whole pieces within a number of triangles. */
export function standWithin(
  items: readonly { readonly shape: PieceShape; readonly stance: Parameters<typeof standPiece>[1]; readonly longest: number }[], budget: number
): LaidPiece[] {
  const levels = levelsWithin(
    items.map(({ shape, longest }) => ({ counts: shape.levels.map(({ length }) => length / 3), area: longest * longest })),
    budget
  );
  return items.map(({ shape, stance }, index) => standPiece(shape, stance, levels[index]));
}

/** As many of the largest stones as a number of triangles allows in a level, in their own order. */
function largest<Item extends { readonly shape: PieceShape; readonly longest: number }>(items: readonly Item[], budget: number, level: number): Item[] {
  let left = budget;
  const kept = new Set(
    [...items].sort((a, b) => b.longest - a.longest).filter(({ shape: { levels } }) => {
      left -= levels[Math.min(level, levels.length - 1)].length / 3;
      return left >= 0;
    })
  );
  return items.filter((item) => kept.has(item));
}

/** Clad a planned formation with the pieces that each of its rocks asks for. */
export function buildPieceFormation(
  { core, bodies, controls, seed }: PreparedFormation,
  shelf: PieceShelf,
  layingOf: (place: number) => PieceLaying,
  detail: number,
  kept?: ReservedSpace
): Formation {
  const { trails } = core;
  const reserved: ReservedSpace | undefined =
    trails === undefined ? kept : (x, y, z) => Math.min(trails.reserved(x, y, z), kept?.(x, y, z) ?? Infinity);
  const { budget, distantShare, densest, far } = PIECE_CONFIG.laying;
  /** What a coarser level may spend, and how much larger the cells of its core and mantles are. */
  const spent = raise(detail, far.thrift);
  const growth = Math.min(far.mostGrowth, Math.max(1, raise(spent, -0.5)));
  const near = bodies.filter(({ body }) => !body.distant);
  const height = Math.max(1, ...near.map((body) => body.height));
  const weights = bodies.map(({ area, body }) => area * (body.distant ? distantShare : 1));
  const whole = weights.reduce((sum, weight) => sum + weight, 0) || 1;
  const placeOf = (x: number, y: number, z: number): { place: number; away: number } =>
    bodies.reduce(
      (best, { surface, body }, place) => {
        const away = body.distant ? Infinity : surface.distance(x, y, z);
        const { min, max } = body.bounds;
        const apart = Math.hypot(Math.max(0, min[0] - x, x - max[0]), Math.max(0, min[2] - z, z - max[2]));
        return away + apart < best.away ? { place, away: away + apart } : best;
      },
      { place: 0, away: Infinity }
    );
  const lying = core.loose.map((spot, index) => ({ spot, index, ...placeOf(spot.x, spot.y + spot.size, spot.z) }));

  const pieces = bodies.flatMap((prepared, place): FormationPiece[] => {
    const { body, surface, around } = prepared;
    const laying = layingOf(place);
    const { size, colour } = laying;
    const own = hashStoneCell(laying.seed, place, seed) >>> 0;
    const share = weights[place] / whole;
    const allowed = (role: PieceRole): number => budget[role] * spent * share;
    const stones = shelf.standing(laying.pieces, 'boulder');
    const boulders = body.distant ? [] : layBoulders(prepared, stones, own, laying.boulders, size);
    const mine = lying.filter((item) => item.place === place);
    const loose = layLoose(mine, shelf.standing(laying.pieces, 'loose'), own, size);
    const index: NearbyRock = {
      distance: (x, y, z) => Math.min(surface.distance(x, y, z), around(x, y, z))
    };
    const surroundings: Surroundings = {
      index, seed, height, wind: core.wind, bedTint: controls.bedTint, moss: controls.moss
    };
    const part = body.part === 'prism' ? 'block' : body.part;
    const faces = cladBody(prepared, shelf.fronts(laying.pieces), stones, {
      seed: own, cover: laying.cover, size, sink: laying.sink,
      budget: spent < 1 ? Math.min(allowed('face'), prepared.area * densest * spent) : allowed('face'),
      near: budget.face * share, kept: 1 - far.bare * Math.max(0, 1 - detail) ** 2, reserved
    });
    const hidden = splitCreases(prepared.core(growth), SMOOTH_CORE);
    const clear = (laid: readonly LaidPiece[]): readonly LaidPiece[] =>
      reserved === undefined ? laid : laid.filter(({ positions }) => !intrudes(positions, reserved));
    const finish = (laid: readonly LaidPiece[], as: FormationPiece['part'], settings: Surroundings): FormationPiece[] =>
      joinPieces(laid).map((mesh) => ({ part: as, place, mesh: dressLaid(mesh, as, settings, colour) }));
    const mantles = (rocks: readonly FormationPiece[]): FormationPiece[] =>
      (['moss', 'snow'] as const).flatMap((kind) => {
        const layer = drape(
          kind, rocks.map(({ mesh }) => mesh), (x, y, z) => around(x, y, z) < 0, controls, seed + place, raise(growth, MANTLE_GROWTH) * (body.distant ? DISTANT_CELL : 1)
        );
        return layer === undefined ? [] : [{ part: 'block' as const, place, mesh: dressMantle(kind, layer, { index, seed, height }) }];
      });
    const scree = (budget.loose * mine.length) / Math.max(1, lying.length);
    // Every level draws from the stones of the nearest one, so that none appears from afar.
    const standing = (items: ReturnType<typeof layLoose>, whole: number): readonly LaidPiece[] =>
      clear(standWithin(largest(largest(items, whole, NEAR_LEVELS - 1), whole * spent, NEAR_LEVELS), whole * spent));
    const rocks = [
      ...(hidden.indices.length > 0 ? [{ part, place, mesh: dress(hidden, part, surroundings) }] : []),
      ...finish(
        [
          ...faces,
          ...standing(boulders, budget.boulder * share)
        ],
        part,
        surroundings
      ),
      ...finish(standing(loose, scree), 'rubble', { ...surroundings, wind: undefined })
    ];
    return [...rocks, ...mantles(rocks)];
  });
  const nearest: NearbyRock = {
    distance: (x, y, z) => bodies.reduce((least, { surface }) => Math.min(least, surface.distance(x, y, z)), Infinity)
  };
  return {
    pieces: [...pieces, ...(trails?.pieces({ index: nearest, seed, height, moss: 0 }, detail) ?? [])],
    stand: core.stand,
    height,
    trails: trails?.plan,
    radius: Math.max(1, ...pieces.filter(({ place = 0 }) => !bodies[place].body.distant).map(({ mesh }) => mesh.metrics.footprintRadius))
  };
}
