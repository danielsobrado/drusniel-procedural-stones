import data from './pieces.generated.json';

export const PIECE_ROLES = ['face', 'boulder', 'loose'] as const;
export type PieceRole = (typeof PIECE_ROLES)[number];
export type PieceKind = 'scan' | 'sculpt';

/** A scanned or sculpted piece that rocks can be built from. */
export interface DetailPiece {
  readonly label: string;
  readonly file: string;
  readonly kind: PieceKind;
  readonly role: PieceRole;
  /** Longest side in metres. */
  readonly size: number;
  /** Key of the work in credits.yaml, where its licence asks for one. */
  readonly credit?: string;
}

type Range = readonly [number, number];

/** How pieces are laid over rock; config/pieces.yaml explains the fields. */
export interface LayingConfig {
  readonly pitch: number;
  readonly inset: number;
  readonly floor: number;
  readonly budget: Readonly<Record<PieceRole, number>>;
  readonly distantShare: number;
  readonly densest: number;
  readonly far: { readonly thrift: number; readonly mostGrowth: number; readonly bare: number };
  readonly face: {
    readonly around: number;
    readonly least: number;
    readonly stretch: number;
    readonly vary: Range;
    readonly tilt: number;
    readonly relief: number;
    readonly mostRelief: number;
    readonly leastRelief: number;
    readonly topRelief: number;
    readonly thinnest: number;
    readonly wrap: number;
    readonly border: number;
    readonly distantSize: number;
    readonly window: number;
    readonly room: number;
  };
  readonly boulder: {
    readonly foot: number;
    readonly ledge: number;
    readonly size: Range;
    readonly most: number;
    readonly sink: number;
    readonly tilt: number;
    readonly stretch: number;
  };
  readonly loose: {
    readonly size: Range;
    readonly fade: number;
    readonly sink: number;
    readonly tilt: number;
    readonly fineFrom: number;
  };
  readonly drape: { readonly reach: number; readonly area: number };
  readonly rock: {
    readonly stretch: number;
    readonly companions: { readonly from: number; readonly count: number; readonly size: Range };
    readonly sink: number;
    readonly fineFrom: number;
    readonly coarseBelow: number;
  };
}

interface PieceConfig {
  readonly directory: string;
  readonly defaultKit: readonly string[];
  readonly kinds: Readonly<Record<PieceKind, string>>;
  readonly roles: Readonly<Record<PieceRole, string>>;
  readonly pieces: Readonly<Record<string, DetailPiece>>;
  readonly surface: {
    readonly curvature: { readonly creaseStart: number; readonly creaseEnd: number; readonly ridgeStart: number; readonly ridgeEnd: number };
    readonly moss: number;
  };
  readonly laying: LayingConfig;
}

export const PIECE_CONFIG = data as unknown as PieceConfig;

export function isPieceKey(value: unknown): value is string {
  return typeof value === 'string' && Object.hasOwn(PIECE_CONFIG.pieces, value);
}
