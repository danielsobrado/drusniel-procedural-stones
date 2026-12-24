import type { UpAxis } from '../splats/ply';
import { icon } from './icons';

export const SPLAT_FORMATS = ['ply', 'spz', 'glb', 'mesh'] as const;
export type SplatFormat = (typeof SPLAT_FORMATS)[number];

export interface SplatExportChoice {
  readonly formats: readonly SplatFormat[];
  /** Places in the list of levels. */
  readonly levels: readonly number[];
  readonly up: UpAxis;
}

export interface SplatExportLevel {
  readonly label: string;
  readonly count: number;
}

const FORMATS: Readonly<Record<SplatFormat, readonly [string, string]>> = {
  spz: ['SPZ', 'Small; for the web, games and most splat viewers'],
  ply: ['PLY', 'Every tool reads it; large and without loss'],
  glb: ['GLB with splats', 'glTF with KHR_gaussian_splatting; other viewers show points'],
  mesh: ['GLB mesh', 'The usual model with its levels, to go with the splats: shape, collision, shadows']
};

export const megabytes = (bytes: number): string => (bytes < 1e5 ? `${Math.max(1, Math.round(bytes / 1e3))} KB` : `${(bytes / 1e6).toFixed(1)} MB`);

/** Asks which files of splats to save, and tells how large they are. */
export class SplatExportDialog {
  private readonly dialog = document.createElement('dialog');
  private levels: readonly SplatExportLevel[] = [];
  private sizeOf: (format: SplatFormat, level: number) => number | undefined = () => undefined;
  private up: UpAxis = 'y-down';
  private working = false;

  public constructor(parent: HTMLElement, onExport: (choice: SplatExportChoice) => void, onClose: () => void) {
    this.dialog.className = 'dialog export-dialog';
    this.dialog.setAttribute('aria-label', 'Export splats');
    this.dialog.innerHTML = `
      <header><h2>Export splats</h2><button class="icon-button" type="button" data-close aria-label="Close">${icon('close')}</button></header>
      <div class="dialog-body">
        <h3>Splats</h3>
        <div class="export-levels" data-levels aria-live="polite"></div>
        <h3>Files</h3>
        <div class="export-levels">${Object.entries(FORMATS)
          .map(([id, [label, note]]) => `
          <label class="export-level">
            <input type="checkbox" data-format value="${id}" ${id === 'spz' ? 'checked' : ''}>
            <span>${label}<small>${note}</small></span>
            <output></output>
          </label>`)
          .join('')}</div>
        <h3>Up in PLY files</h3>
        <div class="chips" role="radiogroup" aria-label="Up in PLY files">
          <button class="chip" type="button" role="radio" data-up="y-down">As scans (y down)</button>
          <button class="chip" type="button" role="radio" data-up="y-up">As here (y up)</button>
        </div>
        <p class="group-note">Most splat tools take PLY files for scans and turn them over. SPZ and GLB always have y up.</p>
        <p class="group-note">The light of the scene is part of the splats. Ground, plants, water and haze are not.</p>
        <button class="button is-primary" type="button" data-export>${icon('cube')}<span></span></button>
      </div>`;
    parent.append(this.dialog);
    this.dialog.addEventListener('change', () => this.refresh());
    this.dialog.addEventListener('close', onClose);
    this.dialog.addEventListener('click', ({ target }) => {
      const element = target as HTMLElement;
      const up = element.closest<HTMLElement>('[data-up]')?.dataset.up;
      if (up !== undefined) {
        this.up = up as UpAxis;
        this.refresh();
      } else if (element.closest('[data-export]') !== null) {
        onExport(this.choice());
      }
    });
  }

  public open(): void {
    if (!this.dialog.open) {
      this.dialog.showModal();
    }
    this.levels = [];
    this.tell('Making the splats…');
    this.setWorking(true);
  }

  public tell(text: string): void {
    const note = document.createElement('p');
    note.className = 'group-note';
    note.textContent = text;
    this.dialog.querySelector('[data-levels]')!.replaceChildren(note);
  }

  /** Offer levels; sizes that are not known yet may follow with `refresh`. */
  public show(levels: readonly SplatExportLevel[], sizeOf: (format: SplatFormat, level: number) => number | undefined): void {
    this.levels = levels;
    this.sizeOf = sizeOf;
    this.dialog.querySelector('[data-levels]')!.innerHTML = levels
      .map(({ label, count }, index) => `
        <label class="export-level">
          <input type="checkbox" data-level value="${index}" ${index === 0 ? 'checked' : ''}>
          <span>${label}</span>
          <output>${count.toLocaleString('en')} splats</output>
        </label>`)
      .join('');
    this.setWorking(false);
  }

  public setWorking(working: boolean): void {
    this.working = working;
    this.refresh();
  }

  public close(): void {
    this.dialog.close();
  }

  public refresh(): void {
    const { formats, levels } = this.choice();
    for (const chip of this.dialog.querySelectorAll<HTMLElement>('[data-up]')) {
      chip.setAttribute('aria-checked', String(chip.dataset.up === this.up));
    }
    let sum = 0;
    let known = true;
    for (const box of this.dialog.querySelectorAll<HTMLInputElement>('[data-format]')) {
      const format = box.value as SplatFormat;
      const sizes = (format === 'mesh' ? [0] : levels).map((level) => this.sizeOf(format, level));
      const size = sizes.includes(undefined) || sizes.length === 0 ? undefined : (sizes as number[]).reduce((total, value) => total + value, 0);
      box.closest('.export-level')!.querySelector('output')!.textContent = size === undefined ? (this.levels.length > 0 ? '…' : '') : megabytes(size);
      if (formats.includes(format)) {
        known &&= size !== undefined;
        sum += size ?? 0;
      }
    }
    const button = this.dialog.querySelector<HTMLButtonElement>('[data-export]')!;
    const ready = formats.length > 0 && (levels.length > 0 || formats.every((format) => format === 'mesh'));
    button.disabled = this.working || !ready;
    button.querySelector('span')!.textContent = this.working ? 'Working…' : ready ? `Save${known ? ` ${megabytes(sum)}` : ''}` : 'Choose a file';
  }

  private choice(): SplatExportChoice {
    const values = (selector: string): string[] => [...this.dialog.querySelectorAll<HTMLInputElement>(`${selector}:checked`)].map(({ value }) => value);
    return { formats: values('[data-format]') as SplatFormat[], levels: values('[data-level]').map(Number), up: this.up };
  }
}
