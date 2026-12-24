import type * as THREE from 'three';
import { PERFORMANCE_CONFIG } from '../config/performanceConfig';
import { downloadJson } from '../utils/download';
import { escapeHtml } from '../utils/html';
import type { FrameSample, LabRenderer } from '../engine/LabRenderer';
import type { BenchmarkRow } from './Benchmark';
import { rateAgainst, SampleWindow, summarise, type BudgetState } from './FrameStatistics';
import { takeInventory, type SceneInventory } from './SceneInventory';

const REFRESH_MS = 400;
const CHART_WIDTH = 720;
const CHART_HEIGHT = 170;
const CHART_LEFT = 40;
const CHART_BOTTOM = 22;
const CHART_TOP = 10;
const MEGABYTE = 1024 * 1024;
const MESH_ROWS = 12;

const STATE_MARKS: Record<BudgetState, { icon: string; label: string }> = {
  good: { icon: '✓', label: 'Within budget' },
  warning: { icon: '!', label: 'Near the limit' },
  critical: { icon: '✕', label: 'Over budget' }
};

const GROUP_TITLES: Record<BenchmarkRow['group'], { title: string; note: string }> = {
  detail: { title: 'Mesh detail', note: 'One stone filling the view, at rising subdivision.' },
  layers: { title: 'Shader layers', note: 'Each row adds one feature to the row above.' },
  copies: { title: 'Stone count', note: 'The current stone repeated, one draw call each.' }
};

export interface PerformanceSource {
  readonly renderer: LabRenderer;
  /** Textures in use, which shaders bind outside the material's own slots. */
  textures(): Iterable<THREE.Texture>;
  /** Triangles of each level of detail, once built. */
  levels(): readonly number[];
  benchmark(
    onProgress: (rows: readonly BenchmarkRow[]) => void,
    signal: AbortSignal
  ): Promise<BenchmarkRow[]>;
}

interface Tile {
  readonly label: string;
  readonly value: string;
  readonly state?: BudgetState;
  readonly note?: string;
}

function count(value: number): string {
  return Math.round(value).toLocaleString('en');
}

function milliseconds(value: number): string {
  return `${value.toFixed(value < 10 ? 2 : 1)} ms`;
}

/** Full-window view of where frame time and memory go. */
export class PerformanceScreen {
  private readonly host: HTMLElement;
  private readonly frames = new SampleWindow(PERFORMANCE_CONFIG.window);
  private readonly cpu = new SampleWindow(PERFORMANCE_CONFIG.window);
  private readonly updates = new SampleWindow(PERFORMANCE_CONFIG.window);
  private readonly gpu = new SampleWindow(PERFORMANCE_CONFIG.window);
  private last: FrameSample | null = null;
  private rows: readonly BenchmarkRow[] = [];
  private abort: AbortController | null = null;
  private timer: number | null = null;
  private hovered: number | null = null;

  public constructor(
    parent: HTMLElement,
    private readonly source: PerformanceSource
  ) {
    this.host = document.createElement('section');
    this.host.className = 'performance-screen';
    this.host.setAttribute('role', 'dialog');
    this.host.setAttribute('aria-label', 'Performance analysis');
    this.host.hidden = true;
    this.host.innerHTML = `
      <header class="performance-header">
        <div>
          <h2>Performance</h2>
          <p data-role="verdict"></p>
        </div>
        <div class="performance-actions">
          <button class="button" data-perf="benchmark">Run benchmark</button>
          <button class="button" data-perf="export">Export JSON</button>
          <button class="button is-primary" data-perf="close">Close</button>
        </div>
      </header>
      <div class="performance-tiles" data-role="tiles"></div>
      <section class="performance-card">
        <h3>Frame time</h3>
        <p class="performance-note">Last ${PERFORMANCE_CONFIG.window} frames, in milliseconds. The dashed line is the 60 FPS budget.</p>
        <div class="performance-chart" data-role="chart"></div>
      </section>
      <div class="performance-columns">
        <section class="performance-card"><h3>Benchmark</h3><div data-role="benchmark"></div></section>
        <section class="performance-card"><h3>Meshes on screen</h3><div data-role="inventory"></div></section>
      </div>
    `;
    parent.append(this.host);
    this.host.addEventListener('click', (event) => this.handleClick(event));
    const chart = this.element('chart');
    chart.addEventListener('pointermove', (event) => {
      const bounds = chart.getBoundingClientRect();
      const x = ((event.clientX - bounds.left) / bounds.width) * CHART_WIDTH;
      const share = (x - CHART_LEFT) / (CHART_WIDTH - CHART_LEFT);
      this.hovered = Math.round(share * (PERFORMANCE_CONFIG.window - 1));
      this.renderChart();
    });
    chart.addEventListener('pointerleave', () => {
      this.hovered = null;
      this.renderChart();
    });
    this.renderBenchmark();
  }

