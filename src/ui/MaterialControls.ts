import { editMaterial, editTextures, originOf } from '../app/MaterialShelf';
import type { ProjectState } from '../app/ProjectState';
import { settingLabel } from '../config/interfaceConfig';
import { LAB_CONFIG } from '../config/labConfig';
import {
  GROWTH_KINDS,
  MATERIAL_CONFIG,
  MINERAL_HABITS,
  PATTERN_KINDS,
  TEXTURED_PARTS,
  type MaterialPattern,
  type OutcropHabit,
  type RockMaterial,
  type TexturedPart,
  type VeinHabit
} from '../config/materialConfig';
import { materialOf, normalizeMaterial, type MaterialSettings } from '../mining/MaterialSettings';
import { PLAIN_TEXTURES } from '../mining/OwnMaterials';
import { PLAIN_ROCK } from './MaterialTiles';
import type { ChoiceControl, ColorControl, Control, ControlGroup, ControlOption, ImagesControl, RangeControl, TextControl } from './ParameterCatalog';

const { materials, ranges, labels, styles } = MATERIAL_CONFIG;
type Section = keyof typeof ranges;

/** Settings of a scene that act on ore alone, and so on nothing where the whole rock is the material. */
const VEIN_KEYS = new Set(['amount', 'thickness', 'richness', 'exposure']);
const NONE = 'none';
const WORDS = 'material ore vein mining mineral';

const named = (table: Readonly<Record<string, string>>, keys: readonly string[] = Object.keys(table)): ControlOption[] =>
  keys.map((id) => ({ id, label: table[id] }));

/** Usual numbers of a section, for a part that a material gets for the first time. */
const usual = <T>(section: Section, more: object = {}): T =>
  ({ ...Object.fromEntries(Object.entries(ranges[section]).map(([key, range]) => [key, range.default])), ...more }) as T;

/** Reads and changes one thing about a material, wherever that lives. */
interface Field<T> {
  readonly get: (material: RockMaterial) => T;
  readonly set: (material: RockMaterial, value: T) => RockMaterial;
}

/** Builds the controls that edit the material in use; the built-in one behind it is what they go back to. */
class Editor {
  private readonly original: RockMaterial;

  public constructor(settings: MaterialSettings) {
    this.original = settings.own === undefined ? materialOf(settings) : originOf(settings);
  }

  public base<T extends number | string>(id: string, { get, set }: Field<T>): Pick<RangeControl, 'id' | 'reason' | 'fixed' | 'words'> & { read(state: ProjectState): T; write(draft: ProjectState, value: T): void } {
    return {
      id: `material.${id}`,
      reason: 'stages',
      fixed: true,
      words: WORDS,
      read: ({ material }) => get(material?.own ?? this.original),
      write: (draft, value) => editMaterial(draft, (material) => set(material, value))
    };
  }

  public range(section: Section, key: string, field: Field<number>): RangeControl {
    const { label, ...range } = ranges[section][key];
    return { ...this.base(`${section}.${key}`, field), type: 'range', label, range };
  }

  public color(id: string, label: string, field: Field<string>): ColorControl {
    return { ...this.base(id, field), type: 'color', label };
  }

  public select(id: string, label: string, options: readonly ControlOption[], field: Field<string>): ChoiceControl {
    return { ...this.base(id, field), type: 'select', label, options };
  }
}

/** A number straight on a part of a material; the part's usual value stands in where it is absent. */
const partOf = (section: Section, part: 'look' | 'vein' | 'grows', key: string): Field<number> => ({
  get: (material) => (material[part] as unknown as Record<string, number> | undefined)?.[key] ?? ranges[section][key].default,
  set: (material, value) => ({ ...material, [part]: { ...material[part], [key]: value } })
});

const pairOf = (read: (material: RockMaterial) => readonly [number, number], write: (material: RockMaterial, pair: readonly [number, number]) => RockMaterial, index: 0 | 1): Field<number> => ({
  get: (material) => read(material)[index],
  set: (material, value) => {
    const pair = read(material);
    return write(material, index === 0 ? [value, pair[1]] : [pair[0], value]);
  }
});

