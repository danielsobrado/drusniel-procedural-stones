import type { ProjectState } from '../app/ProjectState';
import { startingPoint } from '../app/PresetDraft';
import type { InspectorTab } from '../config/interfaceConfig';
import { STONE_STAGE_DEFINITIONS, type StoneStageKind } from '../stones/StoneStages';
import { escapeHtml } from '../utils/html';
import { icon } from './icons';
import { withPieceToggled, type KitOwner } from '../app/PieceKits';
import { PIECE_CONFIG } from '../config/pieceConfig';
import type { TexturedPart, TextureMap } from '../config/materialConfig';
import { chooseShelfGroup, imagesField, materialField, searchShelf, syncImagesField, syncMaterialField } from './MaterialTiles';
import { pieceField, syncPieceField, type KitAction } from './PieceTiles';
import {
  controlGroups,
  isChanged,
  isGroupChanged,
  isStageOn,
  type ActionRow,
  type ChoiceControl,
  type Control,
  type ControlGroup,
  type ControlValue,
  type PiecesControl
} from './ParameterCatalog';
import { scrubField, ScrubFields, syncScrubField } from './ScrubFields';
import type { UiPreferences } from './UiPreferences';

export interface InspectorCallbacks {
  onChange(control: Control, value: ControlValue, commit: boolean): void;
  onToggleStage(kind: StoneStageKind, enabled: boolean): void;
  onSelectStage(kind: StoneStageKind | null): void;
  onResetGroup(group: ControlGroup): void;
  onRandomise(groups: readonly ControlGroup[]): void;
  onClearSculpt(): void;
  /** Go back to the preset's kit, or let a rock follow the scene. */
  onFollow(owner: KitOwner): void;
  /** Files given to a part of the material in use. */
  onImages(part: TexturedPart, files: readonly File[]): void;
}

function choiceMarkup({ id, type, label, options }: ChoiceControl): string {
  if (type === 'materials') {
    return materialField(id, label);
  }
  if (type === 'select') {
    return `
      <label class="field choice-field" data-field="${id}">
        <span class="field-label">${escapeHtml(label)}</span>
        <select>${options
          .map((option) => `<option value="${option.id}">${escapeHtml(option.label)}</option>`)
          .join('')}</select>
      </label>`;
  }
  if (type === 'swatches') {
    return `
      <div class="swatch-field" data-field="${id}" role="radiogroup" aria-label="${escapeHtml(label)}">${options
        .map(
          (option) => `
        <button class="swatch" type="button" role="radio" data-option="${option.id}">
          <i${option.swatch === undefined ? '' : ` style="background:${option.swatch}"`}></i>
          <span>${escapeHtml(option.label)}</span>
        </button>`
        )
        .join('')}</div>`;
  }
  return `
    <div class="chip-field" data-field="${id}" role="radiogroup" aria-label="${escapeHtml(label)}">
      <span class="field-label">${escapeHtml(label)}</span>
      <div class="chips">${options
        .map(
          (option) => `
        <button class="chip" type="button" role="radio" data-option="${option.id}">${
          option.swatch === undefined ? '' : `<i style="background:${option.swatch}"></i>`
        }${escapeHtml(option.label)}</button>`
        )
        .join('')}</div>
    </div>`;
}

function controlMarkup(control: Control): string {
  switch (control.type) {
    case 'range':
      return scrubField(control);
    case 'number':
      return `
        <div class="number-field">
          ${scrubField(control)}
          <button class="icon-button" type="button" data-step="-1" data-for="${control.id}" aria-label="Previous ${escapeHtml(control.label)}">${icon('minus')}</button>
          <button class="icon-button" type="button" data-step="1" data-for="${control.id}" aria-label="Next ${escapeHtml(control.label)}">${icon('plus')}</button>
        </div>`;
    case 'fact':
      return `
        <p class="fact" data-field="${control.id}"><span>${escapeHtml(control.label)}</span><output></output></p>`;
    case 'toggle':
      return `
        <label class="field toggle-field" data-field="${control.id}">
          <span class="field-label">${escapeHtml(control.label)}</span>
          <input class="switch" type="checkbox" role="switch">
        </label>`;
    case 'pieces':
      return pieceField(control.id);
    case 'color':
    case 'text': {
      const { id, type, label } = control;
      return `
        <label class="field ${type}-field" data-field="${id}">
          <span class="field-label">${escapeHtml(label)}</span>
          ${type === 'color' ? '<output></output><input type="color">' : `<input type="text" maxlength="${control.most}" enterkeyhint="done" autocomplete="off">`}
        </label>`;
    }
    case 'images':
      return imagesField(control.id, control.label, control.part);
    default:
      return choiceMarkup(control);
  }
}

