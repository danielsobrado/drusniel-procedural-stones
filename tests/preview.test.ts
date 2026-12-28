import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { applyPresetToDraft } from '../src/app/PresetDraft';
import { createDefaultProject, normalizeProject, type ProjectState } from '../src/app/ProjectState';
import { createStarterProject } from '../src/app/StarterProject';
import { INTERFACE_CONFIG } from '../src/config/interfaceConfig';
import { FrameGovernor, type GovernorSettings } from '../src/engine/FrameGovernor';
import { PreviewBuilder } from '../src/preview/PreviewBuilder';
import { geometryKey, groundKey, isSameScene, modelKeyOf } from '../src/preview/previewKey';
import { runJob, type PreviewJob } from '../src/preview/previewJobs';
import { unpackMesh } from '../src/preview/PreviewPacket';
import { encodeSculpt } from '../src/sculpt/SculptCodec';
import { STONE_PRESETS } from '../src/stones/presets';
import { buildSinglePreview } from '../src/stones/StonePreview';

function project(preset: string, change: (state: ProjectState) => void = () => undefined): ProjectState {
  const state = createDefaultProject();
  applyPresetToDraft(state, STONE_PRESETS.find(({ id }) => id === preset) ?? STONE_PRESETS[0]);
  change(state);
  return normalizeProject(state);
}

const job = (state: ProjectState): PreviewJob => ({ state, draft: false, detail: 1, turn: 0 });

function setParam(state: ProjectState, kind: string, key: string, value: number): void {
  const stage = state.stages.find((entry) => entry.kind === kind);
  if (stage !== undefined) {
    stage.enabled = true;
    stage.params[key] = value;
  }
}

describe('preview keys', () => {
  const plain = project('meadow-boulder');
  const keyWith = (change: (state: ProjectState) => void): string =>
    geometryKey(project('meadow-boulder', change), 1);

  it('stay the same for changes that only touch the shader', () => {
    expect(keyWith((state) => setParam(state, 'texture', 'tint', 0.9))).toBe(geometryKey(plain, 1));
    expect(keyWith((state) => { state.surface.style = 'toon'; })).toBe(geometryKey(plain, 1));
  });

  it('change with the shape, its colours and the ground', () => {
    expect(keyWith((state) => setParam(state, 'shape', 'heightScale', 1.5))).not.toBe(geometryKey(plain, 1));
    expect(keyWith((state) => { state.paletteKey = 'basalt'; })).not.toBe(geometryKey(plain, 1));
    expect(groundKey(project('meadow-boulder', (state) => { state.floor.berm = 0.3; }))).not.toBe(groundKey(plain));
  });
});

describe('scenes', () => {
  it('stay the same while their controls change, and differ by what is shown', () => {
    const plain = project('meadow-boulder');
    expect(isSameScene(plain, { ...plain, seed: plain.seed + 1, scale: plain.scale * 2 })).toBe(true);
    expect(isSameScene(plain, project('red-basin'))).toBe(false);
    expect(isSameScene(plain, { ...plain, modelKey: 'another' })).toBe(false);
    expect(isSameScene(plain, { ...plain, arena: { place: 'course' } })).toBe(true);
    const walk: ProjectState = { ...plain, mode: 'walk', arena: { place: 'scene' } };
    expect(isSameScene(plain, walk)).toBe(false);
    expect(isSameScene(walk, { ...walk, arena: { place: 'course' } })).toBe(false);
  });
});

