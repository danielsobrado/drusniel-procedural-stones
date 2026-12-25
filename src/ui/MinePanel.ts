import { MATERIAL_CONFIG } from '../config/materialConfig';
import { weakness } from '../mine/toolStrength';
import { MINING_CONFIG } from '../config/miningConfig';
import type { MineView } from '../mine/MineMode';
import type { MineSettings } from '../mine/MineSettings';
import { escapeHtml } from '../utils/html';
import { icon, isIconName } from './icons';
import type { RangeControl } from './ParameterCatalog';
import { scrubField, ScrubFields, syncScrubField } from './ScrubFields';

type Bar = 'slow' | 'explode' | 'seed' | 'volume';

export interface MinePanelCallbacks {
  onChange(change: Partial<MineSettings>): void;
  onCollect(): void;
  onReset(): void;
  onExport(): void;
}

const RADIUS = 17;
const AROUND = RADIUS * 2 * Math.PI;
const COMPACT = '(max-width: 1023px), (max-height: 499px)';
const SAY_MS = 2600;

function bar(id: Bar, label: string, range: RangeControl['range']): RangeControl {
  // These settings live in the panel, not in the project.
  return { id, label, range, type: 'range', reason: 'viewport', read: () => range.default, write: () => undefined };
}

const BARS: readonly RangeControl[] = [
  ...(['explode', 'slow', 'seed'] as const).map((id) => {
    const { label, ...range } = MINING_CONFIG.controls[id];
    return bar(id, label, range);
  }),
  bar('volume', 'Volume', MINING_CONFIG.sound.volume)
];

/** Tools, progress and what was won, with the finer settings in a card of their own. */
export class MinePanel {
  private readonly dock = document.createElement('div');
  private readonly card = document.createElement('section');
  private settings: MineSettings;
  private broken = false;
  private words = { title: 'Tap a rock', detail: 'Hold to keep going' };
  private saying = 0;

  public constructor(parent: HTMLElement, settings: MineSettings, private readonly callbacks: MinePanelCallbacks) {
    this.settings = settings;
    this.dock.className = 'mine-dock';
    this.dock.innerHTML = `
      <div class="mine-status">
        <svg class="mine-ring" viewBox="0 0 40 40" role="img" aria-label="Damage"><circle cx="20" cy="20" r="${RADIUS}"/><circle class="mine-ring-fill" cx="20" cy="20" r="${RADIUS}" stroke-dasharray="${AROUND}" stroke-dashoffset="${AROUND}"/><text x="20" y="24">0</text></svg>
        <div class="mine-words" role="status"><strong></strong><small></small></div>
        <button class="mine-count" type="button" data-mine="collect" title="Pick up all that glows (C)" aria-label="Pick up all">${icon('gather')}<span>0</span></button>
        <button class="icon-button" type="button" data-mine="reset" title="Make every rock whole" aria-label="Reset">${icon('reset')}</button>
        <button class="icon-button" type="button" data-mine="settings" title="Mining settings" aria-label="Mining settings" aria-controls="mine-settings">${icon('sliders')}</button>
      </div>
      <div class="mine-tools" role="radiogroup" aria-label="Tool">${Object.entries(MATERIAL_CONFIG.tools)
        .map(([key, { label }], index) => `
        <button class="tab" type="button" role="radio" data-mine-tool="${key}" title="${escapeHtml(label)} (${index + 1})">
          ${icon(isIconName(key) ? key : 'chip')}<span>${escapeHtml(label)}</span>
        </button>`)
        .join('')}</div>`;
    this.card.className = 'mine-settings';
    this.card.id = 'mine-settings';
    this.card.setAttribute('aria-label', 'Mining settings');
    this.card.innerHTML = `
      <p class="fact"><span>Material</span><output data-role="material"></output></p>
      <p class="fact"><span>Hardness</span><output data-role="hardness"></output></p>
      ${BARS.map(scrubField).join('')}
      <label class="field toggle-field"><span class="field-label">Sound</span><input class="switch" type="checkbox" role="switch" data-mine-switch="sound"></label>
      <label class="field toggle-field"><span class="field-label">Collision hulls</span><input class="switch" type="checkbox" role="switch" data-mine-switch="hulls"></label>
      <label class="field toggle-field"><span class="field-label">Mine trails and homes</span><input class="switch" type="checkbox" role="switch" data-mine-switch="free"></label>
      <button class="button" type="button" data-mine="export">${icon('cube')}Export mined rock (GLB)</button>`;
    this.card.hidden = window.matchMedia(COMPACT).matches;
    parent.append(this.card, this.dock);
    new ScrubFields(this.card, {
      control: (id) => BARS.find((control) => control.id === id),
      value: ({ id }) => this.settings[id as Bar],
      change: ({ id }, value) => this.callbacks.onChange({ [id]: value }),
      reset: ({ id, range }) => this.callbacks.onChange({ [id]: range.default })
    });
    this.dock.addEventListener('click', (event) => this.click(event));
    this.card.addEventListener('click', (event) => this.click(event));
    this.card.addEventListener('change', (event) => this.pick(event));
    this.dock.querySelector('.mine-tools')?.addEventListener('keydown', (event) => this.step(event as KeyboardEvent));
    this.show(settings);
    this.speak();
  }

