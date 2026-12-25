import type { StateChangeReason } from '../app/AppState';
import { canPickRocks, choosePieces, chosenPieces, dealPieces, kitOf, type KitOwner } from '../app/PieceKits';
import { applyAmbience, applyLook, startingPoint } from '../app/PresetDraft';
import { hasSceneSize, type ProjectState } from '../app/ProjectState';
import { AMBIENCE_CONFIG, PRESET_AMBIENCE } from '../config/ambienceConfig';
import { isFacetedRockId } from '../config/facetedRockConfig';
import { CRYSTAL_CONFIG } from '../config/crystalConfig';
import { DRESSING_CONFIG, GROUND_GROWTH } from '../config/dressingConfig';
import { CAVE_KEYS, isCaveId, isFormationId } from '../config/formationConfig';
import { isFracturedRockId } from '../config/fracturedRockConfig';
import {
  humanise,
  INTERFACE_CONFIG,
  settingLabel,
  type InspectorTab,
  type StoneFamily
} from '../config/interfaceConfig';
import { LIBRARY_CONFIG } from '../config/libraryConfig';
import { LAB_CONFIG, type ControlRange } from '../config/labConfig';
import { BACKDROP_SKYLINE, LOOKS_CONFIG, type GradientBackdrop } from '../config/looksConfig';
import type { TexturedPart } from '../config/materialConfig';
import { PIECE_CONFIG } from '../config/pieceConfig';
import { SETTLEMENT_CONFIG } from '../config/settlementConfig';
import { FROM_SCENE } from '../settlement/PathSettings';
import { ROCK_TEXTURE_CONFIG } from '../config/rockTextureConfig';
import type { PieceControls, PieceScope, SourceKind } from '../stones/RockSource';
import { levelSetOf, normalizeLevels, withLevel, type LevelSpec } from '../stones/DetailLevels';
import {
  STONE_STAGE_DEFINITIONS,
  STONE_STAGE_ORDER,
  stageParamRange,
  type StoneStage,
  type StoneStageKind
} from '../stones/StoneStages';
import {
  isPhysicalStyle,
  STONE_DEBUG_VIEWS,
  STONE_STYLES,
  type StoneStyle
} from '../world/stones/StoneLayerShader';
import { materialGroups } from './MaterialControls';
import { splatGroups } from './SplatControls';
import { NO_TRACKS, LOOSE_SAND, PLAIN_SNOW, SNOW_CONFIG } from '../config/snowConfig';
import { isLivelySnow, isLooseSand, withSnowKind } from '../snow/SnowSettings';
import { STONE_PALETTES, type StoneLinearColor, type StonePalette } from '../world/stones/StonePalette';

/** Ranges with more steps than this are picked by number, not by dragging. */
const DRAGGABLE_STEPS = 5000;

export type ControlValue = number | string | boolean;

export interface ControlOption {
  readonly id: string;
  readonly label: string;
  /** CSS colour or gradient shown beside the label. */
  readonly swatch?: string;
}

interface ControlBase<T extends ControlValue> {
  readonly id: string;
  readonly label: string;
  readonly reason: StateChangeReason;
  readonly read: (state: ProjectState) => T;
  readonly write: (draft: ProjectState, value: T) => void;
  /** Left alone by Randomise. */
  readonly fixed?: boolean;
  /** An effect that Randomise leaves alone while the starting point has it at its default. */
  readonly optional?: boolean;
  /** Finds the control in a search, besides its label. */
  readonly words?: string;
}

export interface RangeControl extends ControlBase<number> {
  readonly type: 'range' | 'number';
  readonly range: ControlRange;
}

export interface ChoiceControl extends ControlBase<string> {
  readonly type: 'select' | 'chips' | 'swatches' | 'materials';
  readonly options: readonly ControlOption[];
}

export interface ToggleControl extends ControlBase<boolean> {
  readonly type: 'toggle';
}

/** Several detail pieces at once; the value is their keys joined by commas. */
export interface PiecesControl extends ControlBase<string> {
  readonly type: 'pieces';
  readonly owner: KitOwner;
  /** The seed that deals the chosen pieces out. */
  readonly deal: RangeControl;
}

/** A line of text about what has been built; its value comes from the Inspector's facts. */
export interface FactControl extends ControlBase<string> {
  readonly type: 'fact';
}

/** A colour as six hex digits. */
export interface ColorControl extends ControlBase<string> {
  readonly type: 'color';
}

export interface TextControl extends ControlBase<string> {
  readonly type: 'text';
  /** Longest text, in characters. */
  readonly most: number;
}

/** Images that a part of a material wears; the value is their names by map, as JSON. */
export interface ImagesControl extends ControlBase<string> {
  readonly type: 'images';
  readonly part: TexturedPart;
}

export type Control =
  | RangeControl
  | ChoiceControl
  | ToggleControl
  | PiecesControl
  | FactControl
  | ColorControl
  | TextControl
  | ImagesControl;

/** A button in a group that runs one of the Shell's commands. */
export interface GroupAction {
  readonly command: string;
  readonly label: string;
}

export interface ActionRow {
  readonly label?: string;
  readonly actions: readonly GroupAction[];
}

