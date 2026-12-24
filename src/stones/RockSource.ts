import { LAB_CONFIG } from '../config/labConfig';
import { isPieceKey, PIECE_CONFIG } from '../config/pieceConfig';

/** What rocks are made of: the generators alone, or detail pieces laid over their shapes. */
export const SOURCE_KINDS = ['procedural', 'pieces'] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

/** Whether one kit builds the whole scene or each rock may have its own. */
export const PIECE_SCOPES = ['scene', 'rock'] as const;
export type PieceScope = (typeof PIECE_SCOPES)[number];

/** The kit of one rock. */
export interface RockKit {
  readonly pieces: readonly string[];
  /** Deals the pieces out again. */
  readonly seed: number;
}

export interface PieceControls {
  readonly seed: number;
  /** Share of the steep rock that faces clad. */
  readonly cover: number;
  /** Size of the pieces relative to life. */
  readonly size: number;
  /** How deep pieces sit in the rock. */
  readonly sink: number;
  /** Joints of a formation narrower than this many metres are clad as if they were closed. */
  readonly bridge: number;
  readonly boulders: number;
  readonly loose: number;
  /** Share of the pieces' own colour over the palette. */
  readonly colour: number;
}

export interface RockSource extends PieceControls {
  readonly kind: SourceKind;
  readonly scope: PieceScope;
  /** Pieces for every rock without a kit of its own; empty leaves the choice to the preset. */
  readonly pieces: readonly string[];
  /** Kits by the place of a rock in its scene, read in the `rock` scope. */
  readonly rocks: Readonly<Record<string, RockKit>>;
}

const CONTROLS = Object.keys(LAB_CONFIG.pieces) as (keyof PieceControls)[];
const MOST_ROCKS = 400;

function fieldsOf(value: unknown): Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}

function piecesOf(value: unknown): string[] {
  return Array.isArray(value) ? [...new Set(value.filter(isPieceKey))] : [];
}

function numberOf(value: unknown, key: keyof PieceControls): number {
  const { min, max, default: fallback } = LAB_CONFIG.pieces[key];
  const wanted = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  return Math.min(max, Math.max(min, wanted));
}

function oneOf<T extends string>(value: unknown, options: readonly T[]): T {
  return options.includes(value as T) ? (value as T) : options[0];
}

/** Coerce JSON into a valid source; anything missing is procedural and by the scene. */
export function normalizeRockSource(raw: unknown): RockSource {
  const source = fieldsOf(raw);
  const controls = Object.fromEntries(CONTROLS.map((key) => [key, numberOf(source[key], key)])) as unknown as PieceControls;
  return {
    ...controls,
    kind: oneOf(source.kind, SOURCE_KINDS),
    scope: oneOf(source.scope, PIECE_SCOPES),
    pieces: piecesOf(source.pieces),
    rocks: Object.fromEntries(
      Object.entries(fieldsOf(source.rocks))
        .filter(([place]) => /^\d+$/.test(place))
        .slice(0, MOST_ROCKS)
        .map(([place, kit]) => {
          const { pieces, seed } = fieldsOf(kit);
          return [place, { pieces: piecesOf(pieces), seed: Math.trunc(numberOf(seed, 'seed')) }];
        })
    )
  };
}

/** The pieces one rock of a scene is built from, and the seed that deals them. */
export function kitFor(source: RockSource, place: number): RockKit {
  const own = source.scope === 'rock' ? source.rocks[place] : undefined;
  const shared = source.pieces.length > 0 ? source.pieces : PIECE_CONFIG.defaultKit;
  return {
    pieces: own !== undefined && own.pieces.length > 0 ? own.pieces : shared,
    seed: own?.seed ?? source.seed
  };
}

/** Every piece a source can ask for, so that a host knows what to load. */
export function piecesNeeded(source: RockSource): string[] {
  if (source.kind === 'procedural') {
    return [];
  }
  const own = source.scope === 'rock' ? Object.values(source.rocks).flatMap(({ pieces }) => pieces) : [];
  return [...new Set([...(source.pieces.length > 0 ? source.pieces : PIECE_CONFIG.defaultKit), ...own])];
}
