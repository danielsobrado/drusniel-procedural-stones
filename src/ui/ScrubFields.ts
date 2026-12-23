import { escapeHtml } from '../utils/html';
import { formatValue, snapToRange, type RangeControl } from './ParameterCatalog';

const DRAG_THRESHOLD = 5;
const DOUBLE_TAP_MS = 320;
const FINE_DRAG = 0.2;
const PAGE_STEPS = 10;

export interface ScrubHost {
  control(id: string): RangeControl | undefined;
  value(control: RangeControl): number;
  change(control: RangeControl, value: number, commit: boolean): void;
  reset(control: RangeControl): void;
}

interface Drag {
  readonly field: HTMLElement;
  readonly control: RangeControl;
  readonly pointerId: number;
  readonly startX: number;
  readonly startY: number;
  readonly onValue: boolean;
  lastX: number;
  value: number;
  moving: boolean;
}

/** Markup of one value bar: drag to change, tap the number to type, double-tap to reset. */
export function scrubField(control: RangeControl): string {
  const { id, label, range } = control;
  return `
    <div class="field value-bar" data-field="${id}" role="slider" tabindex="0"
      aria-label="${escapeHtml(label)}" aria-valuemin="${range.min}" aria-valuemax="${range.max}">
      <span class="value-base" aria-hidden="true"></span>
      <span class="field-label">${escapeHtml(label)}</span>
      <span class="field-value" data-role="value"></span>
    </div>`;
}

/** Show a value on its bar, with a tick where the preset had it. */
export function syncScrubField(
  field: HTMLElement,
  { range }: RangeControl,
  value: number,
  base: number
): void {
  const share = (amount: number): string =>
    `${(((amount - range.min) / (range.max - range.min)) * 100).toFixed(2)}%`;
  const text = formatValue(value, range);
  field.style.setProperty('--fill', share(value));
  field.style.setProperty('--base', share(base));
  field.classList.toggle('is-changed', value !== base);
  field.setAttribute('aria-valuenow', String(value));
  const label = field.querySelector('[data-role="value"]');
  if (label !== null && label.querySelector('input') === null) {
    label.textContent = text;
  }
}

/** Pointer, keyboard and typing behaviour for every value bar inside an element. */
export class ScrubFields {
  private drag: Drag | null = null;
  /** Bar changed by arrow keys that are still held. */
  private keyed: RangeControl | null = null;
  private lastTap = { field: null as HTMLElement | null, at: 0 };

  public constructor(
    element: HTMLElement,
    private readonly host: ScrubHost
  ) {
    element.addEventListener('pointerdown', (event) => this.begin(event));
    element.addEventListener('pointermove', (event) => this.move(event));
    element.addEventListener('pointerup', (event) => this.end(event));
    element.addEventListener('pointercancel', (event) => this.end(event, true));
    element.addEventListener('keydown', (event) => this.key(event));
    element.addEventListener('keyup', () => this.settleKeys());
    element.addEventListener('focusout', () => this.settleKeys());
  }

  /** True while a finger is changing a value. */
  public get active(): boolean {
    return this.drag?.moving === true;
  }

  private find(event: Event): { field: HTMLElement; control: RangeControl } | null {
    const field = (event.target as HTMLElement).closest<HTMLElement>('.value-bar');
    const control = field === null ? undefined : this.host.control(field.dataset.field ?? '');
    return field === null || control === undefined ? null : { field, control };
  }

  private begin(event: PointerEvent): void {
    if (this.drag !== null || event.button !== 0 || event.target instanceof HTMLInputElement) {
      return;
    }
    const found = this.find(event);
    if (found === null) {
      return;
    }
    this.drag = {
      ...found,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      lastX: event.clientX,
      onValue: (event.target as HTMLElement).closest('[data-role="value"]') !== null,
      value: this.host.value(found.control),
      moving: false
    };
  }