export interface ControlGroup {
  readonly id: string;
  readonly tab: InspectorTab;
  readonly label: string;
  readonly note?: string;
  readonly controls: readonly Control[];
  readonly actions?: readonly ActionRow[];
  /** The pipeline stage this group edits, which can be switched on and off. */
  readonly stage?: StoneStageKind;
  /** Has its own place in the interface and only turns up in a search here. */
  readonly searchOnly?: boolean;
  /** Closed until it is opened. */
  readonly folded?: boolean;
  /** Returns more to the starting point than the controls can. */
  readonly restore?: (draft: ProjectState, start: ProjectState) => void;
}

type NumberSection = 'cluster' | 'formation' | 'paths' | 'field' | 'floor' | 'snow' | 'light' | 'weather' | 'post' | 'cave' | 'walk' | 'brush';

/** Controls that trade speed for detail rather than change the design. */
const COST_KEYS = new Set(['formation.detail', 'facets.detail', 'strata.detail']);

const OPTIONAL_KEYS = new Set(['light.stars', 'light.aurora', 'light.auroraHue']);
const OPTIONAL_SECTIONS: ReadonlySet<NumberSection> = new Set(['weather', 'post', 'paths', 'snow']);

const REASONS: Record<NumberSection, StateChangeReason> = {
  cluster: 'cluster',
  formation: 'formation',
  paths: 'formation',
  field: 'field',
  floor: 'floor',
  snow: 'floor',
  light: 'light',
  weather: 'light',
  post: 'light',
  cave: 'light',
  walk: 'walk',
  brush: 'viewport'
};

function rangeType({ min, max, step }: ControlRange): RangeControl['type'] {
  return (max - min) / step > DRAGGABLE_STEPS ? 'number' : 'range';
}

/** One control per entry of a lab.yaml table. */
function sectionControls(section: NumberSection, table: string = section): RangeControl[] {
  const ranges = LAB_CONFIG[table as 'floor'];
  return Object.entries(ranges).map(([key, range]) => ({
    id: `${section}.${key}`,
    type: rangeType(range),
    label: settingLabel(table, key),
    reason: REASONS[section],
    range,
    fixed: COST_KEYS.has(`${section}.${key}`),
    optional: OPTIONAL_SECTIONS.has(section) || OPTIONAL_KEYS.has(`${section}.${key}`),
    read: (state) => (state[section] as unknown as Record<string, number>)[key],
    write: (draft, value) => {
      (draft[section] as unknown as Record<string, number>)[key] = value;
    }
  }));
}

function stoneControl(key: 'seed' | 'scale' | 'valueScale'): RangeControl {
  const range = LAB_CONFIG.stone[key];
  return {
    id: `stone.${key}`,
    type: rangeType(range),
    label: settingLabel('stone', key),
    reason: 'stone',
    range,
    fixed: key === 'scale',
    read: (state) => state[key],
    write: (draft, value) => {
      draft[key] = value;
    }
  };
}

function toggle(
  id: string,
  label: string,
  reason: StateChangeReason,
  key: 'quality' | 'formationPair' | 'wireframe'
): ToggleControl {
  return {
    id,
    type: 'toggle',
    label,
    reason,
    fixed: true,
    read: (state) => state[key],
    write: (draft, value) => {
      draft[key] = value;
    }
  };
}

const labelled = (table: Readonly<Record<string, { readonly label: string }>>): ControlOption[] =>
  Object.entries(table).map(([id, { label }]) => ({ id, label }));

const skySwatch = ({ top, middle, horizon }: GradientBackdrop): string =>
  `linear-gradient(${top}, ${middle}, ${horizon})`;

const BACKDROP_OPTIONS: readonly ControlOption[] = Object.entries(LOOKS_CONFIG.backdrops).map(
  ([id, { label, color, gradient }]) => ({
    id,
    label,
    swatch: gradient === undefined ? color : skySwatch(gradient)
  })
);

const SKYLINE_OPTIONS: readonly ControlOption[] = [
  { id: BACKDROP_SKYLINE, label: 'As the backdrop' },
  ...labelled(LOOKS_CONFIG.skylines)
];

const named = (table: Readonly<Record<string, string>>): ControlOption[] =>
  Object.entries(table).map(([id, label]) => ({ id, label }));

function cssColor({ r, g, b }: StoneLinearColor): string {
  return `color(srgb-linear ${r.toFixed(4)} ${g.toFixed(4)} ${b.toFixed(4)})`;
}

const PALETTE_OPTIONS: readonly ControlOption[] = Object.entries(
  STONE_PALETTES as Readonly<Record<string, StonePalette>>
).map(([id, { shadow, mid, light }]) => ({
  id,
  label: INTERFACE_CONFIG.palettes[id] ?? humanise(id),
  swatch: `linear-gradient(135deg, ${cssColor(light)} 25%, ${cssColor(mid)} 25% 70%, ${cssColor(shadow)} 70%)`
}));