function lookControls(editor: Editor, { look }: RockMaterial): Control[] {
  const fresh = ['Body', 'Second mineral', 'Dark mineral'].map((label, index) =>
    editor.color(`look.fresh${index}`, label, {
      get: (material) => material.look.fresh[index],
      set: (material, value) => ({ ...material, look: { ...material.look, fresh: material.look.fresh.map((color, at) => (at === index ? value : color)) as unknown as RockMaterial['look']['fresh'] } })
    })
  );
  const mix = (index: 0 | 1): Field<number> => pairOf((material) => material.look.mix, (material, pair) => ({ ...material, look: { ...material.look, mix: pair } }), index);
  const drawing = <T extends string | number>(key: keyof MaterialPattern, fallback: T): Field<T> => ({
    get: ({ look: { pattern } }) => (pattern?.[key] ?? fallback) as T,
    set: (material, value) => ({ ...material, look: { ...material.look, pattern: { ...usual<MaterialPattern>('pattern', { kind: 'beds', color: '#5a5148' }), ...material.look.pattern, [key]: value } } })
  });
  const numbers = Object.keys(ranges.look).filter((key) => key !== 'second' && key !== 'dark');
  return [
    ...fresh,
    editor.color('look.skin', 'Weathered skin', {
      get: (material) => material.look.skin,
      set: (material, value) => ({ ...material, look: { ...material.look, skin: value } })
    }),
    editor.select('look.habit', 'Grain', named(labels.habits, MINERAL_HABITS), {
      get: (material) => material.look.habit,
      set: (material, value) => ({ ...material, look: { ...material.look, habit: value as RockMaterial['look']['habit'] } })
    }),
    editor.range('look', 'second', mix(0)),
    editor.range('look', 'dark', mix(1)),
    ...numbers.map((key) => editor.range('look', key, partOf('look', 'look', key))),
    editor.select('pattern.kind', 'Pattern', [{ id: NONE, label: 'None' }, ...named(labels.patterns, PATTERN_KINDS)], {
      get: (material) => material.look.pattern?.kind ?? NONE,
      set: (material, value) =>
        value === NONE ? { ...material, look: { ...material.look, pattern: undefined } } : drawing<string>('kind', NONE).set(material, value)
    }),
    ...(look.pattern === undefined
      ? []
      : [
          editor.color('pattern.color', 'Pattern colour', drawing<string>('color', '#5a5148')),
          ...Object.keys(ranges.pattern).map((key) => editor.range('pattern', key, drawing(key as keyof MaterialPattern, ranges.pattern[key].default)))
        ])
  ];
}

function breakControls(editor: Editor): Control[] {
  const pieces = (index: 0 | 1): Field<number> =>
    pairOf(
      (material) => material.pieces,
      (material, [fewest, most]) => ({ ...material, pieces: index === 0 ? [fewest, Math.max(fewest, most)] : [Math.min(fewest, most), most] }),
      index
    );
  return [
    editor.select('break.style', 'Breaks into', named(labels.styles, Object.keys(styles)), {
      get: ({ breaks }) => breaks,
      set: (material, value) => ({ ...material, breaks: value })
    }),
    ...Object.keys(ranges.break).map((key) =>
      editor.range('break', key, key === 'fewest' ? pieces(0) : key === 'most' ? pieces(1) : {
        get: (material) => material[key as 'density'],
        set: (material, value) => ({ ...material, [key]: value })
      })
    )
  ];
}

function veinControls(editor: Editor, { vein, grows }: RockMaterial): Control[] {
  const hosts = Object.entries(materials).filter(([, { host }]) => host === undefined).map(([id, { label }]) => ({ id, label }));
  return [
    editor.select('vein.host', 'Runs through', [{ id: NONE, label: 'Nothing, it is the rock' }, ...hosts], {
      get: ({ host = NONE }) => host,
      set: (material, value) =>
        value === NONE
          ? { ...material, host: undefined, vein: undefined }
          : { ...material, host: value, vein: material.vein ?? usual<VeinHabit>('vein') }
    }),
    ...(vein === undefined ? [] : Object.keys(ranges.vein).map((key) => editor.range('vein', key, partOf('vein', 'vein', key)))),
    editor.select('grows.kind', 'Stands out as', [{ id: NONE, label: 'Nothing' }, ...named(labels.growths, GROWTH_KINDS)], {
      get: (material) => material.grows?.kind ?? NONE,
      set: (material, value) => ({ ...material, grows: value === NONE ? undefined : { ...usual<OutcropHabit>('grows'), ...material.grows, kind: value as OutcropHabit['kind'] } })
    }),
    ...(grows === undefined ? [] : Object.keys(ranges.grows).map((key) => editor.range('grows', key, partOf('grows', 'grows', key))))
  ];
}

function textureControls(part: TexturedPart, { textures }: RockMaterial): Control[] {
  const base = { reason: 'stages', fixed: true, words: `${WORDS} texture image photo` } as const;
  const wornBy = ({ material }: ProjectState): NonNullable<RockMaterial['textures']>[TexturedPart] => material?.own?.textures?.[part];
  const images: ImagesControl = {
    ...base,
    id: `material.textures.${part}`,
    type: 'images',
    label: labels.parts[part],
    part,
    read: (state) => JSON.stringify(wornBy(state)?.maps ?? {}),
    write: (draft, value) => editTextures(draft, part, (worn) => ({ ...worn, maps: JSON.parse(value) as object }))
  };
  if (textures?.[part] === undefined) {
    return [images];
  }
  const tint: ColorControl = {
    ...base,
    id: `material.textures.${part}.tint`,
    type: 'color',
    label: 'Tint',
    read: (state) => wornBy(state)?.tint ?? PLAIN_TEXTURES.tint,
    write: (draft, value) => editTextures(draft, part, (worn) => ({ ...worn, tint: value }))
  };
  const { maps } = textures[part];
  const idle = new Set([...(maps.normal ? [] : ['normal']), ...(maps.height ? [] : ['height']), ...(maps.glow ? [] : ['glow'])]);
  return [
    images,
    ...Object.entries(ranges.textures)
      .filter(([key]) => !idle.has(key))
      .map(([key, { label, ...range }]): RangeControl => ({
        ...base,
        id: `material.textures.${part}.${key}`,
        type: 'range',
        label,
        range,
        read: (state) => wornBy(state)?.[key as 'size'] ?? range.default,
        write: (draft, value) => editTextures(draft, part, (worn) => ({ ...worn, [key]: value }))
      })),
    ...(maps.normal
      ? [
          {
            ...base,
            id: `material.textures.${part}.flipNormal`,
            type: 'toggle' as const,
            label: 'Normal map made for DirectX',
            read: (state: ProjectState) => wornBy(state)?.flipNormal ?? false,
            write: (draft: ProjectState, value: boolean) => editTextures(draft, part, (worn) => ({ ...worn, flipNormal: value }))
          }
        ]
      : []),
    tint
  ];
}