  public get isOpen(): boolean {
    return !this.host.hidden;
  }

  public toggle(open = !this.isOpen): void {
    this.host.hidden = !open;
    const { renderer } = this.source;
    if (!open) {
      this.abort?.abort();
      renderer.onFrame(null);
      renderer.onGpuTime(null);
      if (this.timer !== null) {
        window.clearInterval(this.timer);
        this.timer = null;
      }
      return;
    }
    for (const samples of [this.frames, this.cpu, this.updates, this.gpu]) {
      samples.clear();
    }
    renderer.onFrame((sample) => {
      if (this.abort !== null) {
        return;
      }
      this.last = sample;
      this.frames.push(sample.frameMs);
      this.cpu.push(sample.cpuMs);
      this.updates.push(sample.updateMs);
    });
    renderer.onGpuTime((value) => {
      if (this.abort === null) {
        this.gpu.push(value);
      }
    });
    this.timer = window.setInterval(() => this.refresh(), REFRESH_MS);
    this.refresh();
  }

  private element(role: string): HTMLElement {
    const found = this.host.querySelector<HTMLElement>(`[data-role="${role}"]`);
    if (found === null) {
      throw new Error(`Performance screen has no "${role}" element.`);
    }
    return found;
  }

  private handleClick(event: Event): void {
    const action = (event.target as HTMLElement | null)?.closest<HTMLElement>('[data-perf]')?.dataset
      .perf;
    if (action === 'close') {
      this.toggle(false);
    } else if (action === 'export') {
      this.exportReport();
    } else if (action === 'benchmark') {
      if (this.abort === null) {
        void this.runBenchmark();
      } else {
        this.abort.abort();
      }
    }
  }

  private async runBenchmark(): Promise<void> {
    const abort = new AbortController();
    this.abort = abort;
    this.rows = [];
    this.renderBenchmark();
    try {
      this.rows = await this.source.benchmark((rows) => {
        this.rows = [...rows];
        this.renderBenchmark();
      }, abort.signal);
    } catch (error) {
      console.error('The benchmark stopped early.', error);
    } finally {
      this.abort = null;
      this.frames.clear();
      this.renderBenchmark();
    }
  }

  private inventory(): SceneInventory {
    return takeInventory(this.source.renderer.scene, this.source.textures());
  }

  private refresh(): void {
    const inventory = this.inventory();
    this.renderTiles(inventory);
    this.renderChart();
    this.renderInventory(inventory);
    this.element('verdict').textContent = this.verdict(inventory);
  }

  private tiles(inventory: SceneInventory): readonly Tile[] {
    const { budgets } = PERFORMANCE_CONFIG;
    const frame = summarise(this.frames.values());
    const cpu = summarise(this.cpu.values());
    const update = summarise(this.updates.values());
    const gpu = summarise(this.gpu.values());
    const textures = inventory.textureBytes / MEGABYTE;
    const heap = (performance as { memory?: { usedJSHeapSize: number } }).memory;
    return [
      {
        label: 'Frame rate',
        value: frame.average > 0 ? `${Math.round(1000 / frame.average)} FPS` : '…',
        state: rateAgainst(frame.average, budgets.frameMs),
        note: `Slowest 1%: ${frame.p99 > 0 ? Math.round(1000 / frame.p99) : 0} FPS`
      },
      {
        label: 'Frame time',
        value: milliseconds(frame.median),
        state: rateAgainst(frame.p95, budgets.frameMs),
        note: `95th percentile ${milliseconds(frame.p95)}`
      },
      {
        label: 'GPU',
        value: this.gpu.values().length > 0 ? milliseconds(gpu.median) : 'Not available',
        state: this.gpu.values().length > 0 ? rateAgainst(gpu.p95, budgets.gpuMs) : undefined,
        note: this.source.renderer.gpuTimingSupported
          ? `95th percentile ${milliseconds(gpu.p95)}`
          : 'This browser hides GPU timers'
      },
      {
        label: 'CPU',
        value: milliseconds(cpu.median),
        state: rateAgainst(cpu.p95, budgets.cpuMs),
        note: `Update ${milliseconds(update.median)}, draw ${milliseconds(Math.max(0, cpu.median - update.median))}`
      },
      {
        label: 'Draw calls',
        value: count(this.last?.drawCalls ?? 0),
        state: rateAgainst(this.last?.drawCalls ?? 0, budgets.drawCalls),
        note: 'Shadow pass included'
      },
      {
        label: 'Triangles',
        value: count(this.last?.triangles ?? 0),
        state: rateAgainst(this.last?.triangles ?? 0, budgets.triangles),
        note: 'Shadow pass included'
      },
      {
        label: 'Textures',
        value: `${textures.toFixed(1)} MB`,
        state: rateAgainst(textures, budgets.textureMegabytes),
        note: `${inventory.textureCount} maps, uncompressed`
      },
      {
        label: 'Geometry',
        value: `${(inventory.geometryBytes / MEGABYTE).toFixed(2)} MB`,
        note:
          heap === undefined
            ? `${inventory.meshes.length} meshes`
            : `Script heap ${(heap.usedJSHeapSize / MEGABYTE).toFixed(0)} MB`
      }
    ];
  }