function actionRow({ label, actions }: ActionRow): string {
  return `
    ${label === undefined ? '' : `<p class="group-note">${escapeHtml(label)}</p>`}
    <div class="group-actions">${actions
      .map(({ command, label: text }) => `<button class="button" type="button" data-command="${command}">${escapeHtml(text)}</button>`)
      .join('')}</div>`;
}

/** Renders whatever the parameter catalog holds for the open tab or the search. */
export class Inspector {
  private readonly body: HTMLElement;
  private readonly search: HTMLInputElement;
  private readonly scrubs: ScrubFields;
  private readonly facts = new Map<string, string>();
  private groups: readonly ControlGroup[] = [];
  private controls = new Map<string, Control>();
  private layout = '';
  private tab: InspectorTab = 'look';

  public constructor(
    host: HTMLElement,
    private readonly project: () => ProjectState,
    private readonly pickedRock: () => number | null,
    private readonly preferences: UiPreferences,
    private readonly callbacks: InspectorCallbacks
  ) {
    host.innerHTML = `
      <div class="panel-tools">
        <label class="search-field">
          ${icon('search')}
          <input type="search" placeholder="Search settings" aria-label="Search settings" enterkeyhint="search">
        </label>
        <button class="icon-button" type="button" data-inspect="randomise" title="Vary the unlocked groups shown here" aria-label="Randomise the unlocked groups">${icon('shuffle')}</button>
      </div>
      <div class="panel-scroll" data-role="groups"></div>
    `;
    this.body = host.querySelector('[data-role="groups"]') as HTMLElement;
    this.search = host.querySelector('input') as HTMLInputElement;
    this.scrubs = new ScrubFields(this.body, {
      control: (id) => {
        const control = this.controls.get(id);
        return control?.type === 'range' || control?.type === 'number' ? control : undefined;
      },
      value: (control) => control.read(this.project()),
      change: (control, value, commit) => {
        this.callbacks.onChange(control, value, commit);
        this.sync();
      },
      reset: (control) => {
        this.callbacks.onChange(control, control.read(startingPoint(this.project())), true);
        this.sync();
      }
    });
    this.search.addEventListener('input', () => {
      this.refresh();
      this.body.scrollTop = 0;
    });
    this.body.addEventListener('change', (event) => this.handleChange(event));
    this.body.addEventListener('input', (event) => this.handleInput(event));
    this.body.addEventListener('dragover', (event) => {
      const field = (event.target as HTMLElement).closest('.images-field');
      if (field !== null) {
        event.preventDefault();
        field.classList.add('is-dropping');
      }
    });
    this.body.addEventListener('dragleave', (event) => (event.target as HTMLElement).closest('.images-field')?.classList.remove('is-dropping'));
    this.body.addEventListener('drop', (event) => {
      const field = (event.target as HTMLElement).closest<HTMLElement>('.images-field');
      if (field !== null) {
        event.preventDefault();
        field.classList.remove('is-dropping');
        this.giveImages(field, event.dataTransfer?.files);
      }
    });
    host.addEventListener('click', (event) => this.handleClick(event));
  }

  public show(tab: InspectorTab): void {
    this.tab = tab;
    this.search.value = '';
    this.refresh();
    this.body.scrollTop = 0;
  }

  /** Tell what a line about the built scene says. */
  public setFact(id: string, text: string): void {
    this.facts.set(id, text);
    this.sync();
  }

  public focusSearch(): void {
    this.search.focus();
    this.search.select();
  }

  /** Follow the project; the markup is rebuilt only when other controls apply. */
  public render(): void {
    if (this.scrubs.active) {
      this.sync();
    } else {
      this.refresh();
    }
  }

  private get query(): string {
    return this.search.value.trim().toLowerCase();
  }

