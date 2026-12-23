import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { applyAmbience, applyPresetToDraft, startingPoint } from '../src/app/PresetDraft';
import { createDefaultProject, normalizeProject, type ProjectState } from '../src/app/ProjectState';
import { recipeFromProject } from '../src/app/ProjectRecipe';
import { randomise } from '../src/app/Randomise';
import { planPost, sunOnScreen, tintOf } from '../src/ambience/PostPlan';
import { Weather, weatherBox, weatherCount, weatherVelocity } from '../src/ambience/Weather';
import { AMBIENCE_CONFIG, PRESET_AMBIENCE } from '../src/config/ambienceConfig';
import { INTERFACE_CONFIG } from '../src/config/interfaceConfig';
import { LAB_CONFIG } from '../src/config/labConfig';
import { LOOKS_CONFIG } from '../src/config/looksConfig';
import { ROCK_TEXTURE_CONFIG } from '../src/config/rockTextureConfig';
import { STONE_PRESETS } from '../src/stones/presets';
import { controlGroups, isGroupChanged } from '../src/ui/ParameterCatalog';

function fromPreset(id: string): ProjectState {
  const project = createDefaultProject();
  const preset = STONE_PRESETS.find((entry) => entry.id === id);
  if (preset === undefined) {
    throw new Error(`No preset "${id}".`);
  }
  applyPresetToDraft(project, preset);
  return normalizeProject(project);
}

const { ambiences, weather } = AMBIENCE_CONFIG;

describe('ambiences', () => {
  it('use names, values and keys the Lab knows', () => {
    for (const ambience of Object.values(ambiences)) {
      expect(LOOKS_CONFIG.backdrops[ambience.backdrop]?.gradient).toBeDefined();
      expect(ROCK_TEXTURE_CONFIG.skies).toHaveProperty(ambience.sky);
      expect(INTERFACE_CONFIG.environments).toHaveProperty(ambience.environment);
      for (const table of ['light', 'weather', 'post'] as const) {
        for (const [key, value] of Object.entries(ambience[table] ?? {})) {
          if (key === 'kind') {
            expect(weather.kinds).toHaveProperty(String(value));
            continue;
          }
          const range = LAB_CONFIG[table][key];
          expect(range, `${ambience.label}: ${key}`).toBeDefined();
          expect(value).toBeGreaterThanOrEqual(range.min);
          expect(value).toBeLessThanOrEqual(range.max);
        }
      }
    }
  });

  it('leave the rock and the ground of every preset alone and can be taken back', () => {
    for (const { id } of STONE_PRESETS) {
      const before = fromPreset(id);
      const after = structuredClone(before);
      applyAmbience(after, 'northern-night');
      expect(recipeFromProject(after)).toEqual(recipeFromProject(before));
      expect(after.floor).toEqual(before.floor);
      expect(after.light).not.toEqual(before.light);
      applyAmbience(after, PRESET_AMBIENCE);
      expect(after).toEqual(before);
    }
  });

  it('are the starting point that changes are measured from', () => {
    const state = fromPreset('hero-cliff');
    applyAmbience(state, 'frost-dusk');
    expect(startingPoint(state).post).toEqual(state.post);
    expect(controlGroups(state).filter((group) => isGroupChanged(state, group))).toEqual([]);
  });

  it('survive saving, and unknown ones fall back', () => {
    const state = fromPreset('hero-cliff');
    applyAmbience(state, 'dust-storm');
    expect(normalizeProject(JSON.parse(JSON.stringify(state)))).toEqual(state);
    const broken = normalizeProject({ ambience: 'nowhere', weather: { kind: 'frogs', amount: 9 }, post: { bloom: 'x' } });
    expect([broken.ambience, broken.weather.kind]).toEqual([PRESET_AMBIENCE, 'square']);
    expect([broken.weather.amount, broken.post.bloom]).toEqual([1, 0]);
  });

  it('can be named by a preset, whose own values go on top', () => {
    const preset = { ...STONE_PRESETS[0], backdrop: undefined, light: { sun: 0.5 }, ambience: 'northern-gold' };
    const draft = createDefaultProject();
    applyPresetToDraft(draft, preset);
    expect(draft.surface.backdrop).toBe(ambiences['northern-gold'].backdrop);
    expect(draft.light.sun).toBe(0.5);
    expect(draft.light.azimuth).toBe(ambiences['northern-gold'].light?.azimuth);
    expect(draft.post.bloom).toBeGreaterThan(0);
  });

  it('are not switched on by Randomise', () => {
    const state = fromPreset('hero-cliff');
    randomise(state, controlGroups(state).filter(({ tab }) => tab === 'light'), new Set(), () => 0.9);
    expect(planPost(state.post, true).active).toBe(false);
    expect([state.weather.amount, state.light.stars]).toEqual([0, 0]);
    applyAmbience(state, 'northern-gold');
    const { bloom } = state.post;
    randomise(state, controlGroups(state).filter(({ id }) => id === 'post'), new Set(), () => 0.9);
    expect(state.post.bloom).not.toBe(bloom);
  });
});

