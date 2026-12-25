import type { WalkState } from '../engine/WalkMode';
import { icon } from './icons';
import { escapeHtml } from '../utils/html';

const STICK_REACH = 42;
const RUN_THRESHOLD = 0.85;
const MOVE_KEYS: Record<string, readonly [number, number]> = {
  KeyW: [0, 1],
  ArrowUp: [0, 1],
  KeyS: [0, -1],
  ArrowDown: [0, -1],
  KeyA: [-1, 0],
  ArrowLeft: [-1, 0],
  KeyD: [1, 0],
  ArrowRight: [1, 0]
};

export interface WalkCommands {
  steer(x: number, z: number, run: boolean): void;
  jump(): void;
  watch(): void;
  analyse(): void;
  restart(): void;
}

/** On-screen walking controls and the pilot's report. */
export class WalkPanel {
  private readonly host: HTMLElement;
  private readonly keys = new Set<string>();
  private readonly listeners = new AbortController();
  private resultKey = '';

  public constructor(
    parent: HTMLElement,
    private readonly commands: WalkCommands
  ) {
    this.host = document.createElement('div');
    this.host.className = 'walk-panel';
    this.host.innerHTML = `
      <div class="walk-report">
        <div class="walk-actions">
          <button class="button" data-walk="analyse" title="Run the whole course at once">Analyse</button>
          <button class="button" data-walk="watch" title="Watch the pilot walk the course">Watch</button>
          <button class="icon-button" type="button" data-walk="restart" title="Back to the start" aria-label="Back to the start">${icon('reset')}</button>
        </div>
        <p class="walk-readout" data-role="readout"></p>
        <div data-role="results"></div>
      </div>
      <p class="walk-help">WASD or arrows to walk, Shift to run, Space to jump, drag to look</p>
      <div class="walk-stick" data-role="stick" aria-label="Movement stick"><span></span></div>
      <button class="walk-jump" data-walk="jump" aria-label="Jump">Jump</button>
    `;
    parent.append(this.host);
    this.host.addEventListener('pointerdown', (event) => {
      if (this.actionOf(event) === 'jump') {
        this.commands.jump();
      }
    });
    this.host.addEventListener('click', (event) => {
      const action = this.actionOf(event);
      if (action === 'watch' || action === 'analyse' || action === 'restart') {
        this.commands[action]();
      }
    });
    this.bindKeys();
    this.bindStick();
  }

  public show(state: WalkState): void {
    this.element('readout').textContent = [
      ...(state.driver === 'pilot' ? ['Pilot walking'] : []),
      `${state.speed.toFixed(1)} m/s`,
      state.grounded ? `slope ${Math.round(state.slope)}°` : 'in the air',
      `height ${state.height.toFixed(1)} m`
    ].join(' · ');
    for (const action of ['analyse', 'watch']) {
      this.host.querySelector<HTMLElement>(`[data-walk="${action}"]`)?.toggleAttribute('hidden', !state.hasCourse);
    }
    const key = `${state.results.length}:${state.results.filter(({ passed }) => passed).length}`;
    if (key !== this.resultKey) {
      this.resultKey = key;
      this.renderResults(state);
    }
  }

  public dispose(): void {
    this.listeners.abort();
    this.host.remove();
  }

  private element(role: string): HTMLElement {
    const found = this.host.querySelector<HTMLElement>(`[data-role="${role}"]`);
    if (found === null) {
      throw new Error(`Walk panel has no "${role}" element.`);
    }
    return found;
  }

  private actionOf(event: Event): string | undefined {
    return (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-walk]')?.dataset.walk;
  }

  private renderResults({ results, total }: WalkState): void {
    const passed = results.filter((leg) => leg.passed).length;
    const onTrail = results[0]?.platform.section === 'trail';
    this.element('results').innerHTML =
      results.length === 0
        ? ''
        : `
      <p class="walk-summary"><strong>${passed} of ${results.length} ${onTrail ? 'stretches' : 'platforms'} passed</strong>${results.length < total ? `, ${total - results.length} to go` : ''}</p>
      <div class="walk-table">
        <table class="performance-table">
          <thead><tr><th>${onTrail ? 'Trail' : 'Platform'}</th><th>Result</th><th>Time</th><th>Jumps</th><th>Steepest</th></tr></thead>
          <tbody>${results
            .map(
              (leg) => `
            <tr>
              <td>${escapeHtml(leg.platform.label)}</td>
              <td class="${leg.passed ? 'is-passed' : 'is-failed'}">${leg.passed ? '✓ Pass' : '✕ Fail'}</td>
              <td>${leg.seconds.toFixed(1)} s</td>
              <td>${leg.jumps}</td>
              <td>${Math.round(leg.steepest)}°</td>
            </tr>`
            )
            .join('')}
          </tbody>
        </table>
      </div>`;
  }

  private bindKeys(): void {
    const { signal } = this.listeners;
    const steer = (run: boolean): void => {
      let x = 0;
      let z = 0;
      for (const key of this.keys) {
        x += MOVE_KEYS[key][0];
        z += MOVE_KEYS[key][1];
      }
      this.commands.steer(x, z, run);
    };
    window.addEventListener(
      'keydown',
      (event) => {
        if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) {
          return;
        }
        if (event.code === 'Space') {
          event.preventDefault();
          if (!event.repeat) {
            this.commands.jump();
          }
        } else if (event.code in MOVE_KEYS) {
          event.preventDefault();
          this.keys.add(event.code);
          steer(event.shiftKey);
        } else if (event.key === 'Shift' && this.keys.size > 0) {
          steer(true);
        }
      },
      { signal }
    );
    window.addEventListener(
      'keyup',
      (event) => {
        if (this.keys.delete(event.code) || (event.key === 'Shift' && this.keys.size > 0)) {
          steer(event.shiftKey);
        }
      },
      { signal }
    );
    window.addEventListener(
      'blur',
      () => {
        this.keys.clear();
        this.commands.steer(0, 0, false);
      },
      { signal }
    );
  }

  private bindStick(): void {
    const stick = this.element('stick');
    const knob = stick.querySelector('span') as HTMLElement;
    const move = (event: PointerEvent): void => {
      const bounds = stick.getBoundingClientRect();
      const dx = event.clientX - (bounds.left + bounds.width / 2);
      const dy = event.clientY - (bounds.top + bounds.height / 2);
      const length = Math.hypot(dx, dy) || 1;
      const reach = Math.min(1, length / STICK_REACH);
      const x = (dx / length) * reach;
      const z = (-dy / length) * reach;
      knob.style.transform = `translate(${x * STICK_REACH}px, ${-z * STICK_REACH}px)`;
      this.commands.steer(x, z, reach > RUN_THRESHOLD);
    };
    const release = (): void => {
      knob.style.transform = '';
      this.commands.steer(0, 0, false);
    };
    stick.addEventListener('pointerdown', (event) => {
      stick.setPointerCapture(event.pointerId);
      move(event);
    });
    stick.addEventListener('pointermove', (event) => {
      if (stick.hasPointerCapture(event.pointerId)) {
        move(event);
      }
    });
    stick.addEventListener('pointerup', release);
    stick.addEventListener('pointercancel', release);
  }
}
