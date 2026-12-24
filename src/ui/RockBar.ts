import { icon } from './icons';

export interface RockBarCallbacks {
  /** Go to the next rock, or with -1 to the one before. */
  onStep(direction: 1 | -1): void;
  onOpen(): void;
}

/** The picked rock, or null while none is. */
export interface PickedRock {
  /** Counted from 1. */
  readonly number: number;
  readonly own: boolean;
}

/** Names the picked rock over the viewport and steps through the others. */
export class RockBar {
  private readonly bar = document.createElement('div');
  private readonly name: HTMLElement;
  private readonly detail: HTMLElement;

  public constructor(host: HTMLElement, callbacks: RockBarCallbacks) {
    this.bar.className = 'rock-bar';
    this.bar.setAttribute('role', 'group');
    this.bar.setAttribute('aria-label', 'Rocks');
    this.bar.hidden = true;
    this.bar.innerHTML = `
      <button class="icon-button is-back" type="button" data-rock-step="-1" aria-label="Previous rock" title="Previous rock">${icon('chevron')}</button>
      <button class="rock-name" type="button" title="Choose its pieces" aria-live="polite">
        <strong></strong><small></small>
      </button>
      <button class="icon-button" type="button" data-rock-step="1" aria-label="Next rock" title="Next rock">${icon('chevron')}</button>`;
    this.name = this.bar.querySelector('strong') as HTMLElement;
    this.detail = this.bar.querySelector('small') as HTMLElement;
    this.bar.addEventListener('click', (event) => {
      const button = (event.target as HTMLElement).closest('button');
      const step = button?.dataset.rockStep;
      if (step !== undefined) {
        callbacks.onStep(Number(step) as 1 | -1);
      } else if (button != null) {
        callbacks.onOpen();
      }
    });
    host.append(this.bar);
  }

  public hide(): void {
    this.bar.hidden = true;
  }

  public show(picked: PickedRock | null, count: number, ownKits: number): void {
    this.bar.hidden = false;
    this.bar.classList.toggle('is-own', picked?.own === true);
    this.name.textContent = picked === null ? 'Tap a rock' : `Rock ${picked.number} of ${count}`;
    this.detail.textContent =
      picked === null
        ? `${ownKits} of ${count} with a kit of their own`
        : picked.own
          ? 'Kit of its own'
          : 'Same as the scene';
  }
}