describe('model keys', () => {
  const plain = project('meadow-boulder');
  const choice = { levels: [0, 1], simplify: '0' };
  const changed = (change: (state: ProjectState) => void): string => modelKeyOf(project('meadow-boulder', change), choice);

  it('change with any level, texture, look or choice', () => {
    const key = modelKeyOf(plain, choice);
    expect(modelKeyOf(project('meadow-boulder'), choice)).toBe(key);
    expect(changed((state) => { state.levels[1] = { ...state.levels[1], detail: state.levels[1].detail * 0.9 }; })).not.toBe(key);
    expect(changed((state) => { state.levels[1] = { ...state.levels[1], reach: state.levels[1].reach + 1 }; })).not.toBe(key);
    expect(modelKeyOf({ ...plain, textureKey: 'another' as ProjectState['textureKey'] }, choice)).not.toBe(key);
    expect(changed((state) => { state.floor.berm += 0.1; })).not.toBe(key);
    expect(modelKeyOf(plain, { ...choice, levels: [0] })).not.toBe(key);
  });
});

describe('preview jobs', () => {
  it('survive the trip between threads unchanged', () => {
    const state = project('meadow-boulder');
    const material = new THREE.Material();
    const [expected] = buildSinglePreview(state, material).meshes;
    const packet = structuredClone(runJob('preview', job(state)));
    const mesh = unpackMesh(packet.meshes[0], material);
    mesh.updateMatrix();
    expected.updateMatrix();
    expect(mesh.matrix.elements).toEqual(expected.matrix.elements);
    expect(Object.keys(mesh.geometry.attributes)).toEqual(Object.keys(expected.geometry.attributes));
    expect(mesh.geometry.getAttribute('position').array).toEqual(expected.geometry.getAttribute('position').array);
    expect(packet.walkability?.area).toBeGreaterThan(0);
  });

  it('keep the first brush stroke apart from the stone it edits', () => {
    const state = project('meadow-boulder', (draft) => { draft.sculpt.active = true; });
    const { meshes, sculpt } = structuredClone(runJob('preview', job(state)));
    const shown = meshes[0].geometry.attributes.position.array as Float32Array;
    shown[0] += 0.1;
    const offsets = shown.map((value, index) => value - (sculpt?.base.positions[index] ?? 0));
    const layer = encodeSculpt(sculpt?.key ?? '', offsets);
    const replayed = runJob('preview', job(normalizeProject({ ...state, sculptLayer: layer })));
    expect(offsets[0]).toBeCloseTo(0.1, 5);
    expect(replayed.meshes[0].geometry.attributes.position.array[0]).toBeCloseTo(shown[0], 3);
  });

  it('build only the newest of the requests that wait', () => {
    const sent: ((event: { data: unknown }) => void)[] = [];
    class SlowWorker {
      private reply: (event: { data: unknown }) => void = () => undefined;
      public addEventListener(type: string, listener: (event: { data: unknown }) => void): void {
        this.reply = type === 'message' ? listener : this.reply;
      }
      public postMessage(): void {
        sent.push(this.reply);
      }
    }
    vi.stubGlobal('Worker', SlowWorker);
    const builder = new PreviewBuilder();
    vi.unstubAllGlobals();
    const done: string[] = [];
    for (const name of ['first', 'second', 'third']) {
      builder.request('preview', job(createDefaultProject()), () => done.push(name), () => undefined);
    }
    while (sent.length > 0) {
      sent.shift()?.({ data: { result: {} } });
    }
    expect(done).toEqual(['first', 'third']);
    expect(builder.busy).toBe(false);
  });
});

