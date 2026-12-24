import { PIECE_CONFIG, type PieceRole } from '../../../config/pieceConfig';
import type { PieceSet } from './PieceGeometry';
import { frontOf, shapePiece, type PieceFront, type PieceShape } from './PieceShape';

/** Roles that stand in for one another, best first; faces are open at the back and only clad. */
const STANDING: Readonly<Record<'boulder' | 'loose', readonly PieceRole[]>> = {
  boulder: ['boulder', 'loose'],
  loose: ['loose', 'boulder']
};

/** Measures the pieces a host has supplied, each once and only when a rock asks for it. */
export class PieceShelf {
  private readonly shapes = new Map<string, PieceShape>();
  private readonly measured = new Map<string, PieceFront>();

  public constructor(private readonly set: PieceSet) {}

  /** Keys that the host has not supplied. */
  public missing(keys: readonly string[]): string[] {
    return keys.filter((key) => this.set[key] === undefined);
  }

  public standing(keys: readonly string[], role: keyof typeof STANDING): PieceShape[] {
    for (const wanted of STANDING[role]) {
      const found = keys.filter((key) => PIECE_CONFIG.pieces[key].role === wanted);
      if (found.length > 0) {
        return found.map((key) => this.shape(key));
      }
    }
    return [];
  }

  /** Pieces that clad rock: the faces of a kit, or the fronts of whatever it has. */
  public fronts(keys: readonly string[]): PieceFront[] {
    const faces = keys.filter((key) => PIECE_CONFIG.pieces[key].role === 'face');
    return (faces.length > 0 ? faces : keys).map((key) => {
      let front = this.measured.get(key);
      if (front === undefined) {
        front = frontOf(this.shape(key));
        this.measured.set(key, front);
      }
      return front;
    });
  }

  private shape(key: string): PieceShape {
    let shape = this.shapes.get(key);
    if (shape === undefined) {
      shape = shapePiece(key, this.set[key]);
      this.shapes.set(key, shape);
    }
    return shape;
  }
}

const shelves = new WeakMap<PieceSet, PieceShelf>();

/** The shelf of a set; scenes that share a set share its measurements. */
export function shelfOf(set: PieceSet): PieceShelf {
  let shelf = shelves.get(set);
  if (shelf === undefined) {
    shelf = new PieceShelf(set);
    shelves.set(set, shelf);
  }
  return shelf;
}