function choice(
  type: ChoiceControl['type'],
  id: string,
  label: string,
  options: readonly ControlOption[],
  reason: StateChangeReason,
  read: (state: ProjectState) => string,
  write: (draft: ProjectState, value: string) => void,
  fixed = true
): ChoiceControl {
  return { id, type, label, options, reason, read, write, fixed };
}

/** The sky of an ambience over its ground, with the sun's side brighter. */
function ambienceSwatch(backdrop: string): string | undefined {
  const { color, gradient, air } = LOOKS_CONFIG.backdrops[backdrop];
  if (gradient === undefined || air === undefined) {
    return color;
  }
  const { top, middle, horizon } = gradient;
  return [
    `radial-gradient(circle at 24% 62%, ${air.sunward}, transparent 46%)`,
    `linear-gradient(${top}, ${middle} 38%, ${horizon} 66%, ${air.land} 67%, ${air.ground ?? air.away} 80%)`
  ].join(', ');
}

const AMBIENCE_CONTROL = choice(
  'swatches',
  'ambience',
  'Ambience',
  [
    { id: PRESET_AMBIENCE, label: 'As the preset' },
    ...Object.entries(AMBIENCE_CONFIG.ambiences).map(([id, { label, backdrop }]) => ({
      id,
      label,
      swatch: ambienceSwatch(backdrop)
    }))
  ],
  'surface',
  ({ ambience }) => ambience,
  applyAmbience
);

const WEATHER_CONTROL = choice(
  'chips',
  'weather.kind',
  'Kind',
  labelled(AMBIENCE_CONFIG.weather.kinds),
  'light',
  ({ weather }) => weather.kind,
  (draft, value) => {
    draft.weather.kind = value;
  }
);

const surfaceChoice = (
  type: ChoiceControl['type'],
  key: 'backdrop' | 'skyline' | 'debugView' | 'sky' | 'quality' | 'mesh',
  label: string,
  options: readonly ControlOption[]
): ChoiceControl =>
  choice(
    type,
    `surface.${key}`,
    label,
    options,
    'surface',
    (state) => state.surface[key],
    (draft, value) => {
      (draft.surface as unknown as Record<string, string>)[key] = value;
    }
  );

const floorChoice = (key: 'key' | 'apron', label: string): ChoiceControl =>
  choice(
    'select',
    `floor.${key}`,
    label,
    labelled(ROCK_TEXTURE_CONFIG.grounds),
    'floor',
    (state) => state.floor[key],
    (draft, value) => {
      draft.floor[key] = value;
    },
    false
  );

const GROWTH_CONTROL = choice(
  'select',
  'floor.growth',
  'Kind of plants',
  [{ id: GROUND_GROWTH, label: 'As the ground' }, ...labelled(DRESSING_CONFIG.growths)],
  'floor',
  (state) => state.floor.growth,
  (draft, value) => {
    draft.floor.growth = value;
  }
);

function findStage(state: ProjectState, kind: StoneStageKind): StoneStage | undefined {
  return state.stages.find((stage) => stage.kind === kind);
}

export function isStageOn(state: ProjectState, kind: StoneStageKind): boolean {
  return findStage(state, kind)?.enabled ?? false;
}

export function setStage(draft: ProjectState, kind: StoneStageKind, enabled: boolean): void {
  const stage = findStage(draft, kind);
  if (stage !== undefined && STONE_STAGE_DEFINITIONS[kind].locked !== true) {
    stage.enabled = enabled;
  }
}

function stageTab(kind: StoneStageKind): InspectorTab {
  return INTERFACE_CONFIG.tabs.find(({ stages }) => stages?.includes(kind))?.id ?? 'surface';
}

function stageGroup(kind: StoneStageKind): ControlGroup {
  const { label, description, params } = STONE_STAGE_DEFINITIONS[kind];
  const ranges = params.map(({ key, label: name }): RangeControl => {
    const range = stageParamRange(kind, key);
    return {
      id: `${kind}.${key}`,
      type: rangeType(range),
      label: name,
      reason: 'stages',
      range,
      fixed: COST_KEYS.has(`${kind}.${key}`),
      read: (state) => findStage(state, kind)?.params[key] ?? range.default,
      write: (draft, value) => {
        const stage = findStage(draft, kind);
        if (stage !== undefined) {
          stage.params[key] = value;
          stage.enabled = true;
        }
      }
    };
  });
  const scan = choice(
    'select',
    'texture.key',
    'Scan',
    labelled(ROCK_TEXTURE_CONFIG.surfaces),
    'stages',
    (state) => state.textureKey,
    (draft, value) => {
      draft.textureKey = value as ProjectState['textureKey'];
      setStage(draft, 'texture', true);
    },
    false
  );
  return {
    id: kind,
    tab: stageTab(kind),
    label,
    note: description,
    stage: kind,
    controls: kind === 'texture' ? [scan, ...ranges] : ranges
  };
}

const STAGE_GROUPS = STONE_STAGE_ORDER.map(stageGroup);

