import type { LabMode } from '../app/ProjectState';
import { INTERFACE_CONFIG, type InspectorTab } from '../config/interfaceConfig';
import { LAB_CONFIG } from '../config/labConfig';
import type { RendererStats, ViewInsets } from '../engine/LabRenderer';
import { escapeHtml } from '../utils/html';
import { creditLines, creditsMarkup } from './credits';
import { icon, isIconName, type IconName } from './icons';
import { Sheet } from './Sheet';
import { PRESET_MENU } from './PresetMenu';
import { sourceSwitch } from './SourceSwitch';
import type { SourceKind } from '../stones/RockSource';

/** Matches the compact layouts in layout.css. */
const COMPACT = '(max-width: 1023px), (max-height: 499px)';
const LOW = '(max-height: 499px) and (orientation: landscape)';

export type Panel = 'library' | InspectorTab;

export interface ShellElements {
  viewport: HTMLElement;
  library: HTMLElement;
  inspector: HTMLElement;
  projectInput: HTMLInputElement;
}

interface Command {
  readonly id: string;
  readonly label: string;
  readonly icon: IconName;
  readonly title?: string;
}

/** Mining works on what already stands on stage, so projects know nothing of it. */
export type StageMode = LabMode | 'mine';

const MODES: readonly { id: StageMode; label: string; title: string }[] = [
  { id: 'single', label: 'Stone', title: 'One stone' },
  { id: 'cluster', label: 'Cluster', title: 'A group of stones' },
  { id: 'field', label: 'Field', title: 'A streamed field of stones' },
  { id: 'walk', label: 'Walk', title: 'Walk on the stones' },
  { id: 'mine', label: 'Mine', title: 'Break the stones on stage' }
];

const TOOLS: readonly Command[] = [
  { id: 'sculpt', label: 'Sculpt', icon: 'sculpt', title: 'Shape the rock by hand (E)' },
  { id: 'reroll', label: 'Next seed', icon: 'dice', title: 'Next seed (R)' },
  { id: 'camera', label: 'Camera', icon: 'camera', title: 'Views and turntable' },
  { id: 'compare', label: 'Compare', icon: 'compare', title: 'Compare two versions' }
];

const MENU: readonly (readonly Command[])[] = [
  [
    { id: 'share-link', label: 'Share a link', icon: 'link' },
    { id: 'snapshot', label: 'Save picture', icon: 'image' },
    { id: 'export-glb', label: 'Export 3D model (GLB)', icon: 'cube' },
    { id: 'export-splats', label: 'Export splats (PLY, SPZ, GLB)', icon: 'cube' },
    { id: 'export-recipe', label: 'Export recipe for games (JSON)', icon: 'save' }
  ],
  [
    { id: 'open-project', label: 'Open project or preset', icon: 'open' },
    { id: 'save-project', label: 'Save project', icon: 'save' },
    { id: 'save-preset', label: 'Save stone as preset', icon: 'save' },
    { id: 'start-over', label: 'Start over', icon: 'reset' }
  ],
  [
    { id: 'performance', label: 'Performance', icon: 'gauge' },
    { id: 'help', label: 'Gestures and keys', icon: 'help' },
    { id: 'credits', label: 'Credits', icon: 'info' }
  ]
];

const VIEWS: readonly { readonly id: string; readonly label: string }[] = [
  { id: 'front', label: 'Front' },
  { id: 'right', label: 'Right' },
  { id: 'back', label: 'Back' },
  { id: 'left', label: 'Left' },
  { id: 'top', label: 'Top' }
];

function required<T extends Element>(root: ParentNode, selector: string): T {
  const element = root.querySelector<T>(selector);
  if (element === null) {
    throw new Error(`Missing required UI element: ${selector}`);
  }
  return element;
}

function iconButton({ id, label, icon: name, title }: Command): string {
  return `<button class="icon-button" type="button" data-command="${id}" aria-label="${label}" title="${title ?? label}">${icon(name)}</button>`;
}

function menuRow({ id, label, icon: name }: Command): string {
  return `<button class="menu-row" type="button" data-command="${id}">${icon(name)}<span>${label}</span></button>`;
}

function tabButton(id: string, label: string): string {
  return `
    <button class="tab" type="button" data-panel="${id}">
      ${isIconName(id) ? icon(id) : ''}<span>${escapeHtml(label)}</span>
    </button>`;
}

function helpMarkup(): string {
  return INTERFACE_CONFIG.help
    .map(
      ({ title, rows }) => `
      <h3>${escapeHtml(title)}</h3>
      <dl class="help-list">${rows
        .map(([action, input]) => `<div><dt>${escapeHtml(action)}</dt><dd>${escapeHtml(input)}</dd></div>`)
        .join('')}</dl>`
    )
    .join('');
}

