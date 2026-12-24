import type { IndexedPositions } from '../world/stones/MeshSignals';
import type { PieceSet } from '../world/stones/pieces/PieceGeometry';
import type { RockRecipe } from './RockRecipe';
import type { RockScene } from './rockScene';

export interface RockRequest {
  readonly id: number;
  readonly recipe: RockRecipe;
  readonly details: readonly number[];
  readonly model?: IndexedPositions;
  readonly pieces?: PieceSet;
}

export type RockReply =
  | { readonly id: number; readonly scenes: RockScene[] }
  | { readonly id: number; readonly error: string };
