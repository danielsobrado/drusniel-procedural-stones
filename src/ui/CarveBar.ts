import type { Carve } from '../world/stones/carve/Carve';
import { CARVE_KINDS, CARVING_CONFIG, type CarveKind, type CarveNumber } from '../config/carvingConfig';
import { LAB_CONFIG } from '../config/labConfig';
import { escapeHtml } from '../utils/html';
import { icon, isIconName } from './icons';
import type { RangeControl } from './ParameterCatalog';
import { scrubField, ScrubFields, syncScrubField } from './ScrubFields';

export interface CarveBarCallbacks {
  onKind(kind: CarveKind): void;
  onSuggest(): void;
  /** `done` once the slider is let go. */
  onNumber(key: CarveNumber, value: number, done: boolean): void;
  onRemove(): void;
  onDone(): void;
}

const NUMBERS: readonly CarveNumber[] = ['width', 'height', 'depth', 'turn'];

const BARS: readonly RangeControl[] = NUMBERS.map((id) => {
  const range = LAB_CONFIG.carve[id];
  // The numbers belong to the picked carving, which the host knows.
  return { id, label: id, range, type: 'range', reason: 'viewport', read: () => range.default, write: () => undefined };
});

/** Kinds of carving and the numbers of the picked one, laid over the viewport. */
export class CarveBar {
  private readonly bar = document.createElement('div');
  private carve: Carve | undefined;

  public constructor(parent: HTMLElement, private readonly callbacks: CarveBarCallbacks) {
    this.bar.className = 'sculpt-bar carve-bar';
    this.bar.setAttribute('role', 'toolbar');
    this.bar.setAttribute('aria-label', 'Carving');
    this.bar.innerHTML = `
      <p class="carve-hint" role="status"></p>
      <div class="sculpt-settings">
        <div class="carve-numbers">${BARS.map(scrubField).join('')}</div>
        <div class="sculpt-actions">
          <button class="button" type="button" data-carve="suggest">${icon('dice')}Suggest</button>
          <button class="icon-button" type="button" data-carve="remove" aria-label="Fill it in again" title="Fill it in again">${icon('trash')}</button>
          <button class="button is-primary" type="button" data-carve="done">Done</button>
        </div>
      </div>
      <div class="sculpt-tools" role="radiogroup" aria-label="What to carve">
        ${CARVE_KINDS.map((kind) => {
          const { label, hint } = CARVING_CONFIG.kinds[kind];
          return `<button class="tab" type="button" role="radio" data-carve-kind="${kind}" title="${escapeHtml(hint)}">${icon(isIconName(kind) ? kind : 'sculpt')}<span>${escapeHtml(label)}</span></button>`;
        }).join('')}
      </div>`;
    parent.append(this.bar);
    new ScrubFields(this.bar, {
      control: (id) => BARS.find((bar) => bar.id === id),
      value: ({ id }) => this.carve?.[id as CarveNumber] ?? 0,
      change: ({ id }, value, done) => this.callbacks.onNumber(id as CarveNumber, value, done),
      reset: ({ id }) => this.carve && this.callbacks.onNumber(id as CarveNumber, CARVING_CONFIG.kinds[this.carve.kind].start[id as CarveNumber], true)
    });
    this.bar.addEventListener('click', ({ target }) => this.click(target as HTMLElement));
  }

  public render(kind: CarveKind, carve: Carve | undefined): void {
    this.carve = carve;
    for (const button of this.bar.querySelectorAll<HTMLElement>('[data-carve-kind]')) {
      button.setAttribute('aria-checked', String(button.dataset.carveKind === kind));
    }
    const { hint } = CARVING_CONFIG.kinds[kind];
    this.bar.querySelector('.carve-hint')!.textContent = carve === undefined ? hint : 'Drag its dot to move it, the dot on the ring to size it.';
    (this.bar.querySelector('[data-carve="remove"]') as HTMLButtonElement).disabled = carve === undefined;
    (this.bar.querySelector('.carve-numbers') as HTMLElement).hidden = carve === undefined;
    for (const control of BARS) {
      const field = this.bar.querySelector<HTMLElement>(`[data-field="${control.id}"]`)!;
      const key = control.id as CarveNumber;
      const label = carve && CARVING_CONFIG.kinds[carve.kind].sliders[key];
      field.hidden = label === undefined;
      if (carve !== undefined && label !== undefined) {
        field.querySelector('.field-label')!.textContent = label;
        field.setAttribute('aria-label', label);
        syncScrubField(field, control, carve[key], CARVING_CONFIG.kinds[carve.kind].start[key]);
      }
    }
  }

  private click(target: HTMLElement): void {
    const kind = target.closest<HTMLElement>('[data-carve-kind]')?.dataset.carveKind;
    if (kind !== undefined) {
      this.callbacks.onKind(kind as CarveKind);
      return;
    }
    switch (target.closest<HTMLElement>('[data-carve]')?.dataset.carve) {
      case 'suggest':
        this.callbacks.onSuggest();
        break;
      case 'remove':
        this.callbacks.onRemove();
        break;
      case 'done':
        this.callbacks.onDone();
        break;
    }
  }
}