  /** Groups of the open tab, or every group matching the search. */
  private visibleGroups(): ControlGroup[] {
    const { query } = this;
    const groups = controlGroups(this.project(), this.pickedRock());
    if (query === '') {
      return groups.filter(({ tab, searchOnly }) => tab === this.tab && searchOnly !== true);
    }
    const matches = (text: string): boolean => text.toLowerCase().includes(query);
    return groups
      .map((group) =>
        matches(group.label)
          ? group
          : { ...group, controls: group.controls.filter(({ label, words = '' }) => matches(`${label} ${words}`)) }
      )
      .filter(({ label, controls }) => controls.length > 0 || matches(label));
  }

  private refresh(): void {
    this.groups = this.visibleGroups();
    this.controls = new Map(
      this.groups.flatMap(({ controls }) => controls.map((control) => [control.id, control]))
    );
    const layout = JSON.stringify([
      this.tab,
      this.groups.map(({ id, note, controls, actions }) => [
        id,
        note,
        controls.map((control) => ('options' in control ? `${control.id}:${control.options.length}` : control.id)),
        actions?.map((row) => row.actions.length)
      ])
    ]);
    if (layout !== this.layout) {
      this.layout = layout;
      this.body.innerHTML =
        this.groups.length > 0
          ? this.groups.map((group) => this.groupMarkup(group)).join('')
          : `<p class="empty-state">No setting is called “${escapeHtml(this.search.value.trim())}”.<br>Try “moss”, “sun” or “crack”.</p>`;
    }
    this.sync();
  }

  private groupMarkup(group: ControlGroup): string {
    const { id, label, note, stage, controls, actions = [] } = group;
    const switchable = stage !== undefined && STONE_STAGE_DEFINITIONS[stage].locked !== true;
    const lockable = controls.some((control) => control.fixed !== true && control.type !== 'toggle');
    return `
      <section class="group" data-group="${id}">
        <header class="group-heading">
          <button class="group-title" type="button" data-inspect="fold">
            ${icon('chevron')}<span>${escapeHtml(label)}</span><i class="changed-mark" title="Changed from the preset"></i>
          </button>
          <button class="icon-button" type="button" data-inspect="reset" title="Back to the preset" aria-label="Reset ${escapeHtml(label)}">${icon('reset')}</button>
          ${
            lockable
              ? `<button class="icon-button" type="button" data-inspect="lock" title="Keep this group when randomising" aria-label="Lock ${escapeHtml(label)}">${icon('unlock')}</button>`
              : ''
          }
          ${
            switchable
              ? `<label class="switch-target"><input class="switch" type="checkbox" role="switch" data-stage="${stage}" aria-label="${escapeHtml(label)}"></label>`
              : ''
          }
        </header>
        <div class="group-body">
          ${note === undefined ? '' : `<p class="group-note">${escapeHtml(note)}</p>`}
          ${controls.map(controlMarkup).join('')}
          ${actions.map(actionRow).join('')}
          ${id === 'mesh' ? '<button class="button" type="button" data-inspect="clear-sculpt">Clear sculpted edits</button>' : ''}
        </div>
      </section>`;
  }

  /** Stages open one at a time; other groups fold on their own. */
  private isOpen({ id, stage, folded = false }: ControlGroup): boolean {
    if (this.query !== '') {
      return true;
    }
    return stage === undefined
      ? this.preferences.folded.has(id) === folded
      : this.project().selectedStageKind === stage;
  }

  /** Bring every shown control in step with the project, without rebuilding it. */
  private sync(): void {
    const state = this.project();
    const start = startingPoint(state);
    for (const group of this.groups) {
      const section = this.body.querySelector<HTMLElement>(`[data-group="${group.id}"]`);
      if (section === null) {
        continue;
      }
      const open = this.isOpen(group);
      const locked = this.preferences.locked.has(group.id);
      section.classList.toggle('is-open', open);
      section.classList.toggle('is-changed', isGroupChanged(state, group));
      section.querySelector('[data-inspect="fold"]')?.setAttribute('aria-expanded', String(open));
      const lock = section.querySelector('[data-inspect="lock"]');
      if (lock !== null && lock.getAttribute('aria-pressed') !== String(locked)) {
        lock.setAttribute('aria-pressed', String(locked));
        lock.innerHTML = icon(locked ? 'lock' : 'unlock');
      }
      if (group.stage !== undefined) {
        const enabled = isStageOn(state, group.stage);
        section.classList.toggle('is-off', !enabled);
        const input = section.querySelector<HTMLInputElement>('[data-stage]');
        if (input !== null) {
          input.checked = enabled;
        }
      }
      section
        .querySelector('[data-inspect="clear-sculpt"]')
        ?.toggleAttribute('hidden', state.sculptLayer === null);
      for (const control of group.controls) {
        const field = section.querySelector<HTMLElement>(`[data-field="${control.id}"]`);
        if (field !== null) {
          this.syncField(field, control, state, start);
        }
      }
    }
  }