  private renderTiles(inventory: SceneInventory): void {
    this.element('tiles').innerHTML = this.tiles(inventory)
      .map(({ label, value, state, note }) => {
        const mark = state === undefined ? undefined : STATE_MARKS[state];
        const status =
          mark === undefined
            ? ''
            : `<span class="performance-state is-${state}" title="${mark.label}"><span aria-hidden="true">${mark.icon}</span><span class="visually-hidden">${mark.label}</span></span>`;
        return `
          <div class="performance-tile">
            <span class="performance-label">${escapeHtml(label)}${status}</span>
            <strong>${escapeHtml(value)}</strong>
            <small>${escapeHtml(note ?? '')}</small>
          </div>`;
      })
      .join('');
  }

  private renderChart(): void {
    const values = this.frames.values();
    const budget = PERFORMANCE_CONFIG.budgets.frameMs.good;
    const top = Math.max(budget * 1.5, summarise(values).p99 * 1.15);
    const plotHeight = CHART_HEIGHT - CHART_TOP - CHART_BOTTOM;
    const x = (index: number): number =>
      CHART_LEFT + (index / (PERFORMANCE_CONFIG.window - 1)) * (CHART_WIDTH - CHART_LEFT);
    const y = (value: number): number =>
      CHART_TOP + plotHeight * (1 - Math.min(value, top) / top);
    const offset = PERFORMANCE_CONFIG.window - values.length;
    const line = values
      .map((value, index) => `${x(index + offset).toFixed(1)},${y(value).toFixed(1)}`)
      .join(' ');
    const ticks = [0, top / 2, top];
    const sample = this.hovered === null ? undefined : values[this.hovered - offset];
    const hover =
      sample === undefined || this.hovered === null
        ? ''
        : `<line class="chart-cursor" x1="${x(this.hovered)}" x2="${x(this.hovered)}" y1="${CHART_TOP}" y2="${CHART_TOP + plotHeight}"/>
           <circle class="chart-point" cx="${x(this.hovered)}" cy="${y(sample)}" r="4"/>
           <text class="chart-value" x="${Math.min(x(this.hovered) + 8, CHART_WIDTH - 60)}" y="${CHART_TOP + 12}">${sample.toFixed(1)} ms</text>`;
    this.element('chart').innerHTML = `
      <svg viewBox="0 0 ${CHART_WIDTH} ${CHART_HEIGHT}" role="img" aria-label="Frame time over the last frames">
        ${ticks
          .map(
            (tick) => `
          <line class="chart-grid" x1="${CHART_LEFT}" x2="${CHART_WIDTH}" y1="${y(tick)}" y2="${y(tick)}"/>
          <text class="chart-tick" x="${CHART_LEFT - 6}" y="${y(tick) + 3}" text-anchor="end">${tick.toFixed(0)}</text>`
          )
          .join('')}
        <line class="chart-budget" x1="${CHART_LEFT}" x2="${CHART_WIDTH}" y1="${y(budget)}" y2="${y(budget)}"/>
        <polyline class="chart-line" points="${line}"/>
        <text class="chart-tick" x="${CHART_LEFT}" y="${CHART_HEIGHT - 4}">older</text>
        <text class="chart-tick" x="${CHART_WIDTH}" y="${CHART_HEIGHT - 4}" text-anchor="end">now</text>
        ${hover}
      </svg>`;
  }

