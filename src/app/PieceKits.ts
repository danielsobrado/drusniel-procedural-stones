import { PIECE_CONFIG } from '../config/pieceConfig';
import { kitFor, type RockKit, type RockSource } from '../stones/RockSource';
import { startingPoint } from './PresetDraft';
import type { ProjectState } from './ProjectState';

/** Whose kit is edited: one rock by its place in the scene, or null for the whole scene. */
export type KitOwner = number | null;

const sameSet = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((key) => b.includes(key));

/** The pieces and seed an owner ends up with, wherever they were chosen. */
export function kitOf(source: RockSource, owner: KitOwner): RockKit {
  return owner === null
    ? kitFor({ ...source, scope: 'scene' }, 0)
    : kitFor({ ...source, scope: 'rock' }, owner);
}

/** The pieces chosen for this owner itself; empty while it follows the preset or the scene. */
export function chosenPieces(source: RockSource, owner: KitOwner): readonly string[] {
  return owner === null ? source.pieces : (source.rocks[owner]?.pieces ?? []);
}

export function hasOwnKit({ scope, rocks }: RockSource, place: number): boolean {
  return scope === 'rock' && Object.hasOwn(rocks, place);
}

/** Whether the scene is built from the kit its preset comes with. */
export function isPresetKit(state: ProjectState): boolean {
  return sameSet(kitOf(state.source, null).pieces, kitOf(startingPoint(state).source, null).pieces);
}

function setRock({ source }: ProjectState, place: number, kit: RockKit): void {
  const rocks: Record<string, RockKit> = { ...source.rocks, [place]: kit };
  if (kit.pieces.length === 0 && kit.seed === source.seed) {
    delete rocks[place];
  }
  source.rocks = rocks;
}

/** Choose an owner's pieces. An empty or unchanged choice follows the preset or the scene again. */
export function choosePieces(draft: ProjectState, owner: KitOwner, wanted: readonly string[]): void {
  const pieces = Object.keys(PIECE_CONFIG.pieces).filter((key) => wanted.includes(key));
  const { source } = draft;
  if (owner !== null) {
    const follows = sameSet(pieces, kitOf(source, null).pieces);
    setRock(draft, owner, { pieces: follows ? [] : pieces, seed: kitOf(source, owner).seed });
    return;
  }
  const preset = startingPoint(draft).source;
  const follows = pieces.length === 0 || sameSet(pieces, kitOf(preset, null).pieces);
  source.pieces = follows ? [...preset.pieces] : pieces;
}

/** Deal an owner's pieces out by another seed. */
export function dealPieces(draft: ProjectState, owner: KitOwner, seed: number): void {
  if (owner === null) {
    draft.source.seed = seed;
  } else {
    setRock(draft, owner, { pieces: chosenPieces(draft.source, owner), seed });
  }
}

/** Let a rock follow the scene again, in its pieces and in how they are dealt. */
export function followScene(draft: ProjectState, place: number): void {
  dealPieces(draft, place, draft.source.seed);
  choosePieces(draft, place, []);
}

/** The kit after one piece is taken in or left out. */
export function withPieceToggled(source: RockSource, owner: KitOwner, piece: string): string[] {
  const { pieces } = kitOf(source, owner);
  return pieces.includes(piece) ? pieces.filter((key) => key !== piece) : [...pieces, piece];
}

/** Whether rocks on stage can be picked one by one. */
export function canPickRocks({ mode, sculpt, source }: ProjectState): boolean {
  return (
    source.kind === 'pieces' &&
    source.scope === 'rock' &&
    (mode === 'cluster' || (mode === 'single' && !sculpt.active))
  );
}