function lookGroups(state: ProjectState): ControlGroup[] {
  const style = choice(
    'chips',
    'surface.style',
    'Style',
    STONE_STYLES.map((id) => ({ id, label: LOOKS_CONFIG.looks[id].label })),
    'project',
    ({ surface }) => surface.style,
    (draft, value) => applyLook(draft, value as StoneStyle)
  );
  const palette = choice(
    'chips',
    'stone.palette',
    'Palette',
    PALETTE_OPTIONS,
    'stone',
    ({ paletteKey }) => paletteKey,
    (draft, value) => {
      draft.paletteKey = value as ProjectState['paletteKey'];
    },
    false
  );
  return [
    {
      id: 'style',
      tab: 'look',
      label: 'Style',
      controls: [
        style,
        surfaceChoice('chips', 'backdrop', 'Backdrop', BACKDROP_OPTIONS),
        ...(LOOKS_CONFIG.backdrops[state.surface.backdrop].gradient === undefined
          ? []
          : [surfaceChoice('chips', 'skyline', 'Skyline', SKYLINE_OPTIONS)])
      ]
    },
    ...(state.mode === 'field'
      ? []
      : [
          {
            id: 'palette',
            tab: 'look',
            label: 'Colour',
            controls: [palette, stoneControl('valueScale')]
          } as const
        ]),
    {
      id: 'inspect',
      tab: 'look',
      label: 'Display',
      note: 'How much fine detail is drawn, and single ingredients of the shading.',
      controls: [
        surfaceChoice('select', 'quality', 'Quality', [
          { id: 'auto', label: 'Automatic' },
          ...labelled(DRESSING_CONFIG.quality)
        ]),
        surfaceChoice('select', 'mesh', 'Rock and snow mesh', labelled(DRESSING_CONFIG.meshes)),
        surfaceChoice('select', 'debugView', 'View', STONE_DEBUG_VIEWS),
        toggle('viewport.wireframe', 'Wireframe', 'viewport', 'wireframe')
      ]
    }
  ];
}

const MESH_CONTROL: RangeControl = {
  id: 'brush.resolution',
  type: 'range',
  label: settingLabel('sculpt', 'resolution'),
  reason: 'sculpt',
  range: LAB_CONFIG.sculpt.resolution,
  fixed: true,
  read: ({ brush }) => brush.resolution,
  write: (draft, value) => {
    draft.brush.resolution = value;
    draft.sculptLayer = null;
  }
};

/** Brush sliders shown over the viewport while sculpting. */
export const BRUSH_CONTROLS: readonly RangeControl[] = sectionControls('brush', 'sculpt').filter(
  ({ id }) => id !== MESH_CONTROL.id
);

function stoneGroups(state: ProjectState, family: StoneFamily): ControlGroup[] {
  if (state.mode !== 'single') {
    return [];
  }
  const generated: Control[] = [
    toggle('stone.quality', 'Best-of-N silhouette', 'stone', 'quality'),
    toggle('stone.formationPair', 'Split into a pair', 'stone', 'formationPair')
  ];
  return [
    {
      id: 'stone',
      tab: 'shape',
      label: 'Stone',
      controls: [
        ...(family === 'model' || family === 'formation' ? [] : [stoneControl('seed')]),
        stoneControl('scale'),
        ...(family === 'clipped' ? generated : [])
      ]
    },
    {
      id: 'mesh',
      tab: 'shape',
      label: 'Sculpting mesh',
      note: 'How finely the stone is divided for brushes. Changing it clears sculpted edits.',
      controls: [MESH_CONTROL]
    }
  ];
}

const FIGURE_CONTROL: ToggleControl = {
  id: 'surface.figure',
  type: 'toggle',
  label: 'Figure for scale',
  reason: 'surface',
  fixed: true,
  read: ({ surface }) => surface.figure,
  write: (draft, value) => {
    draft.surface.figure = value;
  }
};

const CAVE_SHAPE = new Set(['formation.height', 'formation.detail', ...CAVE_KEYS.map((key) => `formation.${key}`)]);

const CRYSTAL_LOOK = new Set(['cave.glow', 'cave.flaws', 'cave.motes']);

const crystalChoice = (key: 'crystal' | 'second', label: string): ChoiceControl =>
  choice('select', `cave.${key}`, label, labelled(CRYSTAL_CONFIG.species), 'light', (state) => state.cave[key], (draft, value) => { draft.cave[key] = value; }, false);

const CAVE_GROUPS: readonly ControlGroup[] = [
  {
    id: 'formation',
    tab: 'shape',
    label: 'Cave',
    note: 'A tunnel through ice or rock, grown from one seed. Crystals grow in both.',
    controls: [stoneControl('seed'), ...sectionControls('formation').filter(({ id }) => CAVE_SHAPE.has(id))]
  },
  {
    id: 'cave',
    tab: 'surface',
    label: 'Walls and air',
    note: 'What is frozen in the ice, how light dies away in it, and the lamp and mist inside.',
    controls: sectionControls('cave').filter(({ id }) => !CRYSTAL_LOOK.has(id))
  },
  {
    id: 'crystals',
    tab: 'surface',
    label: 'Crystals',
    note: 'What grows in the cave. Their light falls on rock, water and mist; how many there are is under Shape.',
    controls: [crystalChoice('crystal', 'First crystal'), crystalChoice('second', 'Second crystal'), ...sectionControls('cave').filter(({ id }) => CRYSTAL_LOOK.has(id))]
  }
];