function dialogMarkup(id: string, title: string, body: string): string {
  return `
    <dialog class="dialog" data-dialog="${id}" aria-label="${title}">
      <header><h2>${title}</h2><button class="icon-button" type="button" data-close aria-label="Close">${icon('close')}</button></header>
      <div class="dialog-body">${body}</div>
    </dialog>`;
}

/** The frame around the viewport: bars, sheets, menus and messages. */
export class Shell {
  public readonly elements: ShellElements;

  private readonly shell: HTMLElement;
  private readonly sheet: Sheet;
  private readonly compact = window.matchMedia(COMPACT);
  private readonly low = window.matchMedia(LOW);
  private readonly commands = new Map<string, () => void>();
  private toastTimer: number | null = null;
  private panel: Panel | null = null;
  private inspectorTab: InspectorTab = 'look';
  private panelListener: ((tab: InspectorTab) => void) | null = null;

  public constructor(root: HTMLElement) {
    const appName = escapeHtml(LAB_CONFIG.app.name);
    root.innerHTML = `
      <div class="app-shell">
        <header class="topbar">
          <strong class="brand">${appName}</strong>
          ${iconButton({ id: 'undo', label: 'Undo', icon: 'undo', title: 'Undo (Ctrl Z)' })}
          ${iconButton({ id: 'redo', label: 'Redo', icon: 'redo', title: 'Redo (Ctrl Shift Z)' })}
          <div class="segmented mode-switch" role="group" aria-label="What is on stage">
            ${MODES.map(({ id, label, title }) => `<button type="button" data-mode="${id}" title="${title}">${label}</button>`).join('')}
          </div>
          <button class="button wide-only" type="button" data-command="share-link">${icon('link')}Share</button>
          <button class="button wide-only" type="button" data-command="export-glb">${icon('cube')}Export</button>
          <button class="icon-button" type="button" popovertarget="lab-menu" aria-label="Menu" title="Menu">${icon('more')}</button>
        </header>

        <main class="viewport" data-role="viewport">
          <div class="stage-label">
            <button class="preset-button" type="button" popovertarget="${PRESET_MENU}" title="Pick a preset"><strong data-role="object-name" aria-live="polite"></strong>${icon('chevron')}</button>
            <p data-role="object-detail"></p>
          </div>
          <div class="tool-rail" role="toolbar" aria-label="Tools">${TOOLS.map(iconButton).join('')}</div>
          <div class="compare-bar" data-role="compare" hidden>
            <div class="segmented" role="group" aria-label="Version shown">
              <button type="button" data-side="a">A</button>
              <button type="button" data-side="b">B</button>
            </div>
            <button class="icon-button" type="button" data-command="compare-end" aria-label="Keep this version" title="Keep this version">${icon('check')}</button>
          </div>
          <p class="performance-hud" data-role="performance"></p>
        </main>

        <nav class="tabs" aria-label="Panels">
          ${tabButton('library', 'Library')}
          ${INTERFACE_CONFIG.tabs.map(({ id, label }) => tabButton(id, label)).join('')}
        </nav>
        <aside class="sheet library-sheet" aria-label="Library">
          <button class="sheet-handle" type="button" aria-label="Resize panel"></button>
          <div class="panel" data-role="library"></div>
        </aside>
        <aside class="sheet inspector-sheet" aria-label="Settings">
          <button class="sheet-handle" type="button" aria-label="Resize panel"></button>
          <div class="panel" data-role="inspector"></div>
        </aside>

        <div class="popover menu" id="lab-menu" popover><div class="menu-section">${sourceSwitch()}</div>${MENU.map((rows) => `<div class="menu-section">${rows.map(menuRow).join('')}</div>`).join('')}</div>
        <div class="popover camera-menu" id="camera-menu" popover>
          <div class="menu-section">
            ${menuRow({ id: 'frame', label: 'Frame the stone', icon: 'frame' })}
            <button class="menu-row" type="button" data-command="turntable">${icon('turntable')}<span>Turntable</span></button>
          </div>
          <div class="menu-section view-grid">${VIEWS.map(({ id, label }) => `<button class="chip" type="button" data-view="${id}">${label}</button>`).join('')}</div>
          <div class="menu-section">
            <p class="menu-title">Bookmarks</p>
            <div class="view-grid" data-role="bookmarks"></div>
          </div>
        </div>
        ${dialogMarkup('help', 'Gestures and keys', helpMarkup())}
        ${dialogMarkup('credits', 'Credits', creditsMarkup())}
        <p class="toast" data-role="toast" role="status"></p>
        <input class="visually-hidden" data-role="project-input" type="file" accept=".json,application/json" tabindex="-1" aria-hidden="true">
      </div>
    `;
    this.shell = required(root, '.app-shell');
    this.elements = {
      viewport: this.role('viewport'),
      library: this.role('library'),
      inspector: this.role('inspector'),
      projectInput: this.role('project-input') as HTMLInputElement
    };
    this.sheet = new Sheet(this.shell, root.querySelectorAll<HTMLElement>('.sheet-handle'), () =>
      this.openPanel(null)
    );
    this.shell.addEventListener('click', (event) => this.handleClick(event));
    this.compact.addEventListener('change', () => this.openPanel(null));
    this.openPanel(null);
  }