  private syncField(
    field: HTMLElement,
    control: Control,
    state: ProjectState,
    start: ProjectState
  ): void {
    if (control.type === 'range' || control.type === 'number') {
      syncScrubField(field, control, control.read(state), control.read(start));
      return;
    }
    if (control.type === 'fact') {
      const output = field.querySelector('output');
      if (output !== null) {
        output.textContent = this.facts.get(control.id) ?? '…';
      }
      return;
    }
    field.classList.toggle('is-changed', isChanged(state, control));
    if (control.type === 'pieces') {
      syncPieceField(field, state, control.owner);
      return;
    }
    if (control.type === 'materials') {
      syncMaterialField(field, state);
      return;
    }
    if (control.type === 'images') {
      syncImagesField(field, control.label, state.material?.own?.textures?.[control.part]);
      return;
    }
    const value = control.read(state);
    if (control.type === 'color' || control.type === 'text') {
      const input = field.querySelector('input') as HTMLInputElement;
      if (control.type === 'color' || document.activeElement !== input) {
        input.value = value as string;
      }
      const output = field.querySelector('output');
      if (output !== null) {
        output.textContent = value as string;
      }
      return;
    }
    if (control.type === 'chips' || control.type === 'swatches') {
      for (const chip of field.querySelectorAll<HTMLElement>('[data-option]')) {
        chip.setAttribute('aria-checked', String(chip.dataset.option === value));
      }
      return;
    }
    const input = field.querySelector<HTMLInputElement | HTMLSelectElement>('input, select');
    if (input instanceof HTMLInputElement) {
      input.checked = value === true;
    } else if (input !== null) {
      input.value = String(value);
    }
  }

  private handleChange(event: Event): void {
    const target = event.target as HTMLElement;
    if (target instanceof HTMLInputElement && target.dataset.stage !== undefined) {
      this.callbacks.onToggleStage(target.dataset.stage as StoneStageKind, target.checked);
      return;
    }
    const field = target.closest<HTMLElement>('[data-field]');
    const id = field?.dataset.field;
    const control = id === undefined ? undefined : this.controls.get(id);
    if (control?.type === 'images' && field !== null) {
      if (target instanceof HTMLInputElement) {
        this.giveImages(field, target.files);
        target.value = '';
      } else if (target instanceof HTMLSelectElement) {
        this.changeMaps(control, target.dataset.map as TextureMap, target.value as TextureMap);
      }
      return;
    }
    if ((control?.type === 'color' || control?.type === 'text') && target instanceof HTMLInputElement) {
      this.callbacks.onChange(control, target.value, true);
      this.sync();
      return;
    }
    if (control?.type === 'select' && target instanceof HTMLSelectElement) {
      this.callbacks.onChange(control, target.value, true);
    } else if (control?.type === 'toggle' && target instanceof HTMLInputElement) {
      this.callbacks.onChange(control, target.checked, true);
    }
  }

  private handleInput({ target }: Event): void {
    if (!(target instanceof HTMLInputElement)) {
      return;
    }
    if (target.dataset.shelf !== undefined) {
      searchShelf(target.value);
      this.sync();
      return;
    }
    const control = this.controls.get(target.closest<HTMLElement>('[data-field]')?.dataset.field ?? '');
    if (control?.type === 'color') {
      this.callbacks.onChange(control, target.value, false);
      this.sync();
    }
  }

  private giveImages(field: HTMLElement, files: FileList | null | undefined): void {
    const pictures = [...(files ?? [])];
    if (pictures.length > 0) {
      this.callbacks.onImages(field.dataset.part as TexturedPart, pictures);
    }
  }