  private move(event: PointerEvent): void {
    const { drag } = this;
    if (drag === null || drag.pointerId !== event.pointerId) {
      return;
    }
    if (!drag.moving) {
      const across = Math.abs(event.clientX - drag.startX);
      if (across < DRAG_THRESHOLD || across < Math.abs(event.clientY - drag.startY)) {
        return;
      }
      drag.moving = true;
      drag.lastX = event.clientX;
      drag.field.setPointerCapture(event.pointerId);
      drag.field.classList.add('is-dragging');
    }
    const { min, max } = drag.control.range;
    const travel = (event.clientX - drag.lastX) / drag.field.clientWidth;
    drag.lastX = event.clientX;
    drag.value += travel * (max - min) * (event.shiftKey ? FINE_DRAG : 1);
    drag.value = Math.min(max, Math.max(min, drag.value));
    this.apply(drag, false);
  }

  private end(event: PointerEvent, cancelled = false): void {
    const { drag } = this;
    if (drag === null || drag.pointerId !== event.pointerId) {
      return;
    }
    this.drag = null;
    drag.field.classList.remove('is-dragging');
    if (drag.moving) {
      this.apply(drag, true);
    } else if (!cancelled) {
      this.tap(drag, event.timeStamp);
    }
  }

  private apply({ control, value }: Drag, commit: boolean): void {
    const snapped = snapToRange(value, control.range);
    if (commit || snapped !== this.host.value(control)) {
      this.host.change(control, snapped, commit);
    }
  }

  private tap({ field, control, onValue }: Drag, at: number): void {
    if (onValue) {
      this.type(field, control);
      return;
    }
    if (this.lastTap.field === field && at - this.lastTap.at < DOUBLE_TAP_MS) {
      this.lastTap = { field: null, at: 0 };
      this.host.reset(control);
      return;
    }
    this.lastTap = { field, at };
  }

  private type(field: HTMLElement, control: RangeControl): void {
    const slot = field.querySelector<HTMLElement>('[data-role="value"]');
    if (slot === null || slot.querySelector('input') !== null) {
      return;
    }
    const input = document.createElement('input');
    input.type = 'text';
    input.inputMode = control.range.min < 0 ? 'text' : 'decimal';
    input.enterKeyHint = 'done';
    input.setAttribute('aria-label', control.label);
    input.value = formatValue(this.host.value(control), control.range);
    slot.replaceChildren(input);
    input.select();
    let accepted = true;
    input.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.key === 'Enter' || event.key === 'Escape') {
        accepted = event.key === 'Enter';
        input.blur();
      }
    });
    input.addEventListener(
      'blur',
      () => {
        const typed = Number(input.value.trim().replace(',', '.'));
        const present = this.host.value(control);
        const valid = accepted && input.value.trim() !== '' && Number.isFinite(typed);
        slot.textContent = formatValue(present, control.range);
        this.host.change(control, valid ? snapToRange(typed, control.range) : present, true);
      },
      { once: true }
    );
  }

  private settleKeys(): void {
    const { keyed } = this;
    this.keyed = null;
    if (keyed !== null) {
      this.host.change(keyed, this.host.value(keyed), true);
    }
  }

  private key(event: KeyboardEvent): void {
    const found = this.find(event);
    if (found === null || event.target !== found.field) {
      return;
    }
    const { field, control } = found;
    const { step } = control.range;
    const moves: Record<string, number> = {
      ArrowRight: step,
      ArrowUp: step,
      ArrowLeft: -step,
      ArrowDown: -step,
      PageUp: step * PAGE_STEPS,
      PageDown: -step * PAGE_STEPS
    };
    if (event.key in moves) {
      const next = this.host.value(control) + moves[event.key] * (event.shiftKey ? PAGE_STEPS : 1);
      this.host.change(control, snapToRange(next, control.range), false);
      this.keyed = control;
    } else if (event.key === 'Enter') {
      this.type(field, control);
    } else if (event.key === 'Backspace' || event.key === 'Delete') {
      this.host.reset(control);
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  }
}
