import type { ProjectState } from '../app/ProjectState';
import { startingPoint } from '../app/PresetDraft';
import { isDragTool, SCULPT_TOOLS, type SculptTool } from '../sculpt/SculptBrush';
import { escapeHtml } from '../utils/html';
import { icon, isIconName } from './icons';
import { BRUSH_CONTROLS, type RangeControl } from './ParameterCatalog';
import { scrubField, ScrubFields, syncScrubField } from './ScrubFields';

const STRENGTH = 'brush.strength';

export interface SculptBarCallbacks {
  onTool(tool: SculptTool): void;
  onBrush(control: RangeControl, value: number): void;
  onMirror(): void;
  /** Show the stone without its edits while held. */
  onOriginal(shown: boolean): void;
  onDone(): void;
}

/** Brushes and their settings, laid over the viewport while sculpting. */
export class SculptBar {
  private readonly bar = document.createElement('div');

  public constructor(
    parent: HTMLElement,
    private readonly project: () => ProjectState,
    private readonly callbacks: SculptBarCallbacks
  ) {
    this.bar.className = 'sculpt-bar';
    this.bar.setAttribute('role', 'toolbar');
    this.bar.setAttribute('aria-label', 'Sculpting');
    this.bar.innerHTML = `
      <div class="sculpt-settings">
        ${BRUSH_CONTROLS.map(scrubField).join('')}
        <div class="sculpt-actions">
          <button class="icon-button" type="button" data-sculpt="mirror" aria-label="Mirror left and right" title="Mirror left and right">${icon('mirror')}</button>
          <button class="icon-button" type="button" data-sculpt="original" aria-label="Hold to see the stone before sculpting" title="Hold to see the stone before sculpting">${icon('eye')}</button>
          <button class="button is-primary" type="button" data-sculpt="done">Done</button>
        </div>
      </div>
      <div class="sculpt-tools" role="radiogroup" aria-label="Brush">
        ${SCULPT_TOOLS.map(
          ({ id, label, hint }) => `
          <button class="tab" type="button" role="radio" data-sculpt-tool="${id}" title="${escapeHtml(hint)}">
            ${icon(isIconName(id) ? id : 'sculpt')}<span>${escapeHtml(label)}</span>
          </button>`
        ).join('')}
      </div>
    `;
    parent.append(this.bar);
    new ScrubFields(this.bar, {
      control: (id) => BRUSH_CONTROLS.find((control) => control.id === id),
      value: (control) => control.read(this.project()),
      change: (control, value) => this.callbacks.onBrush(control, value),
      reset: (control) => this.callbacks.onBrush(control, control.range.default)
    });
    this.bar.addEventListener('click', (event) => this.handleClick(event));
    this.bindOriginal();
  }

  public render(state: ProjectState): void {
    const { tool, symmetry } = state.sculpt;
    const start = startingPoint(state);
    for (const button of this.bar.querySelectorAll<HTMLElement>('[data-sculpt-tool]')) {
      button.setAttribute('aria-checked', String(button.dataset.sculptTool === tool));
    }
    this.button('mirror').setAttribute('aria-pressed', String(symmetry));
    (this.button('original') as HTMLButtonElement).disabled = state.sculptLayer === null;
    for (const control of BRUSH_CONTROLS) {
      const field = this.bar.querySelector<HTMLElement>(`[data-field="${control.id}"]`);
      if (field !== null) {
        syncScrubField(field, control, control.read(state), control.read(start));
        // A pull goes as far as the pointer, and a single vertex has no surroundings.
        field.hidden = control.id === STRENGTH ? isDragTool(tool) : tool === 'vertex';
      }
    }
  }

  private button(name: string): HTMLElement {
    return this.bar.querySelector(`[data-sculpt="${name}"]`) as HTMLElement;
  }

  private handleClick(event: Event): void {
    const target = event.target as HTMLElement;
    const tool = target.closest<HTMLElement>('[data-sculpt-tool]')?.dataset.sculptTool;
    if (tool !== undefined) {
      this.callbacks.onTool(tool as SculptTool);
      return;
    }
    const action = target.closest<HTMLElement>('[data-sculpt]')?.dataset.sculpt;
    if (action === 'mirror') {
      this.callbacks.onMirror();
    } else if (action === 'done') {
      this.callbacks.onDone();
    }
  }

  private bindOriginal(): void {
    const button = this.button('original');
    const show = (shown: boolean): void => {
      if (button.classList.toggle('is-held', shown) || !shown) {
        this.callbacks.onOriginal(shown);
      }
    };
    button.addEventListener('pointerdown', (event) => {
      button.setPointerCapture(event.pointerId);
      show(true);
    });
    for (const type of ['pointerup', 'pointercancel', 'blur']) {
      button.addEventListener(type, () => show(false));
    }
    button.addEventListener('contextmenu', (event) => event.preventDefault());
    button.addEventListener('keydown', (event) => {
      if (event.key === ' ' || event.key === 'Enter') {
        event.preventDefault();
        show(true);
      }
    });
    button.addEventListener('keyup', () => show(false));
  }
}
