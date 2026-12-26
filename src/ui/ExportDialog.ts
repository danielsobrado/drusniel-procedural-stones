import { EXPORT_CONFIG, type ChoiceName, type ExportPicks, type SwitchName } from '../config/exportConfig';
import { NOTHING, type MeshSize, type ModelSize } from '../export/measureGlb';
import { escapeHtml } from '../utils/html';
import { icon } from './icons';

export interface ExportChoice extends ExportPicks {
  /** Places of the wanted levels in the project's list. */
  readonly levels: readonly number[];
  readonly joined: boolean;
  /** Bake the light of a cave into its colours. */
  readonly lit: boolean;
  /** Bake a pack for the library instead of a model. */
  readonly pack: boolean;
}

export interface ExportRow {
  readonly label: string;
  readonly triangles: number;
  /** As heavy as the level before, so there is no use in it. */
  readonly spare: boolean;
}

const CHOICES = Object.entries(EXPORT_CONFIG.choices) as [ChoiceName, (typeof EXPORT_CONFIG.choices)[ChoiceName]][];
const SWITCHES = Object.entries(EXPORT_CONFIG.switches) as [SwitchName, (typeof EXPORT_CONFIG.switches)[SwitchName]][];
const TARGETS = Object.entries(EXPORT_CONFIG.targets);
/** Choices that mean nothing for a cave, which has neither pictures nor hulls. */
const NOT_IN_CAVES: ReadonlySet<string> = new Set(['textures', 'pictures', 'walkable', 'ground', 'trees']);
/** All that is left to choose for a pack. */
const IN_PACKS: ReadonlySet<string> = new Set(['simplify', 'walkable']);
const [KILO, MEGA] = [1e3, 1e6];

/** Bytes in words, with as many digits as tell. */
export function sizeText(bytes: number): string {
  return bytes >= MEGA ? `${(bytes / MEGA).toFixed(bytes >= 10 * MEGA ? 0 : 1)} MB` : `${Math.max(1, Math.round(bytes / KILO))} KB`;
}

export function countText(count: number): string {
  return Math.round(count).toLocaleString('en');
}

function chip(name: string, id: string, label: string): string {
  return `<button class="chip" type="button" role="radio" data-pick="${name}" data-value="${escapeHtml(id)}">${escapeHtml(label)}</button>`;
}

function toggle(attribute: string, label: string, checked = false): string {
  return `<label class="field toggle-field"><span class="field-label">${escapeHtml(label)}</span><input class="switch" type="checkbox" role="switch" ${attribute} ${checked ? 'checked' : ''}></label>`;
}

/** Asks what a model is for and which levels it takes, and tells how large it gets. */
export class ExportDialog {
  private readonly dialog = document.createElement('dialog');
  private readonly picks: Record<ChoiceName, string>;
  private target: string = TARGETS[0][0];
  private cave = false;

