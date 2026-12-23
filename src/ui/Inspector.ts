import { LAB_CONFIG, type ControlRange } from '../config/labConfig';
import type { ProjectState } from '../app/ProjectState';
import { STONE_PALETTES, type StonePaletteKey } from '../world/stones/StonePalette';
import {
  STONE_STAGE_DEFINITIONS,
  stageParamRange,
  type StoneStageKind
} from '../stones/StoneStages';
import {
  ROCK_TEXTURE_CONFIG,
  ROCK_TEXTURE_KEYS,
  type RockTextureKey
} from '../config/rockTextureConfig';
import { isFormationId } from '../config/formationConfig';
import { SCULPT_TOOLS } from '../sculpt/SculptBrush';
import { DRESSING_CONFIG } from '../config/dressingConfig';
import { LOOKS_CONFIG } from '../config/looksConfig';
import {
  isPhysicalStyle,
  STONE_DEBUG_VIEWS,
  STONE_STYLES,
  type StoneStyle
} from '../world/stones/StoneLayerShader';
import { escapeHtml } from '../utils/html';

export type SettingSection =
  | 'floor'
  | 'light'
  | 'surface'
  | 'sculpt'
  | 'brush'
  | 'walk'
  | 'arena'
  | 'formation';
export type SettingValue = number | string | boolean;
export type InspectorAction = 'clear-sculpt' | `look:${StoneStyle}`;

export interface InspectorCallbacks {
  onStoneNumber(key: 'seed' | 'scale' | 'valueScale', value: number, commit: boolean): void;
  onQuality(value: boolean): void;
  onFormationPair(value: boolean): void;
  onPalette(key: StonePaletteKey): void;
  onTexture(key: RockTextureKey): void;
  onStageParam(kind: StoneStageKind, key: string, value: number, commit: boolean): void;
  onClusterNumber(key: string, value: number, commit: boolean): void;
  onFieldNumber(key: string, value: number, commit: boolean): void;
  onEnvironment(value: ProjectState['environment']): void;
  /** Any control addressed by section and key. */
  onSetting(section: SettingSection, key: string, value: SettingValue, commit: boolean): void;
  onAction(action: InspectorAction): void;
}

const PALETTE_LABELS: Record<StonePaletteKey, string> = {
  meadowSage: 'Meadow sage',
  steppeTan: 'Steppe tan',
  graniteGrey: 'Granite grey',
  mossy: 'Mossy',
  alpineSlate: 'Alpine slate',
  sandstone: 'Sandstone',
  limestone: 'Limestone',
  basalt: 'Basalt',
  chalk: 'Chalk',
  coolBlue: 'Cool blue',
  weatheredTaupe: 'Weathered taupe',
  jadeDusk: 'Jade dusk'
};

const CLUSTER_LABELS: Record<string, string> = {
  seed: 'Cluster seed',
  budget: 'Stone budget',
  radius: 'Radius (m)',
  aspect: 'Aspect',
  formationChance: 'Split chance',
  tiers: 'Size levels',
  tierRatio: 'Level size ratio',
  spacing: 'Spacing'
};

const FIELD_LABELS: Record<string, string> = {
  seed: 'World seed',
  density: 'Density',
  clusterChance: 'Cluster chance',
  clusterSpacing: 'Cluster spacing',
  singletonChance: 'Singletons',
  formationChance: 'Formations',
  radiusChunks: 'Stream radius',
  detailRadiusChunks: 'Detail radius',
  rollingHeight: 'Terrain relief'
};

const ENVIRONMENT_OPTIONS: readonly { id: ProjectState['environment']; label: string }[] = [
  { id: 'meadow', label: 'Meadow' },
  { id: 'overcast', label: 'Overcast' },
  { id: 'studio', label: 'Studio' },
  { id: 'gallery', label: 'Gallery' }
];

const WALK_PLACES = [
  { id: 'course', label: 'Platform course' },
  { id: 'scene', label: 'Rock scene' }
] as const;

const FLOOR_LABELS: Record<string, string> = {
  tile: 'Repeat (m)',
  relief: 'Unevenness',
  normalStrength: 'Bumpiness',
  wetness: 'Wetness',
  berm: 'Bank height',
  bermWidth: 'Bank width',
  apronWidth: 'Apron width',
  blendHeight: 'Blend height',
  blendStrength: 'Blend amount',
  occlusion: 'Contact shade',
  variation: 'Patchiness',
  brightness: 'Brightness',
  cover: 'Plants and litter',
  coverSize: 'Plant size',
  hills: 'Distant hills',
  bank: 'Bank behind (m)',
  bankBearing: 'Bank bearing',
  shade: 'Shaded surroundings'
};