describe('picture effects', () => {
  const none = createDefaultProject().post;

  it('need no pass until one is asked for', () => {
    expect(planPost(none, true)).toEqual({
      active: false, bloomLevels: 0, shafts: false, blur: false, aberration: false, graded: false, depth: false
    });
    expect(planPost({ ...none, vignette: 0.1 }, true).active).toBe(true);
    expect(planPost({ ...none, blur: 0.1 }, true)).toMatchObject({ active: true, blur: true, depth: true });
  });

  it('drop the dear ones at low quality', () => {
    const all = { ...none, bloom: 1, shafts: 1, blur: 1, aberration: 1, contrast: 1.2 };
    const low = planPost(all, false);
    expect(low).toMatchObject({ active: true, shafts: false, blur: false, aberration: false, graded: true, depth: false });
    expect(low.bloomLevels).toBeLessThan(planPost(all, true).bloomLevels);
    expect(planPost({ ...none, blur: 1 }, false).active).toBe(false);
  });

  it('find the sun in front of the camera and lose it behind', () => {
    const camera = new THREE.PerspectiveCamera(45, 2, 0.1, 100);
    camera.position.set(3, 1, 5);
    camera.updateMatrixWorld();
    const ahead = sunOnScreen(camera, new THREE.Vector3(0, 0, -60));
    expect(ahead.x).toBeCloseTo(0.5);
    expect(ahead.y).toBeCloseTo(0.5);
    expect(ahead.strength).toBe(1);
    expect(sunOnScreen(camera, new THREE.Vector3(1, 1, -4)).x).toBeGreaterThan(0.5);
    expect(sunOnScreen(camera, new THREE.Vector3(0, 0, 60)).strength).toBe(0);
    expect(sunOnScreen(camera, new THREE.Vector3(1, 0, 0)).strength).toBe(0);
  });

  it('tint without changing brightness', () => {
    for (const hue of [0, 40, 210, 330]) {
      const { x, y, z } = tintOf(hue, 0.5);
      expect(0.2126 * x + 0.7152 * y + 0.0722 * z).toBeCloseTo(0);
    }
    expect(tintOf(210, 0).length()).toBe(0);
  });
});

describe('weather', () => {
  const { square, dust } = weather.kinds;

  it('is blown from the bearing of the wind and falls', () => {
    const east = weatherVelocity(square, { speed: 1, wind: 1 }, 90);
    expect(east.x).toBeCloseTo(-square.drift);
    expect(east.z).toBeCloseTo(0);
    expect(east.y).toBe(-square.fall);
    const blown = weatherVelocity(dust, { speed: 1, wind: 1 }, 0);
    expect(-blown.z).toBeGreaterThan(-blown.y * 10);
  });

  it('keeps its box within limits and thins out at low quality', () => {
    const [least, most] = weather.box.limits;
    expect([weatherBox(0.2), weatherBox(500)]).toEqual([least, most]);
    expect(weatherCount(square, 0, true)).toBe(0);
    expect(weatherCount(square, 1, false)).toBeLessThan(weatherCount(square, 1, true));
  });

  it('is out of the scene until there is some, and moves with time', () => {
    const settings = createDefaultProject().weather;
    const view = { reach: 8, windBearing: 0, full: true };
    const air = new Weather();
    air.set(settings, view);
    expect(air.moving).toBe(false);
    air.set({ ...settings, amount: 0.5 }, view);
    expect(air.moving).toBe(true);
    expect(air.mesh.geometry.instanceCount).toBe(weatherCount(square, 0.5, true));
    air.advance(2);
    expect(air.mesh.material.uniforms.uTravel.value.y).toBeCloseTo((-square.fall * 2) / weatherBox(8));
    air.dispose();
  });
});