  private renderInventory({ meshes }: SceneInventory): void {
    const rows = meshes
      .slice(0, MESH_ROWS)
      .map(
        ({ name, copies, vertices, triangles, bytes }) => `
        <tr><td>${escapeHtml(name)}${copies > 1 ? ` × ${copies}` : ''}</td><td>${count(vertices)}</td><td>${count(triangles)}</td><td>${count(bytes / 1024)}</td></tr>`
      )
      .join('');
    const hidden = meshes.length - MESH_ROWS;
    this.element('inventory').innerHTML = `
      <table class="performance-table">
        <thead><tr><th>Mesh</th><th>Vertices</th><th>Triangles</th><th>KB</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
      ${this.levelsNote()}
      ${hidden > 0 ? `<p class="performance-note">${hidden} smaller meshes not listed.</p>` : ''}`;
  }

  private levelsNote(): string {
    const levels = this.source.levels();
    return levels.length === 0
      ? ''
      : `<p class="performance-note">Levels of detail: ${levels.map((triangles, index) => `${index + 1}: ${count(triangles)}`).join(' · ')} triangles.</p>`;
  }

  private renderBenchmark(): void {
    const button = this.host.querySelector<HTMLButtonElement>('[data-perf="benchmark"]');
    if (button !== null) {
      button.textContent = this.abort === null ? 'Run benchmark' : 'Stop benchmark';
    }
    if (this.rows.length === 0) {
      const { width, height } = PERFORMANCE_CONFIG.benchmark;
      this.element('benchmark').innerHTML = `
        <p class="performance-note">${this.abort !== null ? 'Measuring…' : `Times mesh detail, shader layers and stone counts at ${width} × ${height}, with your current stone and settings.`}</p>`;
      return;
    }
    const slowest = Math.max(...this.rows.map(({ frameMs }) => frameMs));
    this.element('benchmark').innerHTML = (['detail', 'layers', 'copies'] as const)
      .map((group) => {
        const rows = this.rows.filter((row) => row.group === group);
        return rows.length === 0
          ? ''
          : `
          <h4>${GROUP_TITLES[group].title}</h4>
          <p class="performance-note">${GROUP_TITLES[group].note}</p>
          <table class="performance-table performance-bars">
            <thead><tr><th>Case</th><th>Frame</th><th></th><th>Triangles</th>${group === 'detail' ? '<th>Build</th>' : ''}</tr></thead>
            <tbody>${rows
              .map(
                (row) => `
              <tr>
                <td>${escapeHtml(row.label)}</td>
                <td>${milliseconds(row.frameMs)}</td>
                <td class="performance-bar-cell"><span class="performance-bar" style="width:${((row.frameMs / slowest) * 100).toFixed(1)}%"></span></td>
                <td>${count(row.triangles)}</td>
                ${row.buildMs === undefined ? '' : `<td>${milliseconds(row.buildMs)}</td>`}
              </tr>`
              )
              .join('')}
            </tbody>
          </table>`;
      })
      .join('');
  }

  private verdict(inventory: SceneInventory): string {
    const frame = summarise(this.frames.values());
    if (this.frames.values().length < 10) {
      return 'Collecting frames…';
    }
    const cpu = summarise(this.cpu.values()).median;
    const gpu = summarise(this.gpu.values()).median;
    const { good } = PERFORMANCE_CONFIG.budgets.frameMs;
    if (frame.p95 <= good * 1.1) {
      return 'This scene holds 60 FPS.';
    }
    const heaviest = inventory.meshes[0];
    if (cpu > good * 0.7) {
      return `The processor is the limit: ${milliseconds(cpu)} per frame before the GPU starts.`;
    }
    return gpu > 0
      ? `The GPU is the limit at ${milliseconds(gpu)}. The heaviest mesh is ${heaviest?.name ?? 'the floor'}.`
      : 'The processor has time to spare, so the GPU or the display is setting the pace.';
  }

  private exportReport(): void {
    const { width, height } = this.source.renderer.canvas;
    downloadJson(
      {
        format: 'psl-performance',
        version: 1,
        viewport: { width, height },
        userAgent: navigator.userAgent,
        frameMs: summarise(this.frames.values()),
        cpuMs: summarise(this.cpu.values()),
        gpuMs: this.gpu.values().length > 0 ? summarise(this.gpu.values()) : null,
        drawCalls: this.last?.drawCalls ?? 0,
        triangles: this.last?.triangles ?? 0,
        inventory: this.inventory(),
        benchmark: this.rows
      },
      'stone-lab-performance.json'
    );
  }
}