const LIGHT_LABELS: Record<string, string> = {
  azimuth: 'Sun bearing',
  elevation: 'Sun height',
  sun: 'Sun',
  ambient: 'Fill',
  sky: 'Sky',
  exposure: 'Exposure',
  haze: 'Haze'
};

const BRUSH_LABELS: Record<string, string> = {
  radius: 'Radius (m)',
  strength: 'Strength',
  resolution: 'Triangles'
};

const FORMATION_LABELS: Record<string, string> = {
  columns: 'Columns',
  height: 'Height (m)',
  heightVariation: 'Height variation',
  columnWidth: 'Column width (m)',
  spread: 'Spacing',
  fluting: 'Fluting depth (m)',
  fluteFrequency: 'Flutes per metre',
  cleft: 'Cleft depth',
  crown: 'Crown rounding',
  taper: 'Taper',
  lean: 'Lean',
  erosion: 'Erosion',
  shoulders: 'Side blocks',
  ledgeLevels: 'Ledge levels',
  ledgeHeight: 'Ledge height (m)',
  ledgeDepth: 'Ledge depth (m)',
  walkability: 'Level tops',
  paving: 'Paving width (m)',
  cracks: 'Cracks',
  moss: 'Moss on tops',
  detail: 'Mesh detail'
};

const WALK_LABELS: Record<string, string> = {
  levels: 'Levels to climb',
  levelRise: 'Level height (m)',
  roughness: 'Top roughness',
  platformScale: 'Platform size',
  gapScale: 'Gap size',
  riseScale: 'Step size',
  maxSlope: 'Max slope (°)',
  stepHeight: 'Step limit (m)',
  jumpHeight: 'Jump height (m)',
  gravity: 'Gravity'
};

function selectRow(
  attribute: string,
  label: string,
  options: readonly { readonly id: string; readonly label: string }[],
  selected: string
): string {
  return `
    <label class="field-stack routing-field">
      <span>${escapeHtml(label)}</span>
      <select ${attribute}>
        ${options
          .map(
            (option) =>
              `<option value="${option.id}" ${option.id === selected ? 'selected' : ''}>${escapeHtml(option.label)}</option>`
          )
          .join('')}
      </select>
    </label>
  `;
}

function labelled(table: Readonly<Record<string, { readonly label: string }>>): { id: string; label: string }[] {
  return Object.entries(table).map(([id, { label }]) => ({ id, label }));
}

function sliderRow(
  dataKey: string,
  dataValue: string,
  label: string,
  range: ControlRange,
  value: number
): string {
  return `
    <div class="parameter-row">
      <span>${escapeHtml(label)}</span>
      <input ${dataKey}="${dataValue}" type="range" min="${range.min}" max="${range.max}" step="${range.step}" value="${value}">
      <input class="number-input" ${dataKey}="${dataValue}" type="number" min="${range.min}" max="${range.max}" step="${range.step}" value="${value}">
    </div>
  `;
}

export class Inspector {
  private readonly host: HTMLElement;
  private readonly callbacks: InspectorCallbacks;

  public constructor(host: HTMLElement, callbacks: InspectorCallbacks) {
    this.host = host;
    this.callbacks = callbacks;
    this.host.addEventListener('input', (event) => this.handleInput(event, false));
    this.host.addEventListener('change', (event) => this.handleInput(event, true));
    this.host.addEventListener('click', (event) => this.handleClick(event));
  }

  public render(state: ProjectState): void {
    this.host.innerHTML = `
      <div class="panel-heading">
        <span class="eyebrow">Inspector</span>
        <strong>${escapeHtml(this.headingFor(state))}</strong>
      </div>
      ${this.lookSection(state)}
      ${state.mode === 'single' ? this.stoneSection(state) : ''}
      ${isFormationId(state.archetype) && state.modelKey === null && state.mode !== 'field' ? this.formationSection(state) : ''}
      ${state.mode === 'field' ? '' : this.stageSection(state)}
      ${state.mode === 'cluster' && !isFormationId(state.archetype) ? this.clusterSection(state) : ''}
      ${state.mode === 'field' ? this.fieldSection(state) : ''}
      ${state.mode === 'single' ? this.sculptSection(state) : ''}
      ${state.mode === 'walk' ? this.walkSection(state) : ''}
      ${this.floorSection(state)}
      ${this.viewportSection(state)}
    `;
  }