const FORMATION_GROUP: ControlGroup = {
  id: 'formation',
  tab: 'shape',
  label: 'Formation',
  note: 'Columns, ledges and paving grown from one seed. Moss also needs the Moss stage.',
  controls: [stoneControl('seed'), ...sectionControls('formation').filter(({ id }) => id === 'formation.height' || id === 'formation.detail' || !CAVE_SHAPE.has(id)), FIGURE_CONTROL]
};

/** Settings that move nothing on stage but lights and people. */
const LIVELY_KEYS = new Set(['paths.lights', 'paths.villagers']);

function pathGroup({ paths }: ProjectState): ControlGroup {
  const controls = sectionControls('paths').map((control): RangeControl =>
    LIVELY_KEYS.has(control.id) ? { ...control, reason: 'light' } : control
  );
  const [count, ...rest] = controls;
  const auto = { id: FROM_SCENE, label: 'As the ground' };
  const homes = rest.findIndex(({ id }) => id === 'paths.homes');
  const surface = choice(
    'chips', 'paths.surface', 'Trodden surface', [auto, ...labelled(SETTLEMENT_CONFIG.surfaces)], 'formation',
    (state) => state.paths.surface,
    (draft, value) => {
      draft.paths.surface = value as ProjectState['paths']['surface'];
    }
  );
  const style = choice(
    'chips', 'paths.style', 'Style of homes', [auto, ...labelled(SETTLEMENT_CONFIG.homes.styles)], 'formation',
    (state) => state.paths.style,
    (draft, value) => {
      draft.paths.style = value as ProjectState['paths']['style'];
    }
  );
  const trails: readonly Control[] = [...rest.slice(0, homes), surface];
  const settled: readonly Control[] = [rest[homes], style, ...rest.slice(homes + 1)];
  return {
    id: 'paths',
    tab: 'shape',
    label: 'Paths and homes',
    note: 'Walkable trails cut into the rock, up to a viewpoint. Homes stand beside them, and people stroll between.',
    controls: paths.count === 0 ? [count] : [count, ...trails, ...settled]
  };
}

function lightGroups({ surface }: ProjectState): ControlGroup[] {
  const environment = choice(
    'select',
    'viewport.environment',
    'Light colours',
    named(INTERFACE_CONFIG.environments),
    'light',
    (state) => state.environment,
    (draft, value) => {
      draft.environment = value as ProjectState['environment'];
    }
  );
  const sky = surfaceChoice('select', 'sky', 'Sky', labelled(ROCK_TEXTURE_CONFIG.skies));
  const skyShows = isPhysicalStyle(surface.style) || surface.backdrop === 'sky';
  return [
    {
      id: 'ambiences',
      tab: 'light',
      label: 'Ambience',
      note: 'Sky, light, weather and effects for any rock. The rock and the ground stay as they are.',
      controls: [AMBIENCE_CONTROL]
    },
    { id: 'light', tab: 'light', label: 'Sun and sky', controls: sectionControls('light') },
    {
      id: 'ambience',
      tab: 'light',
      label: 'Surroundings',
      controls: skyShows ? [sky, environment] : [environment]
    },
    {
      id: 'weather',
      tab: 'light',
      label: 'Weather',
      note: 'The wind blows from the bearing set under Floor.',
      controls: [WEATHER_CONTROL, ...sectionControls('weather')]
    },
    {
      id: 'post',
      tab: 'light',
      label: 'Picture effects',
      note: 'Shafts, blur and colour split are left out at low quality.',
      controls: sectionControls('post')
    }
  ];
}

function sceneGroups(state: ProjectState): ControlGroup[] {
  const cluster: ControlGroup = {
    id: 'cluster',
    tab: 'scene',
    label: 'Cluster',
    note: 'Large, middle and small stones composed as one family.',
    controls: sectionControls('cluster')
  };
  const formation = isFormationId(state.archetype);
  if (state.mode === 'cluster') {
    return formation ? [] : [cluster];
  }
  if (state.mode === 'field') {
    return [
      {
        id: 'field',
        tab: 'scene',
        label: 'Stone field',
        note: 'Streamed in chunks with distance detail, as a game world renders it.',
        controls: sectionControls('field')
      }
    ];
  }
  if (state.mode !== 'walk') {
    return [];
  }
  const place = choice(
    'chips',
    'arena.place',
    'Walk on',
    named(INTERFACE_CONFIG.walkPlaces),
    'arena',
    ({ arena }) => arena.place,
    (draft, value) => {
      draft.arena.place = value as ProjectState['arena']['place'];
    }
  );
  return [
    {
      id: 'walk',
      tab: 'scene',
      label: 'Course and walker',
      note: 'Platforms are cut from the current stone; the rock scene is the one in Cluster.',
      controls: [place, ...sectionControls('walk').map((control) => ({ ...control, fixed: true }))]
    },
    ...(state.arena.place === 'scene' && !formation ? [cluster] : [])
  ];
}

