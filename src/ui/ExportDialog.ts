import type { CollisionKind, ExportLayout } from '../export/LevelExport';
import { escapeHtml } from '../utils/html';
import { icon } from './icons';

export interface ExportChoice {
  /** Places of the wanted levels in the project's list. */
  readonly levels: readonly number[];
  readonly layout: ExportLayout;
  readonly collision: CollisionKind;
  readonly joined: boolean;
  /** Bake the light of a cave into its colours. */
  readonly lit: boolean;
}

export interface ExportRow {
  readonly label: string;
  readonly triangles: number;
  /** Metres from which the level is shown. */
  readonly from: number;
  /** As heavy as the level before, so there is no use in it. */
  readonly spare: boolean;
}

type ChipOptions<T extends string> = readonly (readonly [T, string, string])[];

const LAYOUTS: ChipOptions<ExportLayout> = [
  ['together', 'One file', 'All levels in one GLB, with MSFT_lod and the names _LOD0, _LOD1 and so on. Viewers that know neither show the levels on top of each other.'],
  ['apart', 'File per level', 'A zip with a GLB for each level and the recipe.']
];
const COLLISIONS: ChipOptions<CollisionKind> = [
  ['none', 'None', ''],
  ['hulls', 'Hulls (UCX_)', 'A convex hull round every rock of the last level, for Unreal. Hollows and ledges are filled in.'],
  ['mesh', 'Mesh (-colonly)', 'The triangles of the last level, for Godot: good to walk on.']
];

function chips<T extends string>(name: string, label: string, options: ChipOptions<T>): string {
  return `
    <h3>${label}</h3>
    <div class="chips" role="radiogroup" aria-label="${label}">${options
      .map(([id, text], index) => `<button class="chip" type="button" role="radio" aria-checked="${index === 0}" data-pick="${name}" data-value="${id}">${text}</button>`)
      .join('')}</div>
    <p class="group-note" data-note="${name}">${options[0][2]}</p>`;
}

/** Asks which levels to export, and how. */
export class ExportDialog {
  private readonly dialog = document.createElement('dialog');
  private readonly picks: Record<string, string> = { layout: 'together', collision: 'none' };

  public constructor(parent: HTMLElement, onExport: (choice: ExportChoice) => void) {
    this.dialog.className = 'dialog export-dialog';
    this.dialog.setAttribute('aria-label', 'Export 3D model');
    this.dialog.innerHTML = `
      <header><h2>Export 3D model</h2><button class="icon-button" type="button" data-close aria-label="Close">${icon('close')}</button></header>
      <div class="dialog-body">
        <h3>Levels of detail</h3>
        <div class="export-levels" aria-live="polite"></div>
        ${chips('layout', 'Files', LAYOUTS)}
        ${chips('collision', 'Collision', COLLISIONS)}
        <label class="field toggle-field"><span class="field-label">Join the rocks of a level into one mesh</span><input class="switch" type="checkbox" role="switch" data-joined checked></label>
        <label class="field toggle-field" data-cave hidden><span class="field-label">Bake the light of the cave into the colours</span><input class="switch" type="checkbox" role="switch" data-lit checked></label>
        <button class="button is-primary" type="button" data-export>${icon('cube')}<span>Export</span></button>
      </div>`;
    parent.append(this.dialog);
    this.dialog.addEventListener('change', () => this.refresh());
    this.dialog.addEventListener('click', ({ target }) => {
      const chip = (target as HTMLElement).closest<HTMLElement>('[data-pick]');
      if (chip !== null) {
        this.picks[chip.dataset.pick as string] = chip.dataset.value as string;
        this.refresh();
      } else if ((target as HTMLElement).closest('[data-export]') !== null) {
        onExport(this.choice());
      }
    });
  }

  /** Open while the levels are still being built. */
  public open(count: number): void {
    this.levels.innerHTML = `<p class="group-note">Building ${count === 1 ? 'the mesh' : `${count} levels`}…</p>`;
    this.setWorking(true);
    if (!this.dialog.open) {
      this.dialog.showModal();
    }
  }

  public show(rows: readonly ExportRow[], cave = false): void {
    (this.dialog.querySelector('[data-cave]') as HTMLElement).hidden = !cave;
    this.levels.innerHTML = rows
      .map(({ label, triangles, from, spare }, index) => {
        const detail = spare ? 'no lighter than the one before' : index === 0 ? 'nearest' : `from ${Math.round(from)} m`;
        return `
        <label class="export-level">
          <input type="checkbox" value="${index}" ${spare ? 'disabled' : 'checked'}>
          <span>${escapeHtml(label)}<small>${detail}</small></span>
          <output>${triangles.toLocaleString('en')} triangles</output>
        </label>`;
      })
      .join('');
    this.setWorking(false);
  }

  public setWorking(working: boolean): void {
    this.dialog.setAttribute('aria-busy', String(working));
    this.refresh();
  }

  public close(): void {
    this.dialog.close();
  }

  private get levels(): HTMLElement {
    return this.dialog.querySelector('.export-levels') as HTMLElement;
  }

  private choice(): ExportChoice {
    const checked = this.levels.querySelectorAll<HTMLInputElement>('input:checked');
    return {
      levels: [...checked].map(({ value }) => Number(value)),
      layout: this.picks.layout as ExportLayout,
      collision: this.picks.collision as CollisionKind,
      joined: this.dialog.querySelector<HTMLInputElement>('[data-joined]')?.checked ?? true,
      lit: this.dialog.querySelector<HTMLInputElement>('[data-lit]')?.checked ?? true
    };
  }

  private refresh(): void {
    const { levels } = this.choice();
    for (const chip of this.dialog.querySelectorAll<HTMLElement>('[data-pick]')) {
      chip.setAttribute('aria-checked', String(this.picks[chip.dataset.pick as string] === chip.dataset.value));
    }
    for (const [name, options] of Object.entries({ layout: LAYOUTS, collision: COLLISIONS })) {
      const note = this.dialog.querySelector(`[data-note="${name}"]`) as HTMLElement;
      note.textContent = options.find(([id]) => id === this.picks[name])?.[2] ?? '';
      note.hidden = note.textContent === '' || (name === 'layout' && levels.length < 2);
    }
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