  public constructor(parent: HTMLElement, onExport: (choice: ExportChoice) => void, private readonly onChange: (choice: ExportChoice) => void) {
    this.dialog.className = 'dialog export-dialog';
    this.dialog.setAttribute('aria-label', 'Export 3D model');
    this.dialog.innerHTML = `
      <header><h2>Export 3D model</h2><button class="icon-button" type="button" data-close aria-label="Close">${icon('close')}</button></header>
      <div class="dialog-body">
        <div class="chips" role="radiogroup" aria-label="Made for">${TARGETS.map(([id, { label }]) => chip('target', id, label)).join('')}</div>
        <p class="group-note" data-note="target"></p>
        <h3>Levels of detail</h3>
        <div class="export-levels"></div>
        <p class="export-total" aria-live="polite"></p>
        <details class="export-more"><summary>Options</summary>
          ${CHOICES.map(([name, { label, options }]) => `
          <div data-choice="${name}"><h3>${escapeHtml(label)}</h3>
            <div class="chips" role="radiogroup" aria-label="${escapeHtml(label)}">${Object.entries(options).map(([id, option]) => chip(name, id, option.label)).join('')}</div>
            <p class="group-note" data-note="${name}"></p></div>`).join('')}
          ${SWITCHES.map(([name, { label, note }]) => `<div data-choice="${name}">${toggle(`data-switch="${name}"`, label)}<p class="group-note">${escapeHtml(note)}</p></div>`).join('')}
          ${toggle('data-joined', 'Join the rocks of a level into one mesh', true)}
          <div data-cave hidden>${toggle('data-lit', 'Bake the light of the cave into the colours', true)}</div>
        </details>
        <button class="button is-primary" type="button" data-export>${icon('cube')}<span>Export</span></button>
      </div>`;
    parent.append(this.dialog);
    this.picks = Object.fromEntries(CHOICES.map(([name, { options }]) => [name, Object.keys(options)[0]])) as Record<ChoiceName, string>;
    this.aimAt(this.target);
    this.dialog.addEventListener('change', () => this.changed());
    this.dialog.addEventListener('click', ({ target }) => {
      const { pick, value } = (target as HTMLElement).closest<HTMLElement>('[data-pick]')?.dataset ?? {};
      if (pick === 'target') {
        this.aimAt(value!);
        this.changed();
      } else if (pick !== undefined) {
        this.picks[pick as ChoiceName] = value!;
        this.changed();
      } else if ((target as HTMLElement).closest('[data-export]') !== null) {
        onExport(this.choice());
      }
    });
  }

  /** Open while the levels are still being built. */
  public open(count: number): void {
    this.levels.innerHTML = `<p class="group-note">Building ${count === 1 ? 'the mesh' : `${count} levels`}…</p>`;
    this.tell('');
    this.setWorking(true);
    if (!this.dialog.open) {
      this.dialog.showModal();
    }
  }

  public show(rows: readonly ExportRow[], cave = false): void {
    (this.dialog.querySelector('[data-cave]') as HTMLElement).hidden = !cave;
    this.cave = cave;
    this.levels.innerHTML = rows
      .map(({ label, triangles, spare }, index) => {
        const detail = spare ? 'no lighter than the one before' : '';
        return `
        <label class="export-level">
          <input type="checkbox" value="${index}" ${spare ? 'disabled' : 'checked'}>
          <span>${escapeHtml(label)}<small data-from="${index}">${detail}</small></span>
          <output data-level="${index}">${countText(triangles)} triangles</output>
        </label>`;
      })
      .join('');
    this.setWorking(false);
    this.changed();
  }

  /** Tell the sizes of the model that the present choice makes, or that they are being worked out. */
  public measure(sizes: readonly ModelSize[] | null, distances: readonly number[] = []): void {
    if (sizes === null) {
      this.tell('Measuring…');
      return;
    }
    const { levels } = this.choice();
    const parts = (read: (size: ModelSize) => MeshSize | ModelSize['textures']): { bytes: number; memory: number } =>
      sizes.reduce((total, size) => ({ bytes: total.bytes + read(size).bytes, memory: total.memory + read(size).memory }), { bytes: 0, memory: 0 });
    let [bytes, memory] = [0, 0];
    levels.forEach((level, place) => {
      // Alone, a level has no number in its name.
      const found = sizes.map((size) => size.levels.get(levels.length === 1 ? 0 : place)).find((size) => size !== undefined) ?? NOTHING;
      bytes += found.bytes;
      memory += found.memory;
      this.levels.querySelector(`[data-from="${level}"]`)!.textContent = place === 0 ? 'nearest' : `good from ${distances[place]} m`;
      const cell = this.levels.querySelector(`[data-level="${level}"]`);
      if (cell !== null) {
        cell.innerHTML = `${countText(found.triangles)} triangles<small>${countText(found.vertices)} vertices, ${sizeText(found.bytes)}</small>`;
      }
    });
    const [textures, collision, walkable, ground] = [parts(({ textures: size }) => size), parts(({ collision: size }) => size), parts(({ walkable: size }) => size), parts(({ ground: size }) => size)];
    const shares = [['meshes', bytes], ['textures', textures.bytes], ['collision', collision.bytes], ['walkable surface', walkable.bytes], ['ground', ground.bytes]] as const;
    this.tell(
      `${sizeText(sizes.reduce((total, { file }) => total + file, 0))} in ${sizes.length === 1 ? 'one file' : `${sizes.length} files`}`,
      `${shares.filter(([, size]) => size > 0).map(([name, size]) => `${name} ${sizeText(size)}`).join(', ')}. About ${sizeText(memory + textures.memory + ground.memory)} of graphics memory.`
    );
  }