/** What a search for detail pieces may ask for. */
const PIECE_WORDS = [
  'kit',
  ...Object.values(INTERFACE_CONFIG.sources).map(({ label }) => label),
  ...Object.values(PIECE_CONFIG.kinds),
  ...Object.values(PIECE_CONFIG.roles),
  ...Object.values(PIECE_CONFIG.pieces).map(({ label }) => label)
].join(' ');

const SOURCE_GROUP: ControlGroup = {
  id: 'source',
  tab: 'shape',
  label: 'Rock source',
  searchOnly: true,
  controls: [
    {
      words: PIECE_WORDS,
      ...choice(
        'chips',
        'source.kind',
        'Rocks are',
        labelled(INTERFACE_CONFIG.sources),
        'stone',
        ({ source }) => source.kind,
        (draft, value) => {
          draft.source.kind = value as SourceKind;
        }
      )
    }
  ]
};

const PIECE_SCOPE_CONTROL = choice(
  'chips',
  'source.scope',
  'Choose pieces for',
  named(INTERFACE_CONFIG.pieceScopes),
  'stone',
  ({ source }) => source.scope,
  (draft, value) => {
    draft.source.scope = value as PieceScope;
  }
);

function pieceRange(key: keyof PieceControls): RangeControl {
  const range = LAB_CONFIG.pieces[key];
  return {
    id: `source.${key}`,
    type: rangeType(range),
    label: settingLabel('pieces', key),
    reason: 'stone',
    range,
    read: ({ source }) => source[key],
    write: (draft, value) => {
      draft.source[key] = value;
    }
  };
}

const PIECE_SLIDERS = (Object.keys(LAB_CONFIG.pieces) as (keyof PieceControls)[])
  .filter((key) => key !== 'seed')
  .map(pieceRange);

/** The tiles and the seed that deals them, for the whole scene or for one rock. */
function kitControls(owner: KitOwner): Control[] {
  const deal: RangeControl = {
    ...pieceRange('seed'),
    read: ({ source }) => kitOf(source, owner).seed,
    write: (draft, value) => dealPieces(draft, owner, value)
  };
  const tiles: PiecesControl = {
    id: 'source.pieces',
    type: 'pieces',
    label: 'Detail pieces',
    words: PIECE_WORDS,
    reason: 'stone',
    fixed: true,
    owner,
    deal,
    read: ({ source }) => chosenPieces(source, owner).join(),
    write: (draft, value) => choosePieces(draft, owner, value.split(','))
  };
  return [tiles, deal];
}

/** Why pieces cannot be chosen for what is on stage. */
function piecesObstacle({ mode, arena, sculpt }: ProjectState): string | undefined {
  const { pieceNotes } = INTERFACE_CONFIG;
  if (mode === 'field') {
    return pieceNotes.field;
  }
  if (mode === 'walk' && arena.place === 'course') {
    return pieceNotes.course;
  }
  return mode === 'single' && sculpt.active ? pieceNotes.sculpt : undefined;
}

function pieceGroups(state: ProjectState, picked: number | null): ControlGroup[] {
  const { source } = state;
  if (source.kind === 'procedural') {
    return [SOURCE_GROUP];
  }
  const base = { id: 'pieces', tab: 'shape', label: 'Detail pieces' } as const;
  const obstacle = piecesObstacle(state);
  if (obstacle !== undefined) {
    return [SOURCE_GROUP, { ...base, note: obstacle, controls: [] }];
  }
  const byRock = source.scope === 'rock';
  const unpicked = byRock && picked === null;
  const { walk, pick } = INTERFACE_CONFIG.pieceNotes;
  return [
    SOURCE_GROUP,
    {
      ...base,
      note: unpicked ? (canPickRocks(state) ? pick : walk) : undefined,
      controls: [
        PIECE_SCOPE_CONTROL,
        ...(unpicked ? [] : kitControls(byRock ? picked : null)),
        ...PIECE_SLIDERS
      ],
      restore: (draft, start) => {
        draft.source = { ...structuredClone(start.source), kind: draft.source.kind };
      }
    }
  ];
}

function factLine(id: string, label: string): FactControl {
  return { id, type: 'fact', label, reason: 'viewport', fixed: true, read: () => '', write: () => undefined };
}

/** Id of the line that tells how large the scene came out. */
export const SCENE_FACT = 'scene.extent';
/** Id of the line that tells how many triangles a level has. */
export const levelFact = (index: number): string => `levels.${index}.triangles`;

const OWN_CHOICE = 'own';
/** Command that fits the nearest level to a number of triangles. */
export const fitCommand = (triangles: number): string => `levels-fit-${triangles}`;

const { fitTriangles, levelSets, mostLevels, sceneSize } = LIBRARY_CONFIG;

const SCENE_SIZE_GROUP: ControlGroup = {
  id: 'scene-size',
  tab: 'shape',
  label: 'Scene size',
  note: 'Cliffs and masses grow; collections get more ground and more rocks. Texture, cracks and moss stay life-size.',
  controls: [
    choice(
      'chips',
      'scene.choice',
      'Quick sizes',
      labelled(sceneSize.sizes),
      'cluster',
      ({ scene }) => Object.entries(sceneSize.sizes).find(([, { size }]) => size === scene.size)?.[0] ?? OWN_CHOICE,
      (draft, value) => {
        draft.scene.size = sceneSize.sizes[value]?.size ?? draft.scene.size;
      }
    ),
    {
      id: 'scene.size',
      type: 'range',
      label: 'Times the design',
      reason: 'formation',
      range: LAB_CONFIG.scene.size,
      fixed: true,
      read: ({ scene }) => scene.size,
      write: (draft, value) => {
        draft.scene.size = value;
      }
    },
    factLine(SCENE_FACT, 'Rocks span')
  ]
};

