import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createDefaultProject, normalizeProject } from '../src/app/ProjectState';
import { recipeFromProject } from '../src/app/ProjectRecipe';
import { applyPresetToDraft } from '../src/app/PresetDraft';
import { createShareLink, readShareLink } from '../src/app/ShareLink';
import { MATERIAL_CONFIG, MINERAL_HABITS } from '../src/config/materialConfig';
import { createRockRecipe } from '../src/library/presets';
import { normalizeRockRecipe, type RockRecipe } from '../src/library/RockRecipe';
import { generateRockScene } from '../src/library/rockScene';
import { createRockMaterial } from '../src/library/three/rockMaterial';
import { createRockGeometry } from '../src/library/three/rockObject';
import { normalizeMaterial, type MaterialSettings } from '../src/mining/MaterialSettings';
import { oreVolume, veinDepth, veinOrigin, veinShape, veinShare, type VeinShape } from '../src/mining/VeinField';
import { STONE_PRESETS } from '../src/stones/presets';
import { MINING_PRESETS } from '../src/stones/presets/mining';

const materials = Object.entries(MATERIAL_CONFIG.materials);
const settingsFor = (key: string, changes: Partial<MaterialSettings> = {}): MaterialSettings =>
  normalizeMaterial({ key, ...changes }) as MaterialSettings;
const shapeOf = (key: string, changes?: Partial<MaterialSettings>): VeinShape => veinShape(settingsFor(key, changes)) as VeinShape;
const veined = materials.filter(([, { vein }]) => vein !== undefined).map(([key]) => key);

/** A box as a closed mesh around the origin. */
function box(x: number, y: number, z: number): { positions: number[]; indices: number[] } {
  const { attributes, index } = new THREE.BoxGeometry(x, y, z);
  return { positions: [...attributes.position.array], indices: [...(index?.array ?? [])] };
}

describe('materials', () => {
  it.each(materials)('%s names a host, a break and a look that exist', (_, { host, breaks, look, vein, group }) => {
    expect(MATERIAL_CONFIG.styles[breaks]).toBeDefined();
    expect(MATERIAL_CONFIG.groups[group]).toBeDefined();
    expect(MINERAL_HABITS).toContain(look.habit);
    expect(vein === undefined).toBe(host === undefined);
    if (host !== undefined) {
      expect(MATERIAL_CONFIG.materials[host].host).toBeUndefined();
    }
  });

  it('normalises settings, and takes a bare key', () => {
    expect(normalizeMaterial(null)).toBeNull();
    expect(normalizeMaterial({ key: 'unobtainium' })).toBeNull();
    expect(normalizeMaterial('copper')).toEqual(normalizeMaterial({ key: 'copper' }));
    expect(normalizeMaterial({ key: 'copper', amount: 9, thickness: 'wide', seed: 2.6 })).toMatchObject({ amount: 1, thickness: 1, seed: 3 });
  });
});

describe('vein field', () => {
  it.each(veined)('%s is the same every time and runs on without a jump', (key) => {
    const [shape, again] = [shapeOf(key), shapeOf(key)];
    const step = 0.001;
    let steepest = 0;
    for (let line = 0; line < 12; line += 1) {
      const at = (t: number): readonly [number, number, number] => [line * 1.7 + t * 0.8, line * 0.9 + t * 0.5, 7 - line + t * 0.33];
      let last = veinDepth(shape, ...at(0));
      for (let t = step; t < 2; t += step) {
        const depth = veinDepth(shape, ...at(t));
        expect(veinDepth(again, ...at(t))).toBe(depth);
        steepest = Math.max(steepest, Math.abs(depth - last));
        last = depth;
      }
    }
    expect(steepest).toBeLessThan(step * 6);
  });

  it.each(veined)('%s is richer inside than on the skin, and never the other way round', (key) => {
    const shape = shapeOf(key);
    let [inside, outside] = [0, 0];
    for (let x = 0; x < 3; x += 0.09) {
      for (let y = 0; y < 3; y += 0.09) {
        for (let z = 0; z < 3; z += 0.09) {
          const [deep, shallow] = [veinShare(shape, x, y, z), veinShare(shape, x, y, z, 0)];
          expect(deep).toBeGreaterThanOrEqual(shallow);
          inside += deep;
          outside += shallow;
        }
      }
    }
    expect(outside).toBeGreaterThan(0);
    expect(inside).toBeGreaterThan(outside * 1.1);
  });

  it('measures the volume of a mesh and of the ore in it', () => {
    const block = box(2, 1.5, 1);
    const copper = settingsFor('copper', { amount: 1 });
    const { volume, ore } = oreVolume(block, copper, [3, 4, 5]);
    expect(volume).toBeCloseTo(3, 5);
    expect(ore).toBeGreaterThan(0.02);
    expect(ore).toBeLessThan(volume * 0.6);
    expect(oreVolume(block, copper, [3, 4, 5], 60).ore).toBeCloseTo(ore, 1);
    expect(oreVolume(block, settingsFor('copper', { amount: 1, thickness: 2 }), [3, 4, 5]).ore).toBeGreaterThan(ore);
    expect(oreVolume(block, settingsFor('salt'), [0, 0, 0]).ore).toBeCloseTo(3, 5);
  });

  it('gives the halves of a block the ore of the whole', () => {
    const iron = settingsFor('iron', { amount: 1 });
    const half = box(1, 1, 1);
    const [left, right] = [oreVolume(half, iron, [2 - 0.5, 2, 2], 40), oreVolume(half, iron, [2 + 0.5, 2, 2], 40)];
    const whole = oreVolume(box(2, 1, 1), iron, [2, 2, 2], 80);
    expect((left.ore + right.ore) / whole.ore).toBeCloseTo(1, 1);
  });

  it('lays a rock where it shows ore outside', () => {
    const skin = [{ positions: new THREE.SphereGeometry(0.8, 24, 16).attributes.position.array, scale: 1 }];
    for (const key of veined) {
      for (let seed = 0; seed < 6; seed += 1) {
        const settings = settingsFor(key);
        const [x, y, z] = veinOrigin(settings, seed, skin);
        const shape = shapeOf(key);
        const points = skin[0].positions;
        let shown = 0;
        for (let at = 0; at < points.length; at += 3) {
          shown += veinShare(shape, points[at] + x, points[at + 1] + y, points[at + 2] + z, 0);
        }
        expect(shown / (points.length / 3), `${key} ${seed}`).toBeGreaterThan(0.015);
      }
    }
  });
});