  /** Say that an image is another map, which trades places with the one that was; or take it away. */
  private changeMaps(control: Control, from: TextureMap, to?: TextureMap): void {
    const maps = JSON.parse(control.read(this.project()) as string) as Partial<Record<TextureMap, string>>;
    const image = maps[from];
    delete maps[from];
    const traded = to === undefined ? maps : { ...maps, ...(maps[to] !== undefined && { [from]: maps[to] }), [to]: image };
    this.callbacks.onChange(control, JSON.stringify(traded), true);
  }

  private handleClick(event: Event): void {
    const target = event.target as HTMLElement;
    const { shelfGroup, removeMap } = target.closest<HTMLElement>('[data-shelf-group], [data-remove-map]')?.dataset ?? {};
    if (shelfGroup !== undefined) {
      chooseShelfGroup(shelfGroup);
      const search = this.body.querySelector<HTMLInputElement>('[data-shelf="search"]');
      if (search !== null) {
        search.value = '';
      }
      this.sync();
      return;
    }
    if (removeMap !== undefined) {
      const control = this.controls.get(target.closest<HTMLElement>('[data-field]')?.dataset.field ?? '');
      if (control !== undefined) {
        this.changeMaps(control, removeMap as TextureMap);
      }
      return;
    }
    const option = target.closest<HTMLElement>('[data-option]');
    if (option !== null) {
      const id = option.closest<HTMLElement>('[data-field]')?.dataset.field ?? '';
      const control = this.controls.get(id);
      if (control !== undefined) {
        this.callbacks.onChange(control, option.dataset.option ?? '', true);
      }
      return;
    }
    const { piece, kit } = target.closest<HTMLElement>('[data-piece], [data-kit]')?.dataset ?? {};
    const pieces = this.controls.get(target.closest<HTMLElement>('[data-field]')?.dataset.field ?? '');
    if (pieces?.type === 'pieces') {
      this.changeKit(pieces, piece, kit as KitAction | undefined);
      return;
    }
    const step = target.closest<HTMLElement>('[data-step]');
    if (step !== null) {
      this.step(step.dataset.for ?? '', Number(step.dataset.step));
      return;
    }
    const action = target.closest<HTMLElement>('[data-inspect]')?.dataset.inspect;
    if (action === 'randomise') {
      this.callbacks.onRandomise(this.groups);
      return;
    }
    const id = target.closest<HTMLElement>('[data-group]')?.dataset.group;
    const group = this.groups.find((entry) => entry.id === id);
    if (action !== undefined && group !== undefined) {
      this.runGroupAction(action, group);
    }
  }

  private changeKit(control: PiecesControl, piece?: string, action?: KitAction): void {
    const { deal, owner } = control;
    if (piece !== undefined) {
      const kit = withPieceToggled(this.project().source, owner, piece);
      this.callbacks.onChange(control, kit.join(), true);
    } else if (action === 'shuffle') {
      const { min, max } = deal.range;
      this.callbacks.onChange(deal, min + Math.floor(Math.random() * (max - min + 1)), true);
    } else if (action === 'all') {
      this.callbacks.onChange(control, Object.keys(PIECE_CONFIG.pieces).join(), true);
    } else if (action === 'follow') {
      this.callbacks.onFollow(owner);
    }
  }

  private step(id: string, amount: number): void {
    const control = this.controls.get(id);
    if (control?.type === 'number') {
      const { min, max, step } = control.range;
      const next = control.read(this.project()) + amount * step;
      this.callbacks.onChange(control, Math.min(max, Math.max(min, next)), true);
    }
  }

  private runGroupAction(action: string, group: ControlGroup): void {
    switch (action) {
      case 'fold':
        if (group.stage === undefined) {
          this.preferences.flip('folded', group.id);
          this.sync();
        } else {
          this.callbacks.onSelectStage(this.isOpen(group) ? null : group.stage);
        }
        break;
      case 'lock':
        this.preferences.flip('locked', group.id);
        this.sync();
        break;
      case 'reset':
        this.callbacks.onResetGroup(group);
        break;
      case 'clear-sculpt':
        this.callbacks.onClearSculpt();
        break;
    }
  }
}

