import { DataTexture, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { applyPresetToDraft } from '../src/app/PresetDraft';
import { createDefaultProject, normalizeProject } from '../src/app/ProjectState';
import { LAB_CONFIG } from '../src/config/labConfig';
import { NO_TRACKS, PLAIN_SNOW, SNOW_CONFIG } from '../src/config/snowConfig';
import { FloorSystem } from '../src/floor/FloorSystem';
import { Footsteps } from '../src/snow/Footsteps';
import { buildClumps } from '../src/snow/clumps';
import { powderSources } from '../src/snow/powderSources';
import { dragFoot, layTracks, printStep, cutOf, type Step } from '../src/snow/layTracks';
import { hasTracks, normalizeSnow, withSnowKind } from '../src/snow/SnowSettings';
import { TrackField } from '../src/snow/TrackField';
import { trackLines, type TrackGround } from '../src/snow/trackLines';
import { CollisionWorld } from '../src/walk/CollisionWorld';
import { WalkerBody } from '../src/walk/WalkerBody';
import { WALK_CONFIG } from '../src/config/walkConfig';
import { SNOW_COVER_PRESETS } from '../src/stones/presets/snow';

const OPEN: TrackGround = { reach: 8, half: 10, clearanceAt: () => Infinity, heightAt: () => 0 };
const ROCK = 2;
const ROCKY: TrackGround = { ...OPEN, clearanceAt: (x, z) => Math.max(0, Math.hypot(x, z) - ROCK) };
const field = (): TrackField => new TrackField(10, 512, SNOW_CONFIG.field.tile);
const settings = (kind: string): ReturnType<typeof normalizeSnow> => normalizeSnow({ kind: 'powder', tracks: kind, trackAside: 0 });

describe('snow settings', () => {
  it('leave projects from before under the plain cover', () => {
    const { snow } = normalizeProject({ version: 1, floor: { key: 'snow' } });
    expect(snow.kind).toBe(PLAIN_SNOW);
    expect(hasTracks(snow)).toBe(false);
  });

  it('name only sliders that exist', () => {
    for (const { settings: values = {} } of Object.values(SNOW_CONFIG.kinds)) {
      for (const [key, value] of Object.entries(values)) {
        expect(LAB_CONFIG.snow[key], key).toBeDefined();
        expect(value).toBeGreaterThanOrEqual(LAB_CONFIG.snow[key].min);
        expect(value).toBeLessThanOrEqual(LAB_CONFIG.snow[key].max);
      }
    }
  });

  it('keep the marks when another kind of snow is picked', () => {
    const before = normalizeSnow({ kind: 'powder', tracks: 'wagon', trackDepth: 0.3, sparkle: 1 });
    const after = withSnowKind(before, 'wet');
    expect(after).toMatchObject({ kind: 'wet', tracks: 'wagon', trackDepth: 0.3, sparkle: SNOW_CONFIG.kinds.wet.settings?.sparkle });
  });

  it.each(SNOW_COVER_PRESETS)('keep every setting of $id in range', (preset) => {
    const draft = createDefaultProject();
    applyPresetToDraft(draft, preset);
    expect(normalizeProject(draft)).toEqual(draft);
    expect(hasTracks(draft.snow)).toBe(true);
  });
});

describe('trails in the snow', () => {
  it('go round rock', () => {
    const lines = trackLines(settings('boots'), ROCKY, 0.2);
    expect(lines.length).toBeGreaterThan(0);
    for (const [x, z] of lines.flat()) {
      expect(Math.hypot(x, z)).toBeGreaterThan(ROCK + 0.2);
    }
  });

  it('end at water', () => {
    const lines = trackLines(settings('boots'), { ...OPEN, heightAt: (_, z) => (z > 0 ? -1 : 1), waterLevel: 0 }, 0.2);
    expect(lines.flat().every(([, z]) => z <= 0)).toBe(true);
  });

  it.each(Object.keys(SNOW_CONFIG.tracks).filter((key) => key !== NO_TRACKS))('press %s down and pile up a rim', (kind) => {
    const marked = field();
    const snow = settings(kind);
    const edges = layTracks(marked, snow, OPEN);
    expect(edges.length).toBeGreaterThan(8);
    const lowest = marked.heights.reduce((least, value) => Math.min(least, value), 0);
    const highest = marked.heights.reduce((most, value) => Math.max(most, value), 0);
    expect(lowest).toBeLessThan(-snow.trackDepth * 0.4);
    expect(lowest).toBeGreaterThan(-snow.trackDepth * 1.4);
    expect(highest).toBeGreaterThan(snow.trackDepth * 0.05);
    expect(highest).toBeLessThan(snow.trackDepth);
    expect(marked.heights.every(Number.isFinite)).toBe(true);
  });

  it('are the same for the same seed', () => {
    const [a, b] = [field(), field()];
    layTracks(a, settings('party'), ROCKY);
    layTracks(b, settings('party'), ROCKY);
    expect(a.heights).toEqual(b.heights);
  });

  it('grow shallow once snowed in', () => {
    const depth = (snowedIn: number): number => {
      const marked = field();
      printStep(marked, SNOW_CONFIG.tracks.boots, { x: 0, z: 0, heading: 0 }, cutOf({ trackDepth: 0.2, rim: 1, snowedIn }));
      return marked.heights.reduce((least, value) => Math.min(least, value), 0);
    };
    expect(depth(1)).toBeGreaterThan(depth(0) * 0.6);
  });

  it('throw up lumps that stay finite and in budget', () => {
    const edges = layTracks(field(), settings('wagon'), OPEN);
    const { positions, normals, indices } = buildClumps(edges, SNOW_CONFIG.field.quality.high.clumps, 1, () => 0);
    expect(positions.every(Number.isFinite) && normals.every(Number.isFinite)).toBe(true);
    expect(indices.length / 3).toBeLessThan(25_000);
  });
});

describe('fine ground', () => {
  const ground = { extent: 12, resolution: 32, data: new Float32Array(32 * 32 * 4).map((_, at) => (at % 4 === 3 ? 30 : 0)) };

  it('is laid under marks only, and taken away with them', () => {
    const floor = new FloorSystem();
    const { floor: plain } = createDefaultProject();
    const snowy = { ...plain, key: 'snow', apron: 'snow' };
    floor.applySnow(snowy, settings('boots'), 'low', 0);
    floor.settleField(ground, 8, snowy);
    floor.layTracks(settings('boots'), 'low');
    const { tiles, cells } = SNOW_CONFIG.field.quality.low;
    expect(floor.tracks.triangles).toBeGreaterThan(0);
    expect(floor.tracks.triangles).toBeLessThanOrEqual(tiles * cells ** 2 * 2 + 4000);
    const untouched = normalizeSnow({});
    floor.applySnow(snowy, untouched, 'low', 0);
    floor.layTracks(untouched, 'low');
    expect(floor.tracks.triangles).toBe(0);
    expect(floor.tracks.tread({ x: 0, z: 0, heading: 0 })).toBe(false);
    floor.dispose();
  });

  it('takes the steps of a walker on snow without a trail', () => {
    const floor = new FloorSystem();
    const { floor: plain } = createDefaultProject();
    const snowy = { ...plain, key: 'snow', apron: 'snow' };
    const powder = normalizeSnow({ kind: 'powder' });
    floor.applySnow(snowy, powder, 'low', 0);
    floor.settleField(ground, 8, snowy);
    floor.layTracks(powder, 'low');
    expect(floor.tracks.triangles).toBe(0);
    expect(floor.tracks.tread({ x: 1, z: 1, heading: 0.4 })).toBe(true);
    floor.tracks.refresh();
    expect(floor.tracks.triangles).toBeGreaterThan(0);
    floor.dispose();
  });
});

describe('the map of marks', () => {
  it('goes to the graphics card as a whole before any part of it', () => {
    const floor = new FloorSystem();
    const { floor: plain } = createDefaultProject();
    const snowy = { ...plain, key: 'snow', apron: 'snow' };
    const road = normalizeSnow({ kind: 'wet', tracks: 'wagon' });
    const ground = { extent: 17.6, resolution: 2, data: new Float32Array(16).fill(5) };
    floor.applySnow(snowy, road, 'low', 0);
    floor.settleField(ground, 8, snowy);
    floor.layTracks(road, 'low');
    const step = (x: number): void => {
      floor.tread({ x, z: 0, heading: 0 });
      floor.tracks.refresh();
    };
    step(1);
    const map = floor.tracks.uniforms.uTrackMap.value as DataTexture;
    expect(map.updateRanges).toHaveLength(0);
    map.onUpdate?.(map);
    step(2);
    expect(map.updateRanges.length).toBeGreaterThan(0);
    floor.dispose();
  });
});

describe('whoever walks over drifts', () => {
  const drifted = (): FloorSystem => {
    const floor = new FloorSystem();
    const { floor: plain } = createDefaultProject();
    const snowy = { ...plain, key: 'snow', apron: 'snow', relief: 0.3, dunes: 1.5 };
    const ground = { extent: 17.6, resolution: 2, data: new Float32Array(16) };
    floor.applySnow(snowy, normalizeSnow({ kind: 'powder' }), 'low', 0);
    floor.settleField(ground, 8, snowy);
    floor.layTracks(normalizeSnow({ kind: 'powder' }), 'low');
    return floor;
  };

  it('stands on the snow that is drawn', () => {
    const floor = drifted();
    const world = new CollisionWorld(floor.solid(0.5));
    const body = new WalkerBody(world, { ...WALK_CONFIG.walker, gravity: 9.8, jumpHeight: 1, stepHeight: 0.4, maxSlope: 48 });
    body.teleport(0, floor.topAt(0, 0) + 0.4, 0);
    for (let frame = 0; frame < 900; frame += 1) {
      body.update(1 / 60, { x: 0.6, z: 0.8, run: true, jump: false });
      if (frame > 60 && body.grounded) {
        expect(Math.abs(body.feet.y - floor.topAt(body.feet.x, body.feet.z))).toBeLessThan(0.12);
      }
    }
    expect(Math.hypot(body.feet.x, body.feet.z)).toBeGreaterThan(40);
    floor.dispose();
  });

  it('leaves marks however far the way goes, and finds the first ones again', () => {
    const floor = drifted();
    const walk = (from: number, to: number): void => {
      for (let x = from; Math.sign(to - from) * (to - x) > 0; x += Math.sign(to - from) * 0.7) {
        expect(floor.tread({ x, z: 0.3, heading: 1.57 }, true)).toBe(true);
        floor.tracks.refresh();
      }
    };
    walk(0, 70);
    const { cells, tiles } = SNOW_CONFIG.field.quality.low;
    expect(floor.tracks.triangles).toBeLessThanOrEqual(tiles * cells ** 2 * 2);
    expect(floor.tracks.pressedAt(69.3, 0.3)).toBeGreaterThan(0.5);
    expect(floor.tracks.pressedAt(0, 0.3)).toBe(0);
    floor.tread({ x: 40, z: 5, heading: 0 }, true);
    walk(40, 5);
    expect(floor.tracks.pressedAt(0, 0.3)).toBeGreaterThan(0.5);
    floor.dispose();
  });
});

describe('footsteps', () => {
  it('come left and right in turn, and only on the snow', () => {
    const steps: Step[] = [];
    const footsteps = new Footsteps(() => 0, { tread: (step, first) => void (first && steps.push(step)), drag: () => undefined });
    for (let z = 0; z < 5; z += 0.05) {
      footsteps.follow({ feet: new Vector3(0, 0, z), velocity: { x: 0, z: 1.6 }, grounded: true });
    }
    const walked = steps.length;
    expect(walked).toBeGreaterThanOrEqual(6);
    expect(steps.every(({ x }, at) => at === 0 || Math.sign(x) !== Math.sign(steps[at - 1].x))).toBe(true);
    for (let z = 5; z < 10; z += 0.05) {
      footsteps.follow({ feet: new Vector3(0, 1.4, z), velocity: { x: 0, z: 1.6 }, grounded: true });
    }
    expect(steps.length).toBe(walked);
  });
});

describe('a walk through deep snow', () => {
  const wade = (seconds?: number): { readonly field: TrackField; readonly jumps: number[]; readonly behind: number[] } => {
    const deep = field();
    const settings = normalizeSnow({ trackDepth: 0.3 });
    const jumps: number[] = [];
    const behind: number[] = [];
    let changed = 0;
    const footsteps = new Footsteps(() => 0, {
      tread: (step) => {
        const before = deep.heightAt(step.x, step.z);
        if (step.from !== undefined) {
          dragFoot(deep, { ...step, from: step.from, swing: [0, 1] }, settings);
        }
        printStep(deep, SNOW_CONFIG.tracks.boots, step, cutOf(settings, step.share));
        changed = Math.max(changed, before - deep.heightAt(step.x, step.z));
      },
      drag: (stretch) => {
        behind.push(Math.hypot(stretch.x - stretch.from.x, stretch.z - stretch.from.z));
        dragFoot(deep, stretch, settings);
      }
    });
    for (let z = 0; z < 4; z += 0.025) {
      changed = 0;
      footsteps.follow({ feet: new Vector3(0, 0, z), velocity: { x: 0, z: 1.5 }, grounded: true }, seconds);
      jumps.push(changed);
    }
    return { field: deep, jumps: jumps.slice(1), behind };
  };

  it('grows with the feet instead of appearing step by step', () => {
    const [whole, grown] = [wade(), wade(1 / 60)];
    expect(Math.max(...grown.jumps)).toBeLessThan(Math.max(...whole.jumps) * 0.6);
    expect(grown.behind.length).toBeGreaterThan(30);
    expect(Math.max(...grown.behind)).toBeLessThan(0.2);
  });

  it('ends as deep as when made at once', () => {
    const [whole, grown] = [wade(), wade(1 / 60)];
    for (const x of [-0.1, 0.1]) {
      for (let z = 0.5; z < 3; z += 0.1) {
        expect(Math.abs(grown.field.heightAt(x, z) - whole.field.heightAt(x, z))).toBeLessThan(0.12);
      }
    }
  });
});

describe('powder in the wind', () => {
  /** A wall across the wind, three metres high. */
  const wall = { positions: Array.from({ length: 20 }, (_, at) => [0, 3, at * 0.5 - 5]).flat(), matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] };

  it('leaves crests more than the ground, and stays on the stage', () => {
    const sources = powderSources({ rocks: [wall], landAt: () => 0, wind: [1, 0], reach: 8 }, 200);
    let fromCrest = 0;
    for (let at = 0; at < sources.length; at += 4) {
      fromCrest += sources[at + 3];
      expect(sources[at + 1]).toBe(sources[at + 3] === 1 ? 3 : 0);
      expect(Math.hypot(sources[at], sources[at + 2])).toBeLessThan(10);
    }
    expect(fromCrest).toBeGreaterThan(80);
    expect(fromCrest).toBeLessThan(160);
  });

  it('comes off open ground where there is no rock', () => {
    const sources = powderSources({ rocks: [], landAt: () => 0.5, wind: [1, 0], reach: 8 }, 40);
    expect(sources.filter((_, at) => at % 4 === 3).every((crest) => crest === 0)).toBe(true);
  });
});