describe('rock with a material', () => {
  const small = (preset: string, material: object | null): RockRecipe =>
    createRockRecipe(preset, { layout: 'single', material: material as never });

  it('leaves the meshes and the shader of plain rock alone', () => {
    const plain = generateRockScene(small('quarry-granite', null));
    const copper = generateRockScene(small('quarry-granite', { key: 'copper' }));
    expect(plain.parts).toHaveLength(1);
    expect(plain.parts[0].material).toBeUndefined();
    expect(createRockGeometry(plain.parts[0]).hasAttribute('vein')).toBe(false);
    expect(copper.parts[0].mesh.metrics.fingerprint).toBe(plain.parts[0].mesh.metrics.fingerprint);
    expect(copper.parts[0].surface).toEqual(plain.parts[0].surface);

    const sourceOf = (recipe: RockRecipe): string => {
      const { vertexShader, fragmentShader } = THREE.ShaderLib.standard;
      const shader = { uniforms: {}, vertexShader, fragmentShader };
      createRockMaterial(recipe).onBeforeCompile(shader as never, undefined as never);
      return `${shader.vertexShader}${shader.fragmentShader}${Object.keys(shader.uniforms).join()}`;
    };
    expect(sourceOf(small('quarry-granite', null))).not.toMatch(/ore[A-Z]|uOre|uVeinSize|STONE_ORE/u);
    expect(sourceOf(small('quarry-granite', { key: 'copper' }))).toMatch(/STONE_ORE_HOST/u);
  });

  it('puts every body in the field and grows ore on it, the same every time', () => {
    const build = () => generateRockScene(small('quarry-granite', { key: 'crystal', amount: 1 })).parts;
    const [body, crystals] = build();
    expect(body.material).toMatchObject({ key: 'crystal', solid: false });
    expect(crystals.material).toEqual({ key: 'crystal', solid: true, origin: body.material?.origin });
    expect(build()[1].mesh.positions).toEqual(crystals.mesh.positions);
    const { array } = createRockGeometry(crystals).getAttribute('vein');
    expect(array[3]).toBe(3);
    expect(small('quarry-granite', { key: 'crystal', growth: 0 })).toBeDefined();
    expect(generateRockScene(small('quarry-granite', { key: 'crystal', growth: 0 })).parts).toHaveLength(1);
  });

  it('keeps recipes from before materials as they were', () => {
    const { material, ...old } = createRockRecipe('meadow-boulder');
    expect(material).toBeNull();
    expect(normalizeRockRecipe(JSON.parse(JSON.stringify(old)))).toEqual({ ...old, material: null });
    for (const preset of STONE_PRESETS) {
      const mined = MINING_PRESETS.includes(preset);
      expect(createRockRecipe(preset.id).material === null, preset.id).toBe(!mined);
    }
  });

  it('goes from a preset through a project, a link and a recipe', async () => {
    const draft = createDefaultProject();
    applyPresetToDraft(draft, MINING_PRESETS[0]);
    expect(draft.material).toEqual(createRockRecipe(MINING_PRESETS[0].id).material);
    const link = await createShareLink('http://lab/', draft, { position: [1, 2, 3], target: [0, 0, 0] });
    const shared = await readShareLink(new URL(link).hash);
    const project = normalizeProject(shared?.project);
    expect(project.material).toEqual(draft.material);
    expect(recipeFromProject(project).material).toEqual(draft.material);
    expect(normalizeProject({ archetype: 'boulder' }).material).toBeNull();
  });
});