describe('a preview worker that fails', () => {
  type Listener = (event: { data?: unknown }) => void;
  class FakeWorker {
    public static latest: FakeWorker;
    public readonly sent: unknown[] = [];
    public refuse = false;
    public terminated = 0;
    private readonly listeners = new Map<string, Listener>();

    public constructor() {
      FakeWorker.latest = this;
    }

    public addEventListener(type: string, listener: Listener): void {
      this.listeners.set(type, listener);
    }

    public postMessage(message: unknown): void {
      if (this.refuse) {
        throw new Error('could not be cloned');
      }
      this.sent.push(message);
    }

    public terminate(): void {
      this.terminated += 1;
    }

    public emit(type: string, data?: unknown): void {
      this.listeners.get(type)?.({ data });
    }
  }
  const start = (): { builder: PreviewBuilder; worker: FakeWorker } => {
    vi.stubGlobal('Worker', FakeWorker);
    const builder = new PreviewBuilder();
    vi.unstubAllGlobals();
    return { builder, worker: FakeWorker.latest };
  };
  const ask = (builder: PreviewBuilder): Promise<unknown> =>
    new Promise((resolve, reject) => builder.request('preview', job(project('meadow-boulder')), resolve, reject));

  it('builds here what cannot be sent, and keeps the worker for the next request', async () => {
    const { builder, worker } = start();
    worker.refuse = true;
    expect(await ask(builder)).toHaveProperty('meshes');
    expect(builder.busy).toBe(false);
    worker.refuse = false;
    const next = ask(builder);
    expect(worker.sent).toHaveLength(1);
    worker.emit('message', { result: 'sent' });
    expect(await next).toBe('sent');
  });

  it.each(['error', 'messageerror'])('builds once on this thread after %s', async (type) => {
    const { builder, worker } = start();
    const done = vi.fn();
    const result = ask(builder).then(done);
    worker.emit(type);
    worker.emit(type);
    await result;
    expect([done.mock.calls.length, worker.terminated, builder.busy]).toEqual([1, 1, false]);
  });

  it('tells when a build was asked for, begun, ended and received', () => {
    const { builder, worker } = start();
    const done = vi.fn();
    builder.request('preview', job(createDefaultProject()), done, () => undefined);
    const now = performance.timeOrigin + performance.now();
    worker.emit('message', { result: {}, timing: { began: now, ended: now + 5 } });
    const { asked, began, ended, received } = done.mock.calls[0][1] as Record<string, number>;
    expect(began).toBeGreaterThanOrEqual(asked);
    expect(ended - began).toBeCloseTo(5, 1);
    expect(received).toBeGreaterThanOrEqual(asked);
  });

  it('does not build a dropped scene again', () => {
    const { builder, worker } = start();
    builder.request('preview', job(createDefaultProject()), () => undefined, () => undefined);
    builder.cancel();
    worker.emit('error');
    expect(builder.busy).toBe(false);
  });

  it('gives the waiting request its turn when a listener throws', () => {
    const { builder, worker } = start();
    const failed = vi.fn();
    const later = vi.fn();
    builder.request('preview', job(createDefaultProject()), () => { throw new Error('unpack'); }, failed);
    builder.request('preview', job(createDefaultProject()), later, () => undefined);
    worker.emit('message', { result: {} });
    worker.emit('message', { result: {} });
    expect(failed).toHaveBeenCalledOnce();
    expect(later).toHaveBeenCalledOnce();
    expect(builder.busy).toBe(false);
  });
});

describe('frame governor', () => {
  const settings: GovernorSettings = {
    slowMs: 24, smoothMs: 18.5, pauseMs: 400, samples: 4, step: 0.8, smallest: 0.5, retryMs: 500
  };
  const run = (governor: FrameGovernor, ms: number, frames: number): boolean =>
    Array.from({ length: frames }, () => governor.sample(ms)).some(Boolean);

  it('lowers resolution while slow and reports strain at the lowest', () => {
    const governor = new FrameGovernor(settings);
    expect(run(governor, 40, 4)).toBe(false);
    expect(governor.scale).toBe(0.8);
    expect(run(governor, 40, 40)).toBe(true);
    expect(governor.scale).toBe(0.5);
  });

  it('sharpens again when smooth, and ignores pauses', () => {
    const governor = new FrameGovernor(settings);
    run(governor, 40, 4);
    run(governor, 5000, 8);
    expect(governor.scale).toBe(0.8);
    run(governor, 16, 36);
    expect(governor.scale).toBe(1);
  });
});

it('opens a first visit with the configured preset', () => {
  expect(createStarterProject().presetId).toBe(INTERFACE_CONFIG.starter);
});
