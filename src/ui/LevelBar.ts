import type { LevelChoice } from '../engine/LevelView';
import { icon } from './icons';

export interface LevelBarCallbacks {
  onChoose(choice: LevelChoice): void;
  onClose(): void;
}

/** Picks the level of detail on stage, laid over the viewport. */
export class LevelBar {
  private readonly bar = document.createElement('div');

  public constructor(parent: HTMLElement, callbacks: LevelBarCallbacks) {
    this.bar.className = 'level-bar';
    this.bar.setAttribute('role', 'toolbar');
    this.bar.setAttribute('aria-label', 'Level of detail on stage');
    this.bar.hidden = true;
    this.bar.innerHTML = `
      <div class="segmented" role="group" aria-label="Level"></div>
      <button class="icon-button" type="button" data-level="close" aria-label="Leave the level preview" title="Leave the level preview">${icon('close')}</button>
      <output></output>`;
    parent.append(this.bar);
    this.bar.addEventListener('click', ({ target }) => {
      const level = (target as HTMLElement).closest<HTMLElement>('[data-level]')?.dataset.level;
      if (level === 'close') {
        callbacks.onClose();
      } else if (level !== undefined) {
        callbacks.onChoose(level === 'auto' ? 'auto' : Number(level));
      }
    });
  }

  /** Offer this many levels. */
  public open(count: number, choice: LevelChoice): void {
    const buttons = Array.from(
      { length: count },
      (_, index) => `<button type="button" data-level="${index}" aria-label="Level ${index + 1}">${index + 1}</button>`
    );
    this.bar.querySelector('.segmented')!.innerHTML =
      `${buttons.join('')}<button type="button" data-level="auto" title="The level that suits the distance">Auto</button>`;
    this.mark(choice);
    this.bar.hidden = false;
  }

  public mark(choice: LevelChoice): void {
    for (const button of this.bar.querySelectorAll<HTMLElement>('.segmented [data-level]')) {
      button.setAttribute('aria-pressed', String(button.dataset.level === String(choice)));
    }
  }

  public tell(text: string): void {
    this.bar.querySelector('output')!.textContent = text;
  }

  public close(): void {
    this.bar.hidden = true;
  }
}
