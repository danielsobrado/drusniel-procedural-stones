import { INTERFACE_CONFIG } from '../config/interfaceConfig';
import {
  isStageOn,
  snapToRange,
  writeControl,
  type Control,
  type ControlGroup
} from '../ui/ParameterCatalog';
import type { ProjectState } from './ProjectState';
import { startingPoint } from './PresetDraft';

function randomValue(control: Control, start: ProjectState, random: () => number): number | string | undefined {
  if (control.type === 'toggle' || control.type === 'pieces' || control.type === 'fact') {
    return undefined;
  }
  if ('options' in control) {
    return control.options[Math.floor(random() * control.options.length)].id;
  }
  if (!('range' in control)) {
    return undefined;
  }
  const { range } = control;
  if (control.optional === true && control.read(start) === range.default) {
    return undefined;
  }
  const span = range.max - range.min;
  if (control.type === 'number') {
    return snapToRange(range.min + random() * span, range);
  }
  // Two draws gather the results around the starting point.
  const offset = (random() + random() - 1) * span * INTERFACE_CONFIG.limits.randomSpread;
  return snapToRange(control.read(start) + offset, range);
}

/** Vary the active, unlocked groups around the preset the project started from. */
export function randomise(
  draft: ProjectState,
  groups: readonly ControlGroup[],
  locked: ReadonlySet<string>,
  random: () => number = Math.random
): void {
  const start = startingPoint(draft);
  for (const group of groups) {
    if (locked.has(group.id) || (group.stage !== undefined && !isStageOn(draft, group.stage))) {
      continue;
    }
    for (const control of group.controls) {
      const value = control.fixed === true ? undefined : randomValue(control, start, random);
      if (value !== undefined) {
        writeControl(draft, control, value);
      }
    }
  }
}