const TILES: ChoiceControl = {
  id: 'material.key',
  type: 'materials',
  label: 'Material',
  options: [],
  reason: 'stages',
  fixed: true,
  words: `${WORDS} metal gem ${Object.values(materials).map(({ label }) => label).join(' ')}`,
  read: ({ material }) => material?.key ?? PLAIN_ROCK,
  write: (draft, value) => {
    const own = draft.materials.find(({ key }) => key === value);
    draft.material = normalizeMaterial({ ...draft.material, key: value, own });
  }
};

const SETTINGS = Object.entries(LAB_CONFIG.material).map(([key, range]): RangeControl => ({
  id: `material.${key}`,
  type: (range.max - range.min) / range.step > 5000 ? 'number' : 'range',
  label: settingLabel('material', key),
  words: WORDS,
  reason: 'stages',
  range,
  read: ({ material }) => material?.[key as 'amount'] ?? range.default,
  write: (draft, value) => {
    if (draft.material !== null) {
      draft.material[key as 'amount'] = value;
    }
  }
}));

const NAME: TextControl = {
  id: 'material.label',
  type: 'text',
  label: 'Name',
  reason: 'stages',
  fixed: true,
  most: 60,
  read: ({ material }) => material?.own?.label ?? '',
  write: (draft, value) => {
    const label = value.trim();
    if (label !== '') {
      editMaterial(draft, (material) => ({ ...material, label }));
    }
  }
};

/** Commands on the material in use, which the App runs. */
export const MATERIAL_COMMANDS = {
  add: 'material-add',
  copy: 'material-copy',
  open: 'material-open',
  save: 'material-save',
  restore: 'material-restore',
  remove: 'material-remove'
} as const;

/** What a material looks like, how it breaks, how it runs through its host and the images it wears. */
export function materialGroups({ material }: ProjectState): ControlGroup[] {
  const tab = 'material';
  const { add, copy, open, save, restore, remove } = MATERIAL_COMMANDS;
  const own = material?.own !== undefined;
  const chooser: ControlGroup = {
    id: 'material',
    tab,
    label: 'Material',
    note: 'What the rock is made of, or bears as ore. Veins run right through it, richer inside than they look.',
    controls: [
      TILES,
      ...(own ? [NAME] : []),
      ...(material === null ? [] : SETTINGS.filter(({ id }) => materialOf(material).vein !== undefined || !VEIN_KEYS.has(id.split('.')[1])))
    ],
    actions: [
      { actions: [{ command: add, label: 'Add your own' }, ...(material === null ? [] : [{ command: copy, label: 'Copy this one' }]), { command: open, label: 'Import' }] },
      ...(own ? [{ actions: [{ command: save, label: 'Export' }, { command: restore, label: 'Reset to the original' }, { command: remove, label: 'Delete' }] }] : [])
    ],
    // The materials a project has collected stay; the one in use goes back.
    restore: (draft, start) => {
      draft.material = structuredClone(start.material);
    }
  };
  if (material === null) {
    return [chooser];
  }
  const present = materialOf(material);
  const editor = new Editor(material);
  const kept = own ? undefined : 'A built-in material stays as it is. Your first change makes a copy to work on.';
  const parts = TEXTURED_PARTS.filter((part) => part !== 'vein' || present.host !== undefined);
  return [
    chooser,
    { id: 'material-look', tab, label: 'Look', note: kept, folded: true, controls: lookControls(editor, present) },
    { id: 'material-break', tab, label: 'Break', note: kept, folded: true, controls: breakControls(editor) },
    { id: 'material-vein', tab, label: 'Vein', note: kept, folded: true, controls: veinControls(editor, present) },
    {
      id: 'material-textures',
      tab,
      label: 'Textures',
      note: 'Pictures of your own, laid on from three sides without a seam. They stay on this device: links leave them out, saved projects and materials take them along.',
      folded: true,
      controls: parts.flatMap((part) => textureControls(part, present))
    }
  ];
}

