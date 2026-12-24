import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  canPickRocks,
  choosePieces,
  dealPieces,
  followScene,
  hasOwnKit,
  isPresetKit,
  kitOf,
  withPieceToggled
} from '../src/app/PieceKits';
import { applyPresetToDraft, startingPoint } from '../src/app/PresetDraft';
import { createDefaultProject, normalizeProject, type ProjectState } from '../src/app/ProjectState';
import { randomise } from '../src/app/Randomise';
import { CREDITS_CONFIG } from '../src/config/interfaceConfig';
import { LAB_CONFIG } from '../src/config/labConfig';
import { PIECE_CONFIG } from '../src/config/pieceConfig';
import { placeOf } from '../src/engine/RockPicker';
import { STONE_PRESETS } from '../src/stones/presets';
import { controlGroups, isGroupChanged, resetGroup, writeControl, type ControlGroup } from '../src/ui/ParameterCatalog';

const ALL = Object.keys(PIECE_CONFIG.pieces);

function project(change: (draft: ProjectState) => void = () => undefined): ProjectState {
  const draft = createDefaultProject();
  applyPresetToDraft(draft, STONE_PRESETS[0]);
  draft.source.kind = 'pieces';
  change(draft);
  return normalizeProject(draft);
}

function pieceGroup(state: ProjectState, picked: number | null = null): ControlGroup {
  const group = controlGroups(state, picked).find(({ id }) => id === 'pieces');
  if (group === undefined) {
    throw new Error('There is no group for detail pieces.');
  }
  return group;
}

const ids = ({ controls }: ControlGroup): string[] => controls.map(({ id }) => id);

describe('detail piece kits', () => {
  it('follows the preset until pieces are chosen, and again once none are left', () => {
    const state = project();
    expect(isPresetKit(state)).toBe(true);
    const [first, ...rest] = kitOf(state.source, null).pieces;
    choosePieces(state, null, withPieceToggled(state.source, null, first));
    expect(kitOf(state.source, null).pieces).toEqual(expect.arrayContaining(rest));
    expect(kitOf(state.source, null).pieces).not.toContain(first);
    expect(isPresetKit(state)).toBe(false);
    choosePieces(state, null, []);
    expect(state.source.pieces).toEqual(startingPoint(state).source.pieces);
  });

  it('edits one rock without touching the scene', () => {
    const state = project((draft) => {
      draft.source.scope = 'rock';
    });
    choosePieces(state, 3, ['seaCliff']);
    expect(kitOf(state.source, 3).pieces).toEqual(['seaCliff']);
    const scene = kitOf(state.source, null).pieces;
    expect(kitOf(state.source, 2).pieces).toEqual(scene);
    expect([2, 3].map((place) => hasOwnKit(state.source, place))).toEqual([false, true]);
    dealPieces(state, 2, 77);
    expect(kitOf(state.source, 2)).toEqual({ pieces: scene, seed: 77 });
    followScene(state, 2);
    followScene(state, 3);
    expect(state.source.rocks).toEqual({});
  });

  it('survives saving and stays switched on from preset to preset', () => {
    const state = project((draft) => {
      draft.source.scope = 'rock';
      choosePieces(draft, 1, ['longSlab', 'flatStone']);
    });
    expect(normalizeProject(JSON.parse(JSON.stringify(state)))).toEqual(state);
    applyPresetToDraft(state, STONE_PRESETS[3]);
    expect(state.source).toMatchObject({ kind: 'pieces', scope: 'rock', rocks: {} });
  });
});

describe('detail piece controls', () => {
  it('shows only what applies', () => {
    const scene = project();
    expect(ids(pieceGroup(scene))).toEqual(
      expect.arrayContaining(['source.scope', 'source.pieces', ...Object.keys(LAB_CONFIG.pieces).map((key) => `source.${key}`)])
    );
    const procedural = project((draft) => {
      draft.source.kind = 'procedural';
    });
    const shown = controlGroups(procedural).filter(({ searchOnly }) => searchOnly !== true);
    expect(shown.some(({ id }) => id === 'pieces')).toBe(false);
    for (const change of [
      { mode: 'field' },
      { mode: 'walk', arena: { place: 'course' } },
      { mode: 'single', sculpt: { ...scene.sculpt, active: true } }
    ] as const) {
      const group = pieceGroup({ ...scene, ...change });
      expect(group.controls).toEqual([]);
      expect(group.note).toBeTruthy();
    }
  });

  it('asks for a rock before it offers a kit for one', () => {
    const state = project((draft) => {
      draft.source.scope = 'rock';
    });
    expect(canPickRocks(state)).toBe(true);
    expect(ids(pieceGroup(state))).not.toContain('source.pieces');
    expect(ids(pieceGroup(state, 0))).toContain('source.pieces');
    expect(canPickRocks({ ...state, mode: 'walk' })).toBe(false);
  });

  it('resets kits with the group but keeps the source', () => {
    const state = project((draft) => {
      draft.source.scope = 'rock';
      draft.source.cover = 0.2;
      choosePieces(draft, null, ['seaCliff']);
      choosePieces(draft, 4, ['longSlab']);
    });
    expect(isGroupChanged(state, pieceGroup(state, 4))).toBe(true);
    resetGroup(state, pieceGroup(state, 4));
    expect(state.source).toEqual({ ...startingPoint(state).source, kind: 'pieces' });
    expect(isGroupChanged(state, pieceGroup(state))).toBe(false);
  });

  it('randomises how pieces are laid, not which were chosen', () => {
    const state = project((draft) => choosePieces(draft, null, ['seaCliff', 'longSlab']));
    const before = structuredClone(state.source);
    randomise(state, [pieceGroup(state)], new Set(), () => 0.8);
    expect(state.source).toMatchObject({ kind: before.kind, scope: before.scope, pieces: before.pieces });
    expect(state.source.seed).not.toBe(before.seed);
    expect(normalizeProject(state)).toEqual(state);
  });

  it('reads and writes the kit as one value', () => {
    const state = project();
    const tiles = pieceGroup(state).controls.find(({ id }) => id === 'source.pieces');
    if (tiles === undefined) {
      throw new Error('There are no tiles.');
    }
    writeControl(state, tiles, ALL.join());
    expect(tiles.read(state)).toBe(ALL.join());
  });
});

describe('places and credits', () => {
  it('takes the place a mesh carries before its order', () => {
    const mesh = new THREE.Mesh();
    expect(placeOf(mesh, 4)).toBe(4);
    mesh.userData.place = 0;
    expect(placeOf(mesh, 4)).toBe(0);
  });

  it('names an author for every piece', () => {
    for (const [key, { kind, credit }] of Object.entries(PIECE_CONFIG.pieces)) {
      const work = kind === 'scan' ? CREDITS_CONFIG.scans.works[key] : CREDITS_CONFIG.models[credit ?? ''];
      expect(work?.author, key).toBeTruthy();
    }
  });
});