function levelControl(index: number, key: keyof LevelSpec, label: string): RangeControl {
  const range = LAB_CONFIG.levels[key];
  return {
    id: `levels.${index}.${key}`,
    type: 'range',
    label,
    // Only the nearest level stands on stage.
    reason: index === 0 ? 'formation' : 'surface',
    range,
    fixed: true,
    read: ({ levels }) => levels[index]?.[key] ?? range.min,
    write: (draft, value) => {
      if (draft.levels[index] !== undefined) {
        draft.levels = withLevel(draft.levels, index, { [key]: value });
      }
    }
  };
}

const LEVEL_SET_CONTROL = choice(
  'chips',
  'levels.set',
  'Start from',
  labelled(levelSets),
  'surface',
  ({ levels }) => levelSetOf(levels) ?? OWN_CHOICE,
  (draft, value) => {
    draft.levels = normalizeLevels(levelSets[value]?.levels ?? draft.levels);
  }
);

function levelGroup({ levels }: ProjectState): ControlGroup {
  return {
    id: 'levels',
    tab: 'shape',
    label: 'Levels of detail',
    note: 'Lighter meshes for rocks seen from afar. Exports, recipes and games get them; distances are in scene sizes.',
    controls: [
      LEVEL_SET_CONTROL,
      ...levels.flatMap((_, index) => [
        factLine(levelFact(index), index === 0 ? 'Level 1, nearest' : `Level ${index + 1}`),
        levelControl(index, 'detail', 'Mesh density'),
        ...(index === 0 ? [] : [levelControl(index, 'reach', 'Starts at distance')])
      ])
    ],
    actions: [
      {
        actions: [
          { command: 'levels-show', label: 'Show on stage' },
          ...(levels.length < mostLevels ? [{ command: 'levels-add', label: 'Add level' }] : []),
          ...(levels.length > 1 ? [{ command: 'levels-remove', label: 'Remove last' }] : [])
        ]
      },
      {
        label: 'Fit level 1 to a number of triangles',
        actions: fitTriangles.map((count) => ({ command: fitCommand(count), label: `${count / 1000}k` }))
      }
    ]
  };
}

function stoneFamily(state: ProjectState): StoneFamily {
  if (state.modelKey !== null && state.mode === 'single') {
    return 'model';
  }
  if (isFacetedRockId(state.archetype)) {
    return 'faceted';
  }
  if (isFormationId(state.archetype)) {
    return 'formation';
  }
  return isFracturedRockId(state.archetype) ? 'fractured' : 'clipped';
}

/** Command of the button that sets a walker down in the scene. */
export const WALK_IN_SNOW = 'walk-in-snow';

const groundKind = (label: string, options: readonly ControlOption[]): ChoiceControl => choice(
  'chips', 'snow.kind', label, options, 'floor',
  ({ snow }) => snow.kind,
  (draft, value) => {
    draft.snow = withSnowKind(draft.snow, value);
  }
);

const SNOW_KIND_CONTROL = groundKind('Kind of snow', labelled(Object.fromEntries(Object.entries(SNOW_CONFIG.kinds).filter(([, { ground }]) => ground === undefined))));
const SAND_KIND_CONTROL = groundKind('Ground', [{ id: PLAIN_SNOW, label: 'Firm sand' }, { id: LOOSE_SAND, label: SNOW_CONFIG.kinds[LOOSE_SAND].label }]);

const TRACKS_CONTROL = choice(
  'chips', 'snow.tracks', 'Tracks', labelled(SNOW_CONFIG.tracks), 'floor',
  ({ snow }) => snow.tracks,
  (draft, value) => {
    draft.snow.tracks = value;
  }
);

const SNOW_CONTROLS = sectionControls('snow');
const TRACK_CONTROLS_FROM = SNOW_CONTROLS.findIndex(({ id }) => id === 'snow.trails');

/** Snow for scenes that have any: how it looks, and what went through it. */
/** Sliders of the snow section that mean something in sand. */
const SAND_KEYS = new Set(['snow.streaming', 'snow.trackDepth', 'snow.rim']);

function sandGroup({ snow }: ProjectState): ControlGroup {
  return {
    id: 'snow',
    tab: 'floor',
    label: 'Sand',
    note: 'Loose sand takes footprints that cave in, and the wind runs over it. Sand off ridges and ledges is under Light, Weather.',
    ...(isLooseSand(snow) && { actions: [{ actions: [{ command: WALK_IN_SNOW, label: 'Walk in this sand' }] }] }),
    controls: [SAND_KIND_CONTROL, ...(isLooseSand(snow) ? SNOW_CONTROLS.filter(({ id }) => SAND_KEYS.has(id)) : [])]
  };
}

