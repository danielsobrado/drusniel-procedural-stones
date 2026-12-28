import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createDefaultProject, type ProjectState } from '../src/app/ProjectState';
import { LevelsSuperseded, LevelStore } from '../src/preview/LevelStore';

interface Deferred {
  resolve(): void;
  reject(error: Error): void;
}

interface Asked {
  readonly done: (result: unknown) => void;
  readonly failed: (error: Error) => void;
}

const { loads, asked } = vi.hoisted(() => ({ loads: [] as Deferred[], asked: [] as Asked[] }));

vi.mock('../src/stones/DetailPieces', () => ({
  piecesOf: () => [],
  readyPieces: () => ({}),
  loadPieces: () => new Promise<void>((resolve, reject) => loads.push({ resolve, reject }))
}));
// Unlike the real builder this one never drops a listener, so the store has to refuse late answers itself.
vi.mock('../src/preview/PreviewBuilder', () => ({
  PreviewBuilder: class {
    public readonly busy = false;
    public cancel(): void {}
    public request(_kind: string, _job: unknown, done: Asked['done'], failed: Asked['failed']): void {
      asked.push({ done, failed });
    }
  }
}));

const project = (detail: number): ProjectState => ({ ...createDefaultProject(), levels: [{ detail, reach: 0 }] });
const [A, B] = [project(1), project(0.5)];
const packet = (radius: number) => ({ levels: [[]], bounds: { radius, height: 0 } });
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve));

describe('level store', () => {
  beforeEach(() => {
    loads.length = 0;
    asked.length = 0;
  });

  it('shares one build between callers that ask for the same levels', async () => {
    const store = new LevelStore();
    const both = [store.build(A), store.build(A)];
    loads[0].resolve();
    await settle();
    expect([loads.length, asked.length, store.busy]).toEqual([1, 1, true]);
    asked[0].done(packet(3));
    expect((await Promise.all(both)).map(({ size }) => size)).toEqual([3, 3]);
    expect(store.busy).toBe(false);
  });

  it('settles a replaced caller, and a late failure of its pieces leaves the newer levels', async () => {
    const store = new LevelStore();
    const old = store.build(A);
    const newer = store.build(B);
    await expect(old).rejects.toBeInstanceOf(LevelsSuperseded);
    loads[1].resolve();
    await settle();
    asked[0].done(packet(5));
    await newer;
    loads[0].reject(new Error('offline'));
    await settle();
    expect(store.ready(B)?.size).toBe(5);
  });

  it('does not take the first answer for the third request when the same levels come back', async () => {
    const store = new LevelStore();
    const first = store.build(A);
    loads[0].resolve();
    await settle();
    const second = store.build(B);
    const third = store.build(A);
    await expect(first).rejects.toBeInstanceOf(LevelsSuperseded);
    await expect(second).rejects.toBeInstanceOf(LevelsSuperseded);
    asked[0].done(packet(1));
    expect([store.ready(A), store.busy]).toEqual([null, true]);
    loads[1].resolve();
    loads[2].resolve();
    await settle();
    // The pieces of the second arrived too late to build anything.
    expect(asked).toHaveLength(2);
    asked[1].done(packet(3));
    expect((await third).size).toBe(3);
    asked[0].failed(new Error('late'));
    await settle();
    expect(store.ready(A)?.size).toBe(3);
  });

  it('settles callers when it is cleared while pieces load', async () => {
    const store = new LevelStore();
    const wanted = store.build(A);
    store.clear();
    await expect(wanted).rejects.toBeInstanceOf(LevelsSuperseded);
    loads[0].resolve();
    await settle();
    expect([asked.length, store.busy]).toEqual([0, false]);
  });

  it('can be asked again after a failure', async () => {
    const store = new LevelStore();
    const failing = store.build(A);
    loads[0].reject(new Error('offline'));
    await expect(failing).rejects.toThrow('offline');
    expect(store.busy).toBe(false);
    const again = store.build(A);
    loads[1].resolve();
    await settle();
    asked[0].done(packet(2));
    expect((await again).size).toBe(2);
  });
});
