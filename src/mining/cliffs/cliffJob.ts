import { registerMaterial, type OwnMaterial } from '../../config/materialConfig';
import type { Strike } from '../MiningTypes';
import { MinedFormation, type CliffPiece, type FormationBiteResult, type FormationChange, type FormationDamage, type FormationSource } from './MinedFormation';

/** What it takes to mine a formation: what it was planned from, what it is made of, and its meshes. */
export interface CliffSpec {
  readonly source: FormationSource;
  readonly material: string;
  readonly own?: OwnMaterial;
  readonly pieces: readonly CliffPiece[];
  readonly damage?: FormationDamage;
}

/** Mining of one formation goes on in the worker from request to request, as `cliff` names it. */
export type CliffRequest = { readonly id: number; readonly cliff: number } & (
  | { readonly open: CliffSpec }
  | { readonly strike: Strike; readonly free: boolean }
  | { readonly close: true }
);

export interface CliffAnswer {
  /** After opening: what the damage given has changed. */
  readonly change?: FormationChange;
  readonly result?: FormationBiteResult;
}

export type CliffReply = { readonly id: number; readonly cliff: CliffAnswer } | { readonly id: number; readonly error: string };

/** Formations being mined on this thread. */
export class CliffDesk {
  private readonly open = new Map<number, MinedFormation>();

  public answer(request: CliffRequest): CliffAnswer {
    if ('open' in request) {
      const { source, material, own, pieces, damage } = request.open;
      if (own !== undefined) {
        registerMaterial(own);
      }
      const mined = new MinedFormation(source, material, pieces);
      this.open.set(request.cliff, mined);
      const change = damage === undefined ? undefined : mined.replay(damage);
      mined.prepare();
      return { change };
    }
    if ('close' in request) {
      this.open.delete(request.cliff);
      return {};
    }
    const mined = this.open.get(request.cliff);
    if (mined === undefined) {
      throw new Error('This formation is not open for mining.');
    }
    return { result: mined.bite(request.strike, request.free) };
  }
}
