import { isOnPreset } from '../app/PresetDraft';
import type { ProjectState } from '../app/ProjectState';
import { STONE_PRESETS, type StonePreset } from '../stones/presets';
import { escapeHtml } from '../utils/html';
import { icon } from './icons';
import { PRESET_WORLDS, THUMBNAILS } from './LibraryPanel';

export const PRESET_MENU = 'preset-menu';

function rowMarkup({ id, name, description }: StonePreset): string {
  return `
    <button class="preset-row" type="button" data-quick-preset="${id}" title="${escapeHtml(description)}">
      <img src="${THUMBNAILS}/preset-${id}.webp" alt="" loading="lazy" decoding="async"><span>${escapeHtml(name)}</span>${icon('check')}
    </button>`;
}

/** Every preset by its world, dropped down from the name of the scene on stage. */
export class PresetMenu {
  private readonly menu = document.createElement('div');

  public constructor(root: HTMLElement, onPick: (preset: StonePreset) => void) {
    this.menu.id = PRESET_MENU;
    this.menu.className = 'popover preset-menu';
    this.menu.popover = 'auto';
    this.menu.setAttribute('aria-label', 'Presets');
    this.menu.innerHTML = PRESET_WORLDS.map(({ label, presets }) => `
      <section aria-label="${escapeHtml(label)}"><h3>${escapeHtml(label)}</h3>${presets.map(rowMarkup).join('')}</section>`).join('');
    (root.querySelector('.app-shell') ?? root).append(this.menu);
    // A missing picture leaves its plain square.
    this.menu.addEventListener('error', ({ target }) => (target as HTMLElement).removeAttribute('src'), true);
    this.menu.addEventListener('click', ({ target }) => {
      const id = (target as HTMLElement).closest<HTMLElement>('[data-quick-preset]')?.dataset.quickPreset;
      const preset = STONE_PRESETS.find((candidate) => candidate.id === id);
      if (preset !== undefined) {
        this.menu.hidePopover();
        onPick(preset);
      }
    });
    this.menu.addEventListener('toggle', (event) => {
      if ((event as ToggleEvent).newState === 'open') {
        this.menu.querySelector('[aria-current="true"]')?.scrollIntoView({ block: 'center' });
      }
    });
  }

  public render(state: ProjectState): void {
    const shown = isOnPreset(state) ? state.presetId : null;
    for (const row of this.menu.querySelectorAll<HTMLElement>('[data-quick-preset]')) {
      row.setAttribute('aria-current', String(row.dataset.quickPreset === shown));
    }
  }
}
