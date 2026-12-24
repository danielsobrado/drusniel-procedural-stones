import { startingPoint } from '../app/PresetDraft';
import type { ProjectState } from '../app/ProjectState';
import { FACETED_ROCK_IDS } from '../config/facetedRockConfig';
import { FORMATION_IDS } from '../config/formationConfig';
import { FRACTURED_ROCK_IDS } from '../config/fracturedRockConfig';
import { ROCK_TEXTURE_CONFIG } from '../config/rockTextureConfig';
import { WORLDS_CONFIG } from '../config/worldsConfig';
import { STONE_PRESETS, type StonePreset } from '../stones/presets';
import { stoneFormLabel, type StoneFormId } from '../stones/StoneForm';
import { resolveWorlds } from '../stones/worlds';
import { escapeHtml } from '../utils/html';
import { STONE_ARCHETYPE_IDS } from '../world/stones/StoneRecipe';
import { icon } from './icons';
import { sourceSwitch } from './SourceSwitch';

const THUMBNAILS = './thumbnails';

export interface LibraryCallbacks {
  onArchetype(archetype: StoneFormId): void;
  onModel(key: string): void;
  onPreset(preset: StonePreset): void;
}

type Shelf = 'presets' | 'worlds' | 'shapes';

interface Tile {
  readonly attribute: string;
  readonly thumbnail: string;
  readonly label: string;
  readonly hint?: string;
  readonly words: string;
}

const formTile = (id: StoneFormId): Tile => ({
  attribute: `data-archetype="${id}"`,
  thumbnail: `form-${id}`,
  label: stoneFormLabel(id),
  words: stoneFormLabel(id)
});

const SHAPE_SHELVES: readonly { readonly label: string; readonly tiles: readonly Tile[] }[] = [
  { label: 'Formations', tiles: FORMATION_IDS.map(formTile) },
  { label: 'Simple', tiles: STONE_ARCHETYPE_IDS.map(formTile) },
  { label: 'Carved', tiles: FACETED_ROCK_IDS.map(formTile) },
  { label: 'Fractured', tiles: FRACTURED_ROCK_IDS.map(formTile) },
  {
    label: 'Models',
    tiles: Object.entries(ROCK_TEXTURE_CONFIG.models).map(([key, { label }]) => ({
      attribute: `data-model="${key}"`,
      thumbnail: `model-${key}`,
      label,
      words: label
    }))
  }
];

const presetTile = (preset: StonePreset): Tile => ({
  attribute: `data-preset="${preset.id}" data-tags="${escapeHtml(preset.tags.join('|'))}"`,
  thumbnail: `preset-${preset.id}`,
  label: preset.name,
  hint: preset.description,
  words: `${preset.name} ${preset.description} ${preset.tags.join(' ')}`
});

const WORLD_SHELVES = resolveWorlds(WORLDS_CONFIG.worlds, STONE_PRESETS).map(
  ({ label, description, presets }) => ({
    label,
    description,
    // A world's own name finds everything in it; tags only filter the preset shelf.
    tiles: presets.map((preset) => ({
      ...presetTile(preset),
      attribute: `data-preset="${preset.id}"`,
      words: `${label} ${presetTile(preset).words}`
    }))
  })
);

function tileMarkup({ attribute, thumbnail, label, hint, words }: Tile): string {
  return `
    <button class="tile" type="button" ${attribute} data-words="${escapeHtml(words.toLowerCase())}" title="${escapeHtml(hint ?? label)}">
      <span class="tile-picture">${icon('shape')}<img src="${THUMBNAILS}/${thumbnail}.webp" alt="" loading="lazy" decoding="async"></span>
      <span class="tile-label">${escapeHtml(label)}</span>
    </button>`;
}

/** Pictures of every preset and base shape, filtered in place. */
export class LibraryPanel {
  private readonly search: HTMLInputElement;
  private shelf: Shelf = 'presets';
  private tag: string | null = null;