describe('wading', () => {
  const step: Step = { x: 0, z: 0.6, heading: 0, from: { x: 0, z: -0.6 } };

  it('drags a furrow through deep snow only', () => {
    expect(dragFoot(field(), { ...step, from: step.from!, swing: [0, 1] }, normalizeSnow({ trackDepth: 0.08 }))).toBeUndefined();
    const deep = field();
    expect(dragFoot(deep, { ...step, from: step.from!, swing: [0, 1] }, normalizeSnow({ trackDepth: 0.3 }))).toBeDefined();
    expect(deep.heightAt(0, 0)).toBeLessThan(-0.03);
  });

  it('does not pile rim on rim', () => {
    const marked = field();
    const cut = cutOf({ trackDepth: 0.2, rim: 1, snowedIn: 0 });
    const highest = (): number => marked.heights.reduce((most, value) => Math.max(most, value), 0);
    printStep(marked, SNOW_CONFIG.tracks.boots, { x: 0, z: 0, heading: 0 }, cut);
    const once = highest();
    for (let again = 0; again < 6; again += 1) {
      printStep(marked, SNOW_CONFIG.tracks.boots, { x: 0.3, z: 0, heading: 0 }, cut);
    }
    expect(highest()).toBeLessThan(once * 1.6);
  });
});