  public onCommand(command: string, callback: () => void): void {
    this.commands.set(command, callback);
  }

  /** Clicks on `[data-<name>]` buttons, with the attribute's value. */
  public onPick(name: 'mode' | 'view' | 'side' | 'bookmark' | 'source', callback: (value: string) => void): void {
    this.shell.addEventListener('click', (event) => {
      const value = (event.target as HTMLElement).closest<HTMLElement>(`[data-${name}]`)?.dataset[name];
      if (value !== undefined) {
        callback(value);
      }
    });
  }

  public onInspectorTab(callback: (tab: InspectorTab) => void): void {
    this.panelListener = callback;
  }

  /** Report how much of the viewport the bars and sheets cover, whenever that changes. */
  public onInsets(callback: (insets: ViewInsets) => void): void {
    const report = (): void => callback(this.insets());
    const observer = new ResizeObserver(report);
    for (const element of this.shell.querySelectorAll('.viewport, .topbar, .tabs, .sheet, .sculpt-bar')) {
      observer.observe(element);
    }
    report();
  }

  /** Open a panel; on wide screens both panels stay in view and only the tab changes. */
  public openPanel(panel: Panel | null): void {
    if (this.panel === null) {
      this.sheet.set('half');
    }
    this.panel = panel;
    if (panel !== null && panel !== 'library' && panel !== this.inspectorTab) {
      this.inspectorTab = panel;
      this.panelListener?.(panel);
    }
    this.shell.dataset.open =
      panel === null ? 'none' : panel === 'library' ? 'library' : 'inspector';
    this.markTabs();
  }

  public setMode(mode: StageMode): void {
    this.shell.dataset.onStage = mode;
    for (const button of this.shell.querySelectorAll<HTMLElement>('[data-mode]')) {
      button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
    }
  }

  /** Dim a mode that the stage has nothing for. It can still be tapped, which says why. */
  public setObstacle(mode: StageMode, reason: string | undefined): void {
    const button = required<HTMLElement>(this.shell, `[data-mode="${mode}"]`);
    button.setAttribute('aria-disabled', String(reason !== undefined));
    button.title = reason ?? MODES.find(({ id }) => id === mode)!.title;
  }

  /** Mark what rocks are made of, wherever that is offered. */
  public setSource(kind: SourceKind): void {
    for (const button of this.shell.querySelectorAll<HTMLElement>('[data-source]')) {
      button.setAttribute('aria-pressed', String(button.dataset.source === kind));
    }
  }

  /** Hide tabs that hold nothing for what is on stage. */
  public setTabs(available: ReadonlySet<string>): void {
    for (const tab of this.shell.querySelectorAll<HTMLElement>('[data-panel]')) {
      const id = tab.dataset.panel ?? '';
      tab.hidden = id !== 'library' && !available.has(id);
    }
    if (!available.has(this.inspectorTab)) {
      const open = this.panel !== null && this.panel !== 'library';
      this.inspectorTab = 'look';
      this.panelListener?.('look');
      this.panel = open ? 'look' : this.panel;
      this.markTabs();
    }
  }

  public setSculpting(active: boolean): void {
    this.shell.classList.toggle('is-sculpting', active);
  }

  /** Carving lays its own bar where the brushes are. */
  public setCarving(active: boolean): void {
    this.shell.classList.toggle('is-carving', active);
  }

  /** Show that the next scene is being built; brief waits stay unseen. */
  public setBusy(busy: boolean): void {
    this.shell.classList.toggle('is-busy', busy);
    this.shell.setAttribute('aria-busy', String(busy));
  }

  public setPressed(command: string, pressed: boolean): void {
    for (const button of this.shell.querySelectorAll(`[data-command="${command}"]`)) {
      button.setAttribute('aria-pressed', String(pressed));
    }
  }

  public setEnabled(command: string, enabled: boolean): void {
    for (const button of this.shell.querySelectorAll<HTMLButtonElement>(`[data-command="${command}"]`)) {
      button.disabled = !enabled;
    }
  }

