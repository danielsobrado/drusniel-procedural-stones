import type { ProjectState } from '../app/ProjectState';
import { settingLabel } from '../config/interfaceConfig';
import { LAB_CONFIG } from '../config/labConfig';
import { SPLAT_CONFIG, SPLAT_LOOKS, type SplatLook } from '../config/splatConfig';
import type { SplatControls } from '../splatting/SplatSettings';
import type { ChoiceControl, ControlGroup, FactControl, RangeControl, ToggleControl } from './ParameterCatalog';

export const SPLAT_FACT = 'splats.fact';
export const SPLAT_COMMANDS = { again: 'splats-again', compare: 'splats-compare', open: 'splats-open', remove: 'splats-remove' } as const;

const AUTOMATIC = 'auto';

const LOOK: ChoiceControl = {
  id: 'splats.look',
  type: 'chips',
  label: 'Drawn as',
  options: SPLAT_LOOKS.map((id) => ({ id, label: SPLAT_CONFIG.looks[id].label })),
  reason: 'splats',
  fixed: true,
  words: 'gaussian splats hybrid shader',
  read: ({ splats }) => splats.look,
  write: (draft, value) => {
    draft.splats.look = value as SplatLook;
  }
};

const counted = (count: number): string => (count >= 1e6 ? `${count / 1e6}M` : `${count / 1e3}k`);

const COUNT: ChoiceControl = {
  id: 'splats.count',
  type: 'chips',
  label: 'Splats',
  options: [{ id: AUTOMATIC, label: 'Automatic' }, ...SPLAT_CONFIG.counts.map((count) => ({ id: String(count), label: counted(count) }))],
  reason: 'splats',
  fixed: true,
  read: ({ splats }) => (splats.count === 0 ? AUTOMATIC : String(splats.count)),
  write: (draft, value) => {
    draft.splats.count = value === AUTOMATIC ? 0 : Number(value);
  }
};

const SHINE: ToggleControl = {
  id: 'splats.shine',
  type: 'toggle',
  label: 'Shine that follows the view',
  reason: 'splats',
  fixed: true,
  read: ({ splats }) => splats.shine,
  write: (draft, value) => {
    draft.splats.shine = value;
  }
};

const FACT: FactControl = { id: SPLAT_FACT, type: 'fact', label: 'On stage', reason: 'splats', fixed: true, read: () => '', write: () => undefined };

function slider(key: keyof SplatControls): RangeControl {
  return {
    id: `splats.${key}`,
    type: 'range',
    label: settingLabel('splats', key),
    reason: 'splats',
    range: LAB_CONFIG.splats[key],
    fixed: true,
    read: ({ splats }) => splats[key],
    write: (draft, value) => {
      draft.splats[key] = value;
    }
  };
}

const MADE = (['detail', 'inner', 'depth'] as const).map(slider);
const PLACED = (['fileSize', 'fileTurn', 'fileTilt', 'fileLift', 'cropWide', 'cropHigh', 'cropDeep'] as const).map(slider);

/** What draws the scene, how its splats are made, and the file that may stand in its place. */
export function splatGroups({ mode, splats: { look, file } }: ProjectState): ControlGroup[] {
  if (mode === 'field') {
    return [];
  }
  const { files, looks } = SPLAT_CONFIG;
  const { open, remove, again, compare } = SPLAT_COMMANDS;
  return [
    {
      id: 'splats',
      tab: 'look',
      label: 'Shader or splats',
      note: looks[look].note,
      controls: [LOOK, ...(look === 'shader' ? [] : [FACT, ...(file === null ? [COUNT, SHINE, ...MADE] : [])])],
      actions: look === 'shader' ? [] : [{ actions: [{ command: compare, label: 'Compare with the shader' }, { command: again, label: 'Make again' }, { command: 'export-splats', label: 'Export' }] }]
    },
    {
      id: 'splat-file',
      tab: 'look',
      label: 'Your own splats',
      note: file === null ? files.rights : `${file.label}. ${files.rights}`,
      controls: file === null ? [] : PLACED,
      actions: [{ actions: [{ command: open, label: file === null ? 'Open a splat file' : 'Open another' }, ...(file === null ? [] : [{ command: remove, label: 'Take it away' }])] }]
    }
  ];
}
