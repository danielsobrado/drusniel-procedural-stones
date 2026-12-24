import { chosenPieces, hasOwnKit, isPresetKit, kitOf, type KitOwner } from '../app/PieceKits';
import type { ProjectState } from '../app/ProjectState';
import { PIECE_CONFIG, PIECE_ROLES } from '../config/pieceConfig';
import { escapeHtml } from '../utils/html';
import { creditLines, pieceCredits } from './credits';
import { icon } from './icons';

export type KitAction = 'follow' | 'all' | 'shuffle';

const { kinds, roles, pieces: PIECES } = PIECE_CONFIG;

function pieceTile(key: string): string {
  const { label, kind, size } = PIECES[key];
  const name = `${label}, ${kinds[kind].toLowerCase()}, ${size} metres`;
  return `
    <button class="tile piece-tile" type="button" data-piece="${key}" aria-label="${escapeHtml(name)}">
      <span class="tile-picture">${icon('shape')}<img src="./thumbnails/piece-${key}.webp" alt="" loading="lazy" decoding="async"><i class="tile-check">${icon('check')}</i></span>
      <span class="tile-label">${escapeHtml(label)}</span>
      <span class="tile-meta">${escapeHtml(kinds[kind])} · ${size} m</span>
    </button>`;
}

/** Pictures of the detail pieces by role, several of which can be on at once. */
export function pieceField(id: string): string {
  return `
    <div class="piece-field" data-field="${id}">
      <p class="piece-summary" data-role="kit-summary" aria-live="polite"></p>
      <div class="chips">
        <button class="chip" type="button" data-kit="follow"></button>
        <button class="chip" type="button" data-kit="all" aria-label="All pieces">All</button>
        <button class="chip" type="button" data-kit="shuffle" title="Deal the pieces out again">${icon('shuffle')}Shuffle</button>
      </div>
      ${PIECE_ROLES.map(
        (role) => `
        <section role="group" aria-label="${escapeHtml(roles[role])}">
          <h4>${escapeHtml(roles[role])}</h4>
          <div class="tile-grid">${Object.keys(PIECES)
            .filter((key) => PIECES[key].role === role)
            .map(pieceTile)
            .join('')}</div>
        </section>`
      ).join('')}
      <div class="piece-credits" data-role="kit-credits"></div>
    </div>`;
}

const counted = (count: number): string => `${count} ${count === 1 ? 'piece' : 'pieces'}`;

function summary(state: ProjectState, owner: KitOwner, count: number): string {
  if (owner === null) {
    return isPresetKit(state) ? `The preset's own kit, ${counted(count)}.` : `${counted(count)} chosen.`;
  }
  const { source } = state;
  const rock = `Rock ${owner + 1}`;
  if (chosenPieces(source, owner).length > 0) {
    return `${rock} has its own kit, ${counted(count)}.`;
  }
  return hasOwnKit(source, owner)
    ? `${rock} has the scene's pieces, dealt its own way.`
    : `${rock} is the same as the scene, ${counted(count)}.`;
}

/** Bring the tiles in step with the kit of the scene or of one rock. */
export function syncPieceField(field: HTMLElement, state: ProjectState, owner: KitOwner): void {
  const { pieces } = kitOf(state.source, owner);
  for (const tile of field.querySelectorAll<HTMLElement>('[data-piece]')) {
    tile.setAttribute('aria-pressed', String(pieces.includes(tile.dataset.piece ?? '')));
  }
  const follows = owner === null ? isPresetKit(state) : !hasOwnKit(state.source, owner);
  const pressed: Record<string, boolean> = {
    follow: follows,
    all: pieces.length === Object.keys(PIECES).length
  };
  for (const [action, on] of Object.entries(pressed)) {
    field.querySelector(`[data-kit="${action}"]`)?.setAttribute('aria-pressed', String(on));
  }
  const show = (selector: string, content: string, html = false): void => {
    const element = field.querySelector<HTMLElement>(selector);
    // Unchanged text is left alone, so that it is not read out again.
    if (element !== null && element.dataset.shown !== content) {
      element.dataset.shown = content;
      element[html ? 'innerHTML' : 'textContent'] = content;
    }
  };
  show('[data-kit="follow"]', owner === null ? 'Preset’s kit' : 'Same as the scene');
  show('[data-role="kit-summary"]', summary(state, owner, pieces.length));
  show('[data-role="kit-credits"]', creditLines(pieceCredits(pieces)).join(''), true);
}
