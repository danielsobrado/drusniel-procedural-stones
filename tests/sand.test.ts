import { describe, expect, it } from 'vitest';
import { SNOW_CONFIG } from '../src/config/snowConfig';
import { createDefaultProject, normalizeProject } from '../src/app/ProjectState';
import { applyPresetToDraft } from '../src/app/PresetDraft';
import { findLedges } from '../src/snow/ledges';
import { hasTracks, isLivelySnow, isLooseSand, normalizeSnow } from '../src/snow/SnowSettings';
import { TrackField } from '../src/snow/TrackField';
import { STONE_PRESETS } from '../src/stones/presets';

const { repose } = SNOW_CONFIG.sand;

/** A box of rock as triangles do not matter here, only its corners and points along its top. */
function block(wide: number, high: number): { positions: number[]; matrix: number[] } {
  const positions: number[] = [];
  for (let x = -wide; x <= wide; x += 0.25) {
    for (let z = -wide; z <= wide; z += 0.25) {
      positions.push(x, high, z);
    }
  }
  return { positions, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] };
}

describe('loose sand', () => {
  it('is ground of its own, not snow', () => {
    const sand = normalizeSnow({ kind: 'sand', tracks: 'boots' });
    expect(isLooseSand(sand)).toBe(true);
    expect(isLivelySnow(sand)).toBe(false);
    expect(hasTracks(sand)).toBe(true);
    expect(isLooseSand(normalizeSnow({ kind: 'powder' }))).toBe(false);
  });

  it('caves in until it lies at rest, and loses nothing', () => {
    const field = new TrackField(2, 128, 0.5);
    const box = { minX: -0.4, minZ: -0.4, maxX: 0.4, maxZ: 0.4 };
    field.cut({ minX: -0.1, minZ: -0.1, maxX: 0.1, maxZ: 0.1 }, (x, z) => ({ away: Math.hypot(x, z) - 0.1 }), { depth: 0.12, rim: 1, rimWidth: 0.05, soft: 0.01, press: 1 });
    const total = (): number => field.heights.reduce((sum, value) => sum + value, 0);
    const steepest = (): number => {
      let most = 0;
      for (let at = 0; at < field.heights.length - field.texels; at += 1) {
        most = Math.max(most, Math.abs(field.heights[at + 1] - field.heights[at]), Math.abs(field.heights[at + field.texels] - field.heights[at]));
      }
      return most / field.texel;
    };
    const [before, steep] = [total(), steepest()];
    const depth = -field.heightAt(0, 0);
    for (let pass = 0; pass < 200; pass += 1) {
      field.slide(box, repose);
    }
    expect(steep).toBeGreaterThan(repose * 2);
    expect(steepest()).toBeLessThan(repose * 1.05);
    expect(total()).toBeCloseTo(before, 3);
    expect(-field.heightAt(0, 0)).toBeLessThan(depth);
    expect(-field.heightAt(0, 0)).toBeGreaterThan(0.01);
  });

  it('runs off edges with a free drop, away from the rock', () => {
    const stage = { rocks: [block(3, 4)], landAt: () => 0, wind: [0, 1] as const, reach: 6 };
    const ledges = findLedges(stage, 12);
    expect(ledges.length).toBeGreaterThan(4);
    for (const { lip, out, drop } of ledges) {
      expect(drop).toBeCloseTo(4);
      expect(lip[0] * out[0] + lip[2] * out[1]).toBeGreaterThan(0);
      expect(Math.max(Math.abs(lip[0]), Math.abs(lip[2]))).toBeGreaterThan(2.3);
    }
    expect(findLedges({ ...stage, rocks: [block(3, 0.5)] }, 12)).toHaveLength(0);
  });

  it('lies in every desert scene, with settings in range', () => {
    const deserts = STONE_PRESETS.filter(({ tags, floor }) => tags.includes('desert') && tags.includes('scene') && floor?.key === 'sand');
    expect(deserts.length).toBeGreaterThan(4);
    for (const preset of deserts) {
      const draft = createDefaultProject();
      applyPresetToDraft(draft, preset);
      expect(isLooseSand(draft.snow), preset.id).toBe(true);
      expect(draft.weather.falls, preset.id).toBeGreaterThan(0);
      expect(normalizeProject(draft)).toEqual(draft);
    }
  });
});