function snowGroups(state: ProjectState): ControlGroup[] {
  const { snow, floor, stages, surface } = state;
  if (SNOW_CONFIG.sand.floors.includes(floor.key) && isPhysicalStyle(surface.style)) {
    return [sandGroup(state)];
  }
  const lies = SETTLEMENT_CONFIG.scenes.snow.includes(floor.key) ||
    stages.some(({ kind, enabled }) => kind === 'snow' && enabled);
  if (!lies || !isPhysicalStyle(surface.style)) {
    return [];
  }
  const lively = isLivelySnow(snow);
  return [
    {
      id: 'snow',
      tab: 'floor',
      label: 'Snow',
      note: 'A kind sets the sliders below it. Snow on the rocks follows.',
      controls: [SNOW_KIND_CONTROL, ...(lively ? SNOW_CONTROLS.slice(0, TRACK_CONTROLS_FROM) : [])]
    },
    ...(lively ? [{
      id: 'tracks',
      tab: 'floor' as const,
      label: 'Tracks in the snow',
      note: 'Trails go round rocks and end at water. Walk through the snow to leave your own.',
      actions: [{ actions: [{ command: WALK_IN_SNOW, label: 'Walk in this snow' }] }],
      controls: [TRACKS_CONTROL, ...(snow.tracks === NO_TRACKS ? SNOW_CONTROLS.filter(({ id }) => id === 'snow.trackDepth' || id === 'snow.rim') : SNOW_CONTROLS.slice(TRACK_CONTROLS_FROM))]
    }] : [])
  ];
}

/**
 * Every control that has an effect on what is on stage, in display order.
 * `picked` is the place of the rock that is picked, where rocks have kits of their own.
 */
export function controlGroups(state: ProjectState, picked: number | null = null): readonly ControlGroup[] {
  const family = stoneFamily(state);
  // Ice has a shader and a floor of its own.
  const cave = (state.mode === 'cluster' || state.mode === 'walk') && isCaveId(state.archetype);
  const stages = cave ? [] : STAGE_GROUPS.filter(({ stage }) => {
    const families = INTERFACE_CONFIG.stageFamilies[stage as string];
    return families === undefined || families.includes(family);
  }).filter(({ tab }) => state.mode !== 'field' || tab !== 'shape');
  const [stone, ...mesh] = stoneGroups(state, family);
  return [
    ...lookGroups(state),
    ...splatGroups(state),
    ...pieceGroups(state, picked),
    ...(hasSceneSize(state) ? [SCENE_SIZE_GROUP] : []),
    ...(state.mode === 'cluster' ? [levelGroup(state)] : []),
    ...(family === 'formation' && state.mode !== 'field' ? (isCaveId(state.archetype) ? CAVE_GROUPS : [FORMATION_GROUP, pathGroup(state)]) : []),
    ...(state.mode === 'field' || cave ? [] : materialGroups(state)),
    ...(stone === undefined ? [] : [stone]),
    ...stages,
    ...mesh,
    ...(state.mode === 'single' ? [levelGroup(state)] : []),
    ...(cave ? [] : snowGroups(state)),
    ...(cave ? [] : [{
      id: 'floor',
      tab: 'floor' as const,
      label: 'Ground',
      controls: [
        floorChoice('key', 'Surface'),
        floorChoice('apron', 'Around the stones'),
        GROWTH_CONTROL,
        ...sectionControls('floor')
      ]
    }]),
    ...lightGroups(state),
    ...sceneGroups(state)
  ];
}

export function writeControl(draft: ProjectState, control: Control, value: ControlValue): void {
  (control.write as (draft: ProjectState, value: ControlValue) => void)(draft, value);
}

/** Whether a control differs from the preset the project started from. */
export function isChanged(state: ProjectState, control: Control): boolean {
  return control.read(state) !== control.read(startingPoint(state));
}

export function isGroupChanged(state: ProjectState, group: ControlGroup): boolean {
  const { stage } = group;
  return (
    (stage !== undefined && isStageOn(state, stage) !== isStageOn(startingPoint(state), stage)) ||
    group.controls.some((control) => isChanged(state, control))
  );
}

/** Return a whole group to the project's starting point. */
export function resetGroup(draft: ProjectState, group: ControlGroup): void {
  const start = startingPoint(draft);
  group.restore?.(draft, start);
  for (const control of group.controls) {
    if (isChanged(draft, control)) {
      writeControl(draft, control, control.read(start));
    }
  }
  if (group.stage !== undefined) {
    setStage(draft, group.stage, isStageOn(start, group.stage));
  }
}

/** Round to the control's step and keep it inside its range. */
export function snapToRange(value: number, { min, max, step }: ControlRange): number {
  const snapped = min + Math.round((value - min) / step) * step;
  return Number(Math.min(max, Math.max(min, snapped)).toFixed(6));
}

export function formatValue(value: number, { step }: ControlRange): string {
  const decimals = step >= 1 ? 0 : Math.min(3, Math.ceil(-Math.log10(step) - 1e-9));
  return value.toFixed(decimals);
}