  public setWorking(working: boolean): void {
    this.dialog.setAttribute('aria-busy', String(working));
    this.refresh();
  }

  public close(): void {
    this.dialog.close();
  }

  public get isOpen(): boolean {
    return this.dialog.open;
  }

  private get levels(): HTMLElement {
    return this.dialog.querySelector('.export-levels') as HTMLElement;
  }

  private tell(whole: string, parts = ''): void {
    this.dialog.querySelector('.export-total')!.innerHTML = `<strong>${escapeHtml(whole)}</strong>${parts === '' ? '' : `<small>${escapeHtml(parts)}</small>`}`;
  }

  private aimAt(target: string): void {
    this.target = target;
    for (const [name, value] of Object.entries(EXPORT_CONFIG.targets[target].picks)) {
      if (typeof value === 'boolean') {
        this.dialog.querySelector<HTMLInputElement>(`[data-switch="${name}"]`)!.checked = value;
      } else {
        this.picks[name as ChoiceName] = value;
      }
    }
  }

  private changed(): void {
    this.refresh();
    if (this.dialog.getAttribute('aria-busy') !== 'true' && this.choice().levels.length > 0) {
      this.onChange(this.choice());
    }
  }

  private choice(): ExportChoice {
    const isOn = (selector: string): boolean => this.dialog.querySelector<HTMLInputElement>(selector)!.checked;
    const switches = Object.fromEntries(SWITCHES.map(([name]) => [name, isOn(`[data-switch="${name}"]`)])) as Record<SwitchName, boolean>;
    return {
      ...this.picks,
      ...switches,
      levels: [...this.levels.querySelectorAll<HTMLInputElement>('input:checked')].map(({ value }) => Number(value)),
      joined: isOn('[data-joined]'),
      lit: isOn('[data-lit]'),
      pack: EXPORT_CONFIG.targets[this.target].pack === true
    };
  }

  private refresh(): void {
    const { levels, pack } = this.choice();
    for (const part of this.dialog.querySelectorAll<HTMLElement>('[data-choice]')) {
      const name = part.dataset.choice!;
      part.hidden = (this.cave && NOT_IN_CAVES.has(name)) || (pack && !IN_PACKS.has(name));
    }
    (this.dialog.querySelector('[data-joined]')!.closest('.field') as HTMLElement).hidden = pack;
    const picked: Readonly<Record<string, string>> = { ...this.picks, target: this.target };
    for (const button of this.dialog.querySelectorAll<HTMLElement>('[data-pick]')) {
      button.setAttribute('aria-checked', String(picked[button.dataset.pick!] === button.dataset.value));
    }
    const say = (name: string, text: string): void => {
      const note = this.dialog.querySelector(`[data-note="${name}"]`) as HTMLElement;
      note.textContent = text;
      note.hidden = text === '';
    };
    say('target', EXPORT_CONFIG.targets[this.target].note);
    CHOICES.forEach(([name, { options }]) => say(name, options[this.picks[name]].note));
    (this.dialog.querySelector('[data-choice="pictures"]') as HTMLElement).classList.toggle('is-idle', this.picks.textures === 'none');
    const button = this.dialog.querySelector('[data-export]') as HTMLButtonElement;
    const working = this.dialog.getAttribute('aria-busy') === 'true';
    button.disabled = working || levels.length === 0;
    button.querySelector('span')!.textContent = working
      ? 'Working…'
      : levels.length === 0
        ? 'Choose a level'
        : `Export ${levels.length === 1 ? '1 level' : `${levels.length} levels`}`;
  }
}