  private headingFor(state: ProjectState): string {
    if (state.mode === 'cluster') {
      return 'Cluster';
    }
    if (state.mode === 'field') {
      return 'Stone field';
    }
    if (state.mode === 'walk') {
      return 'Walking test';
    }
    const kind = state.selectedStageKind;
    return kind === null ? 'Stone' : STONE_STAGE_DEFINITIONS[kind].label;
  }

  private stoneSection(state: ProjectState): string {
    return `
      <section class="inspector-section">
        <div class="section-heading"><span>Stone</span></div>
        ${sliderRow('data-stone', 'seed', 'Seed', LAB_CONFIG.stone.seed, state.seed)}
        ${sliderRow('data-stone', 'scale', 'Scale', LAB_CONFIG.stone.scale, state.scale)}
        ${sliderRow('data-stone', 'valueScale', 'Value', LAB_CONFIG.stone.valueScale, state.valueScale)}
        <label class="field-stack routing-field">
          <span>Palette</span>
          <select data-palette>
            ${(Object.keys(STONE_PALETTES) as StonePaletteKey[])
              .map(
                (key) =>
                  `<option value="${key}" ${state.paletteKey === key ? 'selected' : ''}>${PALETTE_LABELS[key]}</option>`
              )
              .join('')}
          </select>
        </label>
        <label class="toggle-row"><span>Best-of-N silhouette</span><input data-toggle="quality" type="checkbox" ${state.quality ? 'checked' : ''}></label>
        <label class="toggle-row"><span>Show formation pair</span><input data-toggle="formationPair" type="checkbox" ${state.formationPair ? 'checked' : ''}></label>
      </section>
    `;
  }

  private stageSection(state: ProjectState): string {
    const kind = state.selectedStageKind;
    if (kind === null) {
      return '';
    }
    const definition = STONE_STAGE_DEFINITIONS[kind];
    const stage = state.stages.find((entry) => entry.kind === kind);
    if (stage === undefined) {
      return '';
    }
    const rows = definition.params
      .map((param) => {
        const range = stageParamRange(kind, param.key);
        const value = stage.params[param.key] ?? range.default;
        return sliderRow('data-stage-param', `${kind}:${param.key}`, param.label, range, value);
      })
      .join('');
    return `
      <section class="inspector-section parameter-section">
        <div class="section-heading"><span>${escapeHtml(definition.label)} stage</span><small>${stage.enabled ? 'on' : 'off'}</small></div>
        <p class="section-note">${escapeHtml(definition.description)}</p>
        ${kind === 'texture' ? this.texturePicker(state) : ''}
        ${rows}
      </section>
    `;
  }

  private texturePicker(state: ProjectState): string {
    const options = ROCK_TEXTURE_KEYS.map(
      (key) =>
        `<option value="${key}" ${state.textureKey === key ? 'selected' : ''}>${escapeHtml(ROCK_TEXTURE_CONFIG.surfaces[key].label)}</option>`
    ).join('');
    return `
      <label class="field-stack routing-field">
        <span>Scan</span>
        <select data-texture>${options}</select>
      </label>
    `;
  }

  private clusterSection(state: ProjectState): string {
    const rows = Object.entries(LAB_CONFIG.cluster)
      .map(([key, range]) =>
        sliderRow(
          'data-cluster',
          key,
          CLUSTER_LABELS[key] ?? key,
          range,
          state.cluster[key as keyof typeof state.cluster]
        )
      )
      .join('');
    return `
      <section class="inspector-section parameter-section">
        <div class="section-heading"><span>Cluster</span></div>
        <p class="section-note">Anchor, secondary and debris stones composed as one geological family.</p>
        ${rows}
      </section>
    `;
  }

  private formationSection(state: ProjectState): string {
    return `
      <section class="inspector-section parameter-section">
        <div class="section-heading"><span>Formation</span></div>
        <p class="section-note">Columns, ledges and paving grown from one seed. Moss needs the Moss stage switched on.</p>
        ${sliderRow('data-stone', 'seed', 'Seed', LAB_CONFIG.stone.seed, state.seed)}
        ${this.settingRows('formation', LAB_CONFIG.formation, FORMATION_LABELS, state.formation)}
        <label class="toggle-row"><span>Figure for scale</span><input data-setting-toggle="surface:figure" type="checkbox" ${state.surface.figure ? 'checked' : ''}></label>
      </section>
    `;
  }

