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

interface PieceConfig {
  readonly directory: string;
  readonly defaultKit: readonly string[];
  readonly kinds: Readonly<Record<PieceKind, string>>;
  readonly roles: Readonly<Record<PieceRole, string>>;
  readonly pieces: Readonly<Record<string, DetailPiece>>;
}

export const PIECE_CONFIG = data as unknown as PieceConfig;

export function isPieceKey(value: unknown): value is string {
  return typeof value === 'string' && Object.hasOwn(PIECE_CONFIG.pieces, value);
}