  public setCompare(side: 'a' | 'b' | null): void {
    this.role('compare').hidden = side === null;
    this.setPressed('compare', side !== null);
    for (const button of this.shell.querySelectorAll<HTMLElement>('[data-side]')) {
      button.setAttribute('aria-pressed', String(button.dataset.side === side));
    }
  }

  public setBookmarks(count: number): void {
    const room = count < INTERFACE_CONFIG.limits.cameraViews;
    this.role('bookmarks').innerHTML = `
      ${Array.from({ length: count }, (_, index) => `
        <span class="bookmark">
          <button class="chip" type="button" data-bookmark="${index}">View ${index + 1}</button><button class="chip" type="button" data-bookmark="-${index + 1}" aria-label="Delete view ${index + 1}">${icon('close')}</button>
        </span>`).join('')}
      ${room ? `<button class="chip" type="button" data-command="bookmark">${icon('plus')}Save this view</button>` : ''}`;
  }

  public showMenu(id: 'camera-menu'): void {
    required<HTMLElement>(this.shell, `#${id}`).togglePopover();
  }

  public showDialog(id: 'help' | 'credits'): void {
    required<HTMLDialogElement>(this.shell, `[data-dialog="${id}"]`).showModal();
  }

  public setPerformanceStats({ fps, frameMs, drawCalls, triangles }: RendererStats): void {
    this.role('performance').textContent = [
      `${Math.round(fps)} FPS`,
      `${frameMs.toFixed(1)} ms`,
      `${drawCalls} calls`,
      `${triangles.toLocaleString()} tris`
    ].join(' · ');
  }

  /** Name what is on stage, with the credits its licences ask for. */
  public setObjectLabel(label: string, detail = '', credits: readonly string[] = []): void {
    this.role('object-name').textContent = label;
    this.role('object-detail').innerHTML = `
      ${detail === '' ? '' : `<span>${escapeHtml(detail)}</span>`}
      ${creditLines(credits).join('')}`;
  }

  public toast(message: string, kind: 'info' | 'error' = 'info'): void {
    if (this.toastTimer !== null) {
      window.clearTimeout(this.toastTimer);
    }
    const toast = this.role('toast');
    toast.textContent = message;
    toast.dataset.kind = kind;
    toast.classList.add('is-visible');
    this.toastTimer = window.setTimeout(
      () => toast.classList.remove('is-visible'),
      kind === 'error' ? 6000 : 3000
    );
  }

  private role(name: string): HTMLElement {
    return required<HTMLElement>(this.shell, `[data-role="${name}"]`);
  }

  private markTabs(): void {
    const shown = this.compact.matches ? this.panel : this.inspectorTab;
    for (const tab of this.shell.querySelectorAll<HTMLElement>('[data-panel]')) {
      tab.setAttribute('aria-pressed', String(tab.dataset.panel === shown));
    }
  }

  private handleClick(event: Event): void {
    const target = event.target as HTMLElement;
    const panel = target.closest<HTMLElement>('[data-panel]')?.dataset.panel as Panel | undefined;
    if (panel !== undefined) {
      this.openPanel(this.compact.matches && panel === this.panel ? null : panel);
      return;
    }
    const dialog = target.closest<HTMLDialogElement>('dialog');
    if (dialog !== null && (target === dialog || target.closest('[data-close]') !== null)) {
      dialog.close();
      return;
    }
    const command = target.closest<HTMLElement>('[data-command]')?.dataset.command;
    if (command !== undefined || target.closest('[data-source]') !== null) {
      target.closest<HTMLElement>('.menu')?.hidePopover();
    }
    if (command !== undefined) {
      this.commands.get(command)?.();
    }
  }

  private insets(): ViewInsets {
    if (!this.compact.matches) {
      return { top: 0, right: 0, bottom: 0, left: 0 };
    }
    const size = (selector: string): DOMRect =>
      required<HTMLElement>(this.shell, selector).getBoundingClientRect();
    const tabs = size('.tabs');
    const open = this.shell.dataset.open;
    const sheet = open === 'none' ? undefined : size(`.${open}-sheet`);
    const top = size('.topbar').height;
    if (this.shell.classList.contains('is-sculpting')) {
      return { top, right: 0, bottom: size(this.shell.classList.contains('is-carving') ? '.carve-bar' : '.sculpt-bar').height, left: 0 };
    }
    return this.low.matches
      ? { top, right: sheet?.width ?? 0, bottom: 0, left: tabs.width }
      : { top, right: 0, bottom: Math.max(tabs.height, sheet?.height ?? 0), left: 0 };
  }
}