  public constructor(
    private readonly host: HTMLElement,
    private readonly callbacks: LibraryCallbacks
  ) {
    const tags = [...new Set(STONE_PRESETS.flatMap((preset) => [...preset.tags]))].sort();
    host.innerHTML = `
      ${sourceSwitch()}
      <div class="panel-tools">
        <label class="search-field">
          ${icon('search')}
          <input type="search" placeholder="Search rocks" aria-label="Search rocks" enterkeyhint="search">
        </label>
      </div>
      <div class="segmented" role="tablist" aria-label="Library shelf">
        <button type="button" role="tab" data-shelf="presets">Presets</button>
        <button type="button" role="tab" data-shelf="worlds">Worlds</button>
        <button type="button" role="tab" data-shelf="shapes">Shapes</button>
      </div>
      <div class="panel-scroll">
        <div data-page="presets">
          <div class="chips tag-row" role="group" aria-label="Filter presets">
            ${tags.map((tag) => `<button class="chip" type="button" data-tag="${escapeHtml(tag)}">${escapeHtml(tag)}</button>`).join('')}
          </div>
          <div class="tile-grid">${STONE_PRESETS.map(presetTile).map(tileMarkup).join('')}</div>
        </div>
        <div data-page="worlds">
          ${WORLD_SHELVES.map(
            ({ label, description, tiles }) => `
            <section class="tile-shelf">
              <h3>${escapeHtml(label)}</h3>
              <p class="shelf-note">${escapeHtml(description)}</p>
              <div class="tile-grid">${tiles.map(tileMarkup).join('')}</div>
            </section>`
          ).join('')}
        </div>
        <div data-page="shapes">
          ${SHAPE_SHELVES.map(
            ({ label, tiles }) => `
            <section class="tile-shelf">
              <h3>${label}</h3>
              <div class="tile-grid is-small">${tiles.map(tileMarkup).join('')}</div>
            </section>`
          ).join('')}
        </div>
        <p class="empty-state" data-role="empty" hidden>
          Nothing here matches.<br><button class="button" type="button" data-shelf-action="clear">Clear search and filter</button>
        </p>
      </div>
    `;
    this.search = host.querySelector('input') as HTMLInputElement;
    // A missing picture leaves the outline icon behind it.
    host.addEventListener('error', (event) => (event.target as HTMLElement).remove(), true);
    this.search.addEventListener('input', () => this.filter());
    host.addEventListener('click', (event) => this.handleClick(event));
    this.filter();
  }

  public render(state: ProjectState): void {
    const start = startingPoint(state);
    const onPreset =
      state.archetype === start.archetype &&
      state.seed === start.seed &&
      state.modelKey === start.modelKey;
    for (const tile of this.host.querySelectorAll<HTMLElement>('.tile')) {
      const { preset, archetype, model } = tile.dataset;
      const active =
        preset !== undefined
          ? onPreset && preset === state.presetId
          : model !== undefined
            ? model === state.modelKey
            : state.modelKey === null && archetype === state.archetype;
      tile.setAttribute('aria-pressed', String(active));
    }
  }

  private filter(): void {
    const query = this.search.value.trim().toLowerCase();
    let found = false;
    for (const page of this.host.querySelectorAll<HTMLElement>('[data-page]')) {
      page.hidden = page.dataset.page !== this.shelf;
    }
    for (const button of this.host.querySelectorAll<HTMLElement>('[data-shelf]')) {
      button.setAttribute('aria-selected', String(button.dataset.shelf === this.shelf));
    }
    for (const button of this.host.querySelectorAll<HTMLElement>('[data-tag]')) {
      button.setAttribute('aria-pressed', String(button.dataset.tag === this.tag));
    }
    for (const tile of this.host.querySelectorAll<HTMLElement>('.tile')) {
      const { words = '', tags } = tile.dataset;
      const tagged = tags === undefined || this.tag === null || tags.split('|').includes(this.tag);
      tile.hidden = !tagged || !words.includes(query);
      found ||= !tile.hidden && tile.closest<HTMLElement>('[data-page]')?.hidden === false;
    }
    for (const shelf of this.host.querySelectorAll<HTMLElement>('.tile-shelf')) {
      shelf.hidden = shelf.querySelector('.tile:not([hidden])') === null;
    }
    (this.host.querySelector('[data-role="empty"]') as HTMLElement).hidden = found;
  }

  private handleClick(event: Event): void {
    const target = event.target as HTMLElement;
    const { preset, archetype, model } = target.closest<HTMLElement>('.tile')?.dataset ?? {};
    const found = STONE_PRESETS.find(({ id }) => id === preset);
    if (found !== undefined) {
      this.callbacks.onPreset(found);
    } else if (archetype !== undefined) {
      this.callbacks.onArchetype(archetype as StoneFormId);
    } else if (model !== undefined) {
      this.callbacks.onModel(model);
    }
    const shelf = target.closest<HTMLElement>('[data-shelf]')?.dataset.shelf;
    const tag = target.closest<HTMLElement>('[data-tag]')?.dataset.tag;
    if (shelf !== undefined) {
      this.shelf = shelf as Shelf;
    } else if (tag !== undefined) {
      this.tag = this.tag === tag ? null : tag;
    } else if (target.closest('[data-shelf-action]') !== null) {
      this.search.value = '';
      this.tag = null;
    } else {
      return;
    }
    this.filter();
  }
}
