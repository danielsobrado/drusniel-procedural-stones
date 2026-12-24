import { describe, expect, it } from 'vitest';
import { applyPresetToDraft, startingPoint } from '../src/app/PresetDraft';
import { createDefaultProject, normalizeProject, type ProjectState } from '../src/app/ProjectState';
import { randomise } from '../src/app/Randomise';
import { createShareLink, readShareLink } from '../src/app/ShareLink';
import { CREDITS_CONFIG, humanise, INTERFACE_CONFIG } from '../src/config/interfaceConfig';
import { FORMATION_IDS } from '../src/config/formationConfig';
import { LAB_CONFIG } from '../src/config/labConfig';
import { ROCK_TEXTURE_CONFIG } from '../src/config/rockTextureConfig';
import { STONE_PRESETS } from '../src/stones/presets';
import { STONE_STAGE_DEFINITIONS, STONE_STAGE_ORDER } from '../src/stones/StoneStages';
import {
  controlGroups,
  formatValue,
  isChanged,
  isGroupChanged,
  resetGroup,
  snapToRange,
  writeControl
} from '../src/ui/ParameterCatalog';

function fromPreset(id: string): ProjectState {
  const project = createDefaultProject();
  const preset = STONE_PRESETS.find((entry) => entry.id === id);
  if (preset === undefined) {
    throw new Error(`No preset "${id}".`);
  }
  applyPresetToDraft(project, preset);
  return normalizeProject(project);
}

function allControlIds(): Set<string> {
  const states = STONE_PRESETS.flatMap(({ id }) =>
    (['single', 'cluster', 'field', 'walk'] as const).map((mode) => ({ ...fromPreset(id), mode }))
  );
  return new Set(
    states.flatMap((state) =>
      controlGroups(state).flatMap(({ controls }) => controls.map(({ id }) => id))
    )
  );
}

describe('parameter catalog', () => {
  it('reaches every configured parameter', () => {
    const ids = allControlIds();
    for (const kind of STONE_STAGE_ORDER) {
      for (const { key } of STONE_STAGE_DEFINITIONS[kind].params) {
        expect(ids).toContain(`${kind}.${key}`);
      }
    }
    for (const section of ['cluster', 'formation', 'paths', 'field', 'floor', 'light', 'weather', 'post', 'walk'] as const) {
      for (const key of Object.keys(LAB_CONFIG[section])) {
        expect(ids).toContain(`${section}.${key}`);
      }
    }
  });

  it('gives every group a configured tab and unique control ids', () => {
    const tabs = INTERFACE_CONFIG.tabs.map(({ id }) => id);
    for (const { id } of STONE_PRESETS) {
      const groups = controlGroups(fromPreset(id));
      expect(groups.every(({ tab }) => tabs.includes(tab))).toBe(true);
      const ids = groups.flatMap(({ controls }) => controls.map((control) => control.id));
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('writes what it reads', () => {
    const state = fromPreset('painted-boulder');
    for (const { controls } of controlGroups(state)) {
      for (const control of controls) {
        const before = control.read(state);
        writeControl(state, control, before);
        expect(control.read(state)).toBe(before);
      }
    }
  });

  it('marks and resets changes against the preset, not the defaults', () => {
    const state = fromPreset('winter-crag');
    expect(controlGroups(state).some((group) => isGroupChanged(state, group))).toBe(false);
    const group = controlGroups(state).find(({ id }) => id === 'snow');
    const control = group?.controls[0];
    if (group === undefined || control === undefined) {
      throw new Error('The snow stage has no controls.');
    }
    const start = control.read(startingPoint(state));
    writeControl(state, control, 0.05);
    expect(isChanged(state, control)).toBe(true);
    resetGroup(state, group);
    expect(control.read(state)).toBe(start);
    expect(isGroupChanged(state, group)).toBe(false);
  });

  it('shows no changes on a freshly loaded preset', () => {
    for (const { id } of STONE_PRESETS) {
      const state = fromPreset(id);
      expect(controlGroups(state).filter((group) => isGroupChanged(state, group))).toEqual([]);
    }
  });

  it('offers formations their own controls and no stages that pass them by', () => {
    const formation = { ...fromPreset('painted-boulder'), archetype: FORMATION_IDS[0], mode: 'cluster' as const };
    const state = normalizeProject({ ...formation, formation: undefined });
    const groups = controlGroups(state);
    const ids = groups.map(({ id }) => id);
    expect(ids).toContain('formation');
    for (const idle of ['shape', 'cuts', 'chips', 'facets', 'strata', 'cluster']) {
      expect(ids).not.toContain(idle);
    }
    expect(groups.filter(({ id }) => id === 'formation').some((group) => isGroupChanged(state, group))).toBe(false);
  });

  it('keeps the values presets ask for', () => {
    for (const { id, cluster } of STONE_PRESETS) {
      expect(fromPreset(id).cluster).toMatchObject(cluster ?? {});
    }
  });

  it('snaps and prints values by their step', () => {
    const range = { min: -0.4, max: 2, step: 0.05, default: 0 };
    expect(snapToRange(0.337, range)).toBe(0.35);
    expect(snapToRange(9, range)).toBe(2);
    expect(formatValue(0.35, range)).toBe('0.35');
    expect(formatValue(6000, { min: 0, max: 9000, step: 500, default: 0 })).toBe('6000');
    expect(humanise('edgeWearScale')).toBe('Edge wear scale');
  });
});

describe('randomise', () => {
  it('leaves locked and disabled groups alone and stays in range', () => {
    const state = fromPreset('painted-boulder');
    const before = structuredClone(state);
    const groups = controlGroups(state);
    let seed = 1;
    const random = (): number => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    randomise(state, groups, new Set(['shape']), random);
    const stage = (project: ProjectState, kind: string) =>
      project.stages.find((entry) => entry.kind === kind);
    expect(stage(state, 'shape')).toEqual(stage(before, 'shape'));
    expect(stage(state, 'snow')).toEqual(stage(before, 'snow'));
    expect(stage(state, 'facets')).not.toEqual(stage(before, 'facets'));
    expect(normalizeProject(state)).toEqual(state);
  });
});

describe('share link', () => {
  const camera = { position: [1, 2, 3], target: [0, 0.5, 0] } as const;

  it('carries the project and the view', async () => {
    const state = fromPreset('dusk-trio');
    state.seed = 77;
    const url = await createShareLink('https://example.org/lab/#old', state, structuredClone(camera) as never);
    const shared = await readShareLink(new URL(url).hash);
    expect(url.startsWith('https://example.org/lab/#')).toBe(true);
    expect(normalizeProject(shared?.project)).toEqual(state);
    expect(shared?.camera).toEqual(camera);
  });

  it('ignores other hashes and rejects damaged links', async () => {
    expect(await readShareLink('')).toBeNull();
    expect(await readShareLink('#about')).toBeNull();
    await expect(readShareLink('#stone=broken')).rejects.toThrow();
  });
});

describe('project state', () => {
  it('reads projects saved without a preset or bookmarks', () => {
    const { presetId, views, ...old } = createDefaultProject();
    expect(normalizeProject(old)).toEqual({ ...old, presetId, views });
    expect(normalizeProject({ views: [{ position: [1, 2], target: [0, 0, 0] }] }).views).toEqual([]);
  });

  it('credits every rock model', () => {
    expect(Object.keys(CREDITS_CONFIG.models).sort()).toEqual(
      Object.keys(ROCK_TEXTURE_CONFIG.models).sort()
    );
  });
});