  private fieldSection(state: ProjectState): string {
    const rows = Object.entries(LAB_CONFIG.field)
      .map(([key, range]) =>
        sliderRow(
          'data-field',
          key,
          FIELD_LABELS[key] ?? key,
          range,
          state.field[key as keyof typeof state.field]
        )
      )
      .join('');
    return `
      <section class="inspector-section parameter-section">
        <div class="section-heading"><span>Stone field</span></div>
        <p class="section-note">Streamed chunk batches with distance LOD, exactly as the world renders them.</p>
        ${rows}
      </section>
    `;
  }

  private settingRows(
    section: 'floor' | 'light' | 'brush' | 'walk' | 'formation',
    table: Readonly<Record<string, ControlRange>>,
    labels: Readonly<Record<string, string>>,
    values: object
  ): string {
    return Object.entries(table)
      .map(([key, range]) =>
        sliderRow(
          'data-setting',
          `${section}:${key}`,
          labels[key] ?? key,
          range,
          (values as Record<string, number>)[key]
        )
      )
      .join('');
  }

  private lookSection(state: ProjectState): string {
    const looks = STONE_STYLES.map(
      (style) =>
        `<button class="tag-chip ${state.surface.style === style ? 'is-active' : ''}" data-inspector-action="look:${style}">${escapeHtml(LOOKS_CONFIG.looks[style].label)}</button>`
    ).join('');
    return `
      <section class="inspector-section">
        <div class="section-heading"><span>Look</span></div>
        <div class="rock-list" role="group" aria-label="Look">${looks}</div>
      </section>
    `;
  }

  private sculptSection(state: ProjectState): string {
    const { active, tool, symmetry } = state.sculpt;
    const tools = SCULPT_TOOLS.map(
      ({ id, label, hint }) =>
        `<button class="tag-chip ${active && tool === id ? 'is-active' : ''}" data-sculpt-tool="${id}" title="${escapeHtml(hint)}">${escapeHtml(label)}</button>`
    ).join('');
    return `
      <section class="inspector-section">
        <div class="section-heading"><span>Sculpt</span><small>${active ? 'on' : state.sculptLayer === null ? 'off' : 'edited'}</small></div>
        <div class="rock-list" role="group" aria-label="Sculpting tool">${tools}</div>
        ${active ? this.settingRows('brush', LAB_CONFIG.sculpt, BRUSH_LABELS, state.brush) : '<p class="section-note">Pick a tool, then drag on the stone. Drag beside it to orbit.</p>'}
        ${active ? `<label class="toggle-row"><span>Mirror left and right</span><input data-setting-toggle="sculpt:symmetry" type="checkbox" ${symmetry ? 'checked' : ''}></label>` : ''}
        <div class="preset-file-actions">
          ${active ? '<button class="preset-file-button" data-setting-button="sculpt:active:false">Done</button>' : ''}
          ${state.sculptLayer === null ? '' : '<button class="preset-file-button" data-inspector-action="clear-sculpt">Clear edits</button>'}
        </div>
      </section>
    `;
  }

  private walkSection(state: ProjectState): string {
    return `
      <section class="inspector-section parameter-section">
        <div class="section-heading"><span>Course and walker</span></div>
        ${selectRow('data-setting-select="arena:place"', 'Walk on', WALK_PLACES, state.arena.place)}
        <p class="section-note">Course platforms are cut from the current stone; the scene is the one in Cluster. Set View to Walkable slope to see where feet can hold.</p>
        ${this.settingRows('walk', LAB_CONFIG.walk, WALK_LABELS, state.walk)}
      </section>
    `;
  }

  private floorSection(state: ProjectState): string {
    const grounds = labelled(ROCK_TEXTURE_CONFIG.grounds);
    return `
      <section class="inspector-section parameter-section">
        <div class="section-heading"><span>Floor</span></div>
        ${selectRow('data-setting-select="floor:key"', 'Surface', grounds, state.floor.key)}
        ${selectRow('data-setting-select="floor:apron"', 'Around the stones', grounds, state.floor.apron)}
        ${this.settingRows('floor', LAB_CONFIG.floor, FLOOR_LABELS, state.floor)}
      </section>
    `;
  }

