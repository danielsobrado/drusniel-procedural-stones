import type { ProjectState } from '../app/ProjectState';
import { PIECE_CONFIG } from '../config/pieceConfig';
import { decodePiece, type PieceGeometry, type PieceSet } from '../world/stones/pieces/PieceGeometry';
import { piecesNeeded } from './RockSource';

const loading = new Map<string, Promise<PieceGeometry>>();
const ready = new Map<string, PieceGeometry>();
let latest: { readonly key: string; readonly set: PieceSet } | undefined;

async function fetchPiece(key: string): Promise<PieceGeometry> {
  const { directory, pieces } = PIECE_CONFIG;
  const { file, label } = pieces[key];
  let reason: string;
  try {
    const response = await fetch(`${directory}/${file}.glb`);
    if (response.ok) {
      const piece = decodePiece(await response.arrayBuffer());
      ready.set(key, piece);
      return piece;
    }
    reason = `the server answered ${response.status}`;
  } catch (error) {
    reason = error instanceof Error ? error.message : String(error);
  }
  throw new Error(`The detail piece "${label}" could not be loaded: ${reason}`);
}

function loadPiece(key: string): Promise<PieceGeometry> {
  let piece = loading.get(key);
  if (piece === undefined) {
    piece = fetchPiece(key);
    loading.set(key, piece);
    // A later try starts again.
    piece.catch(() => loading.delete(key));
  }
  return piece;
}

/** Load pieces once; scenes that share a piece share its geometry. */
export async function loadPieces(keys: readonly string[]): Promise<void> {
  await Promise.all(keys.map(loadPiece));
}

/** The named pieces, or nothing while any of them is still missing. */
export function readyPieces(keys: readonly string[]): PieceSet | undefined {
  const found = keys.map((key) => [key, ready.get(key)] as const);
  if (found.some(([, piece]) => piece === undefined)) {
    return undefined;
  }
  // The same choice keeps the same set, so that its measurements last.
  const key = [...keys].sort().join();
  if (latest?.key !== key) {
    latest = { key, set: Object.fromEntries(found) as PieceSet };
  }
  return latest.set;
}

/** The detail pieces a project is built from; a rock made from an outside model leaves its source aside. */
export function piecesOf({ mode, modelKey, source }: ProjectState): readonly string[] {
  return mode === 'single' && modelKey !== null ? [] : piecesNeeded(source);
}
