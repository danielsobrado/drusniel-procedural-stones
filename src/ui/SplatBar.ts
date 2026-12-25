import { icon } from './icons';

export interface SplatBarCallbacks {
  onCancel(): void;
  onCompare(): void;
  /** Share of the picture left of the divider. */
  onDivide(share: number): void;
}

/** Tells how the making of splats goes on, and holds the divider between two looks. */
export class SplatBar {
  private readonly bar = document.createElement('div');
  private readonly divider = document.createElement('div');

  public constructor(private readonly host: HTMLElement, private readonly callbacks: SplatBarCallbacks) {
    this.bar.className = 'splat-bar';
    this.bar.setAttribute('role', 'group');
    this.bar.setAttribute('aria-label', 'Splats');
    this.bar.hidden = true;
    this.bar.innerHTML = `
      <output aria-live="polite"></output>
      <button class="icon-button" type="button" data-splat="compare" aria-label="Compare with the shader" title="Compare with the shader">${icon('compare')}</button>
      <button class="icon-button" type="button" data-splat="cancel" aria-label="Stop" title="Stop">${icon('close')}</button>
      <progress max="1" value="0"></progress>`;
    this.divider.className = 'splat-divider';
    this.divider.hidden = true;
    this.divider.tabIndex = 0;
    this.divider.setAttribute('role', 'slider');
    this.divider.setAttribute('aria-label', 'Divider between shader and splats');
    this.divider.setAttribute('aria-valuemin', '0');
    this.divider.setAttribute('aria-valuemax', '100');
    this.divider.innerHTML = '<span>Shader</span><i></i><span data-side></span>';
    host.append(this.bar, this.divider);
    this.bar.addEventListener('click', ({ target }) => {
      const action = (target as HTMLElement).closest<HTMLElement>('[data-splat]')?.dataset.splat;
      if (action === 'cancel') {
        callbacks.onCancel();
      } else if (action === 'compare') {
        callbacks.onCompare();
      }
    });
    this.divider.addEventListener('pointerdown', (event) => {
      this.divider.setPointerCapture(event.pointerId);
      event.preventDefault();
    });
    this.divider.addEventListener('pointermove', (event) => {
      if (this.divider.hasPointerCapture(event.pointerId)) {
        const { left, width } = this.host.getBoundingClientRect();
        this.divide((event.clientX - left) / width);
      }
    });
    this.divider.addEventListener('keydown', (event) => {
      const step = { ArrowLeft: -0.02, ArrowRight: 0.02 }[event.key];
      if (step !== undefined) {
        event.preventDefault();
        event.stopPropagation();
        this.divide(Number(this.divider.getAttribute('aria-valuenow')) / 100 + step);
      }
    });
  }

  public work(stage: string, share: number): void {
    this.show(stage, true);
    this.bar.querySelector('progress')!.value = share;
  }

  public rest(text: string): void {
    this.show(text, false);
  }

  public hide(): void {
    this.bar.hidden = true;
    this.compare(null);
  }

  /** Show the divider with the name of the look on its right, or put it away. */
  public compare(look: string | null, share = 0.5): void {
    this.divider.hidden = look === null;
    this.bar.querySelector('[data-splat="compare"]')!.setAttribute('aria-pressed', String(look !== null));
    if (look !== null) {
      this.divider.querySelector('[data-side]')!.textContent = look;
      this.divide(share);
    }
  }

  public dispose(): void {
    this.bar.remove();
    this.divider.remove();
  }

  private show(text: string, working: boolean): void {
    this.bar.hidden = false;
    this.bar.querySelector('output')!.textContent = text;
    this.bar.querySelector('progress')!.hidden = !working;
    this.bar.querySelector<HTMLElement>('[data-splat="cancel"]')!.hidden = !working;
    this.bar.querySelector<HTMLElement>('[data-splat="compare"]')!.hidden = working;
  }

  private divide(wanted: number): void {
    const share = Math.min(0.98, Math.max(0.02, wanted));
    this.divider.style.left = `${share * 100}%`;
    this.divider.setAttribute('aria-valuenow', String(Math.round(share * 100)));
    this.callbacks.onDivide(share);
  }
}