  private viewportSection(state: ProjectState): string {
    const { style, debugView, sky, backdrop, quality } = state.surface;
    const qualities = [{ id: 'auto', label: 'Automatic' }, ...labelled(DRESSING_CONFIG.quality)];
    return `
      <section class="inspector-section parameter-section">
        <div class="section-heading"><span>Shading and light</span></div>
        ${selectRow('data-setting-select="surface:debugView"', 'View', STONE_DEBUG_VIEWS, debugView)}
        ${selectRow('data-setting-select="surface:quality"', 'Quality', qualities, quality)}
        ${selectRow('data-setting-select="surface:backdrop"', 'Backdrop', labelled(LOOKS_CONFIG.backdrops), backdrop)}
        ${isPhysicalStyle(style) || backdrop === 'sky' ? selectRow('data-setting-select="surface:sky"', 'Sky', labelled(ROCK_TEXTURE_CONFIG.skies), sky) : ''}
        ${selectRow('data-environment', 'Light colours', ENVIRONMENT_OPTIONS, state.environment)}
        ${this.settingRows('light', LAB_CONFIG.light, LIGHT_LABELS, state.light)}
      </section>
    `;
  }

  private handleClick(event: Event): void {
    const target = event.target as HTMLElement | null;
    const tool = target?.closest<HTMLElement>('[data-sculpt-tool]')?.dataset.sculptTool;
    if (tool !== undefined) {
      this.callbacks.onSetting('sculpt', 'tool', tool, true);
      return;
    }
    const button = target?.closest<HTMLElement>('[data-setting-button]')?.dataset.settingButton;
    if (button !== undefined) {
      const [section, key, value] = button.split(':');
      this.callbacks.onSetting(section as SettingSection, key, value === 'true', true);
      return;
    }
    const action = target?.closest<HTMLElement>('[data-inspector-action]')?.dataset.inspectorAction;
    if (action !== undefined) {
      this.callbacks.onAction(action as InspectorAction);
    }
  }

  private handleInput(event: Event, commit: boolean): void {
    const target = event.target as HTMLElement | null;
    if (target === null) {
      return;
    }

    if (target instanceof HTMLSelectElement) {
      if (!commit) {
        return;
      }
      if (target.hasAttribute('data-palette')) {
        this.callbacks.onPalette(target.value as StonePaletteKey);
      } else if (target.hasAttribute('data-texture')) {
        this.callbacks.onTexture(target.value as RockTextureKey);
      } else if (target.dataset.settingSelect !== undefined) {
        const [section, key] = target.dataset.settingSelect.split(':');
        this.callbacks.onSetting(section as SettingSection, key, target.value, true);
      } else if (target.hasAttribute('data-environment')) {
        this.callbacks.onEnvironment(target.value as ProjectState['environment']);
      }
      return;
    }

    if (!(target instanceof HTMLInputElement)) {
      return;
    }

    if (target.type === 'checkbox') {
      if (!commit) {
        return;
      }
      if (target.dataset.settingToggle !== undefined) {
        const [section, key] = target.dataset.settingToggle.split(':');
        this.callbacks.onSetting(section as SettingSection, key, target.checked, true);
      } else if (target.dataset.toggle === 'quality') {
        this.callbacks.onQuality(target.checked);
      } else if (target.dataset.toggle === 'formationPair') {
        this.callbacks.onFormationPair(target.checked);
      }
      return;
    }

    const value = Number(target.value);
    if (!Number.isFinite(value)) {
      return;
    }
    this.syncTwin(target);

    const setting = target.dataset.setting;
    if (setting !== undefined) {
      const [section, key] = setting.split(':');
      this.callbacks.onSetting(section as SettingSection, key, value, commit);
      return;
    }
    const stone = target.dataset.stone;
    if (stone !== undefined) {
      this.callbacks.onStoneNumber(stone as 'seed' | 'scale' | 'valueScale', value, commit);
      return;
    }
    const stageParamKey = target.dataset.stageParam;
    if (stageParamKey !== undefined) {
      const [kind, key] = stageParamKey.split(':');
      this.callbacks.onStageParam(kind as StoneStageKind, key, value, commit);
      return;
    }
    const cluster = target.dataset.cluster;
    if (cluster !== undefined) {
      this.callbacks.onClusterNumber(cluster, value, commit);
      return;
    }
    const field = target.dataset.field;
    if (field !== undefined) {
      this.callbacks.onFieldNumber(field, value, commit);
    }
  }

  /** Keep the paired range/number input in step without a full re-render. */
  private syncTwin(source: HTMLInputElement): void {
    const row = source.closest('.parameter-row');
    if (row === null) {
      return;
    }
    for (const input of row.querySelectorAll<HTMLInputElement>('input')) {
      if (input !== source) {
        input.value = source.value;
      }
    }
  }
}