  public show(settings: MineSettings): void {
    this.settings = settings;
    for (const button of this.dock.querySelectorAll<HTMLElement>('[data-mine-tool]')) {
      const chosen = button.dataset.mineTool === settings.tool;
      button.setAttribute('aria-checked', String(chosen));
      button.tabIndex = chosen ? 0 : -1;
    }
    for (const control of BARS) {
      const field = this.card.querySelector<HTMLElement>(`[data-field="${control.id}"]`)!;
      syncScrubField(field, control, settings[control.id as Bar], control.range.default);
      field.classList.toggle('is-idle', control.id === 'explode' && !this.broken);
    }
    for (const input of this.card.querySelectorAll<HTMLInputElement>('[data-mine-switch]')) {
      input.checked = settings[input.dataset.mineSwitch as 'sound' | 'hulls' | 'free'];
    }
    this.dock.querySelector('[data-mine="settings"]')!.setAttribute('aria-expanded', String(!this.card.hidden));
  }

  /** Say what the rock is, which bears ore when its host is another material. */
  public describe(host: string, material: string): void {
    const { hardness, tier, label } = MATERIAL_CONFIG.materials[host];
    const weakest = Object.values(MATERIAL_CONFIG.tools).filter((tool) => tool.tier >= tier).sort((a, b) => a.tier - b.tier)[0];
    for (const button of this.dock.querySelectorAll<HTMLElement>('[data-mine-tool]')) {
      const tool = button.dataset.mineTool!;
      const weak = weakness(tool, host);
      button.setAttribute('aria-disabled', String(weak !== undefined));
      button.title = weak ?? `${MATERIAL_CONFIG.tools[tool].label} (${Object.keys(MATERIAL_CONFIG.tools).indexOf(tool) + 1})`;
    }
    this.card.querySelector('[data-role="material"]')!.textContent = host === material ? label : `${label} with ${MATERIAL_CONFIG.materials[material].label.toLowerCase()}`;
    this.card.querySelector('[data-role="hardness"]')!.textContent = `${hardness.toFixed(2)} × granite, from ${weakest?.label.toLowerCase() ?? 'no tool'}`;
  }

  public view({ tally, target, progress, pieces, pickups }: MineView): void {
    const share = Math.round(progress * 100);
    this.dock.querySelector<SVGElement>('.mine-ring-fill')!.style.strokeDashoffset = String(AROUND * (1 - progress));
    this.dock.querySelector('.mine-ring text')!.textContent = String(share);
    this.dock.querySelector('.mine-ring')!.setAttribute('aria-label', `Damage ${share} percent`);
    const won = tally.filter(({ count }) => count > 0).map(({ label, count }) => `${count} ${label.toLowerCase()}`).join(', ');
    this.words = {
      title: won === '' ? (target === '' ? 'Tap a rock' : `${target}, ${share}% broken`) : `Won ${won}`,
      detail: pieces + pickups === 0 ? 'Hold to keep going' : `${pieces} to break, ${pickups} to pick up`
    };
    const count = this.dock.querySelector<HTMLButtonElement>('.mine-count')!;
    count.classList.toggle('has-pickups', pickups > 0);
    count.disabled = pickups === 0;
    count.querySelector('span')!.textContent = String(pickups);
    if (this.broken !== pieces + pickups > 0) {
      this.broken = pieces + pickups > 0;
      this.show(this.settings);
    }
    this.speak();
  }

  /** Say something for a moment in place of the usual words. */
  public say(message: string): void {
    window.clearTimeout(this.saying);
    this.write(this.words.title, message);
    this.saying = window.setTimeout(() => {
      this.saying = 0;
      this.speak();
    }, SAY_MS);
  }

  private speak(): void {
    if (this.saying === 0) {
      this.write(this.words.title, this.words.detail);
    } else {
      this.write(this.words.title, null);
    }
  }

  private write(title: string, detail: string | null): void {
    const [strong, small] = [this.dock.querySelector('.mine-words strong')!, this.dock.querySelector('.mine-words small')!];
    if (strong.textContent !== title) {
      strong.textContent = title;
    }
    if (detail !== null && small.textContent !== detail) {
      small.textContent = detail;
    }
  }

  private click(event: Event): void {
    const button = (event.target as HTMLElement).closest<HTMLElement>('button');
    const tool = button?.dataset.mineTool;
    if (tool !== undefined) {
      this.callbacks.onChange({ tool });
      return;
    }
    switch (button?.dataset.mine) {
      case 'collect':
        this.callbacks.onCollect();
        break;
      case 'reset':
        this.callbacks.onReset();
        break;
      case 'export':
        this.callbacks.onExport();
        break;
      case 'settings':
        this.card.hidden = !this.card.hidden;
        this.show(this.settings);
        break;
    }
  }

  private pick({ target }: Event): void {
    if (target instanceof HTMLInputElement && target.dataset.mineSwitch !== undefined) {
      this.callbacks.onChange({ [target.dataset.mineSwitch]: target.checked });
    }
  }

  /** Arrow keys go through the tools, as in any group of radio buttons. */
  private step(event: KeyboardEvent): void {
    const way = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (way !== undefined) {
      event.preventDefault();
      const tools = [...this.dock.querySelectorAll<HTMLElement>('[data-mine-tool]:not([aria-disabled="true"])')].map(({ dataset }) => dataset.mineTool!);
      const tool = tools[(tools.indexOf(this.settings.tool) + way + tools.length) % tools.length];
      this.callbacks.onChange({ tool });
      this.dock.querySelector<HTMLElement>(`[data-mine-tool="${tool}"]`)?.focus();
    }
  }

  public dispose(): void {
    window.clearTimeout(this.saying);
    this.dock.remove();
    this.card.remove();
  }
}
