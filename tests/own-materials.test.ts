import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { addMaterial, copyMaterial, deleteMaterial, editMaterial, editTextures, guessMap, restoreMaterial } from '../src/app/MaterialShelf';
import { recipeFromProject } from '../src/app/ProjectRecipe';
import { createDefaultProject, normalizeProject, type ProjectState } from '../src/app/ProjectState';
import { createShareLink, readShareLink } from '../src/app/ShareLink';
import { MATERIAL_CONFIG, PATTERN_KINDS, registerMaterial, registeredMaterial, type OwnMaterial } from '../src/config/materialConfig';
import { createRockRecipe } from '../src/library/presets';
import { normalizeRockRecipe, serializeRockRecipe } from '../src/library/RockRecipe';
import { generateRockScene } from '../src/library/rockScene';
import { createRockMaterial } from '../src/library/three/rockMaterial';
import { answerBreak } from '../src/mining/breakJob';
import { breakSolid } from '../src/mining/breakSolid';
import { hostOf, materialOf, normalizeMaterial } from '../src/mining/MaterialSettings';
import type { Solid } from '../src/mining/MiningTypes';
import { checkMaterial, defineMaterial, imagesOf, materialFromJson, materialToJson } from '../src/mining/OwnMaterials';
import { meshVolume, NO_DAMAGE, strikeRock } from '../src/mining/strikeRock';
import { geometryKey } from '../src/preview/previewKey';
import { NamedTextures, type StoneTextureSource } from '../src/stones/TextureSource';
import { controlGroups, isChanged, writeControl } from '../src/ui/ParameterCatalog';

const { materials, groups, labels, styles, ranges } = MATERIAL_CONFIG;

function picture(red: number, green: number, blue: number, size = 4): THREE.DataTexture {
  return new THREE.DataTexture(Uint8Array.from({ length: size * size * 4 }, (_, at) => [red, green, blue, 255][at % 4]), size, size);
}

const brick = (): OwnMaterial =>
  defineMaterial('testBrick', {
    from: 'sandstone',
    label: 'Test brick',
    hardness: 0.35,
    breaks: 'bricks',
    look: { fresh: ['#9b4430', '#b8624a', '#6f2c20'], pattern: { kind: 'courses', size: 0.25 } },
    textures: { skin: { maps: { color: 'brick-color', normal: 'brick-normal' }, size: 1.2 } }
  });

/** Shader of a material, as three.js would be handed it. */
function compiled(recipe: unknown, textures?: StoneTextureSource): { fragment: string; uniforms: Record<string, THREE.IUniform>; key: string } {
  const material = createRockMaterial(recipe, { textures });
  const { vertexShader, fragmentShader } = THREE.ShaderLib.standard;
  const shader = { uniforms: {} as Record<string, THREE.IUniform>, vertexShader, fragmentShader };
  material.onBeforeCompile(shader as never, undefined as never);
  return { fragment: shader.fragmentShader, uniforms: shader.uniforms, key: material.customProgramCacheKey() };
}

function solidOf(material: string, seed = 5): Solid {
  const [{ mesh }] = generateRockScene(createRockRecipe('quarry-granite', { archetype: 'boulder', seed, material: null })).parts;
  return { mesh, material, seed, generation: 0 };
}

describe('the built-in materials', () => {
  it('are many, and named for every choice an editor offers', () => {
    expect(Object.keys(materials).length).toBeGreaterThanOrEqual(40);
    expect(new Set(Object.values(materials).map(({ label }) => label)).size).toBe(Object.keys(materials).length);
    for (const group of Object.keys(groups)) {
      expect(Object.values(materials).some((material) => material.group === group)).toBe(true);
    }
    expect(Object.keys(labels.styles).sort()).toEqual(Object.keys(styles).sort());
    expect(Object.keys(labels.patterns).sort()).toEqual([...PATTERN_KINDS].sort());
  });

  it.each(Object.keys(materials))('%s passes the check that own materials go through', (key) => {
    const { key: _, origin, ...copy } = defineMaterial('copy', { from: key, label: materials[key].label });
    expect(origin).toBe(key);
    expect(copy).toEqual(materials[key]);
  });
});

describe('own materials', () => {
  it('start from another and change what is given', () => {
    const own = brick();
    expect(own).toMatchObject({ key: 'testBrick', density: materials.sandstone.density, hardness: 0.35, breaks: 'bricks', origin: 'sandstone' });
    expect(own.look.pattern).toMatchObject({ kind: 'courses', size: 0.25, amount: ranges.pattern.amount.default });
    expect(own.textures?.skin).toMatchObject({ size: 1.2, share: 1, projections: 3 });
    expect(defineMaterial('bare', { from: 'copper', host: null, grows: null })).not.toHaveProperty('vein');
    expect(defineMaterial('veined', { from: 'granite', host: 'basalt' }).vein).toMatchObject({ spacing: ranges.vein.spacing.default });
    expect(defineMaterial('next', { from: own }).look).toEqual(own.look);
  });

  it('are refused with all that is wrong with them', () => {
    expect(() => defineMaterial('granite')).toThrow('built-in');
    expect(() => defineMaterial('x y')).toThrow('key must be');
    expect(() => defineMaterial('a', { from: 'unobtainium' })).toThrow('no rock material "unobtainium"');
    expect(() => defineMaterial('a', { host: 'copper' })).toThrow('host must be');
    const wrong = { ...brick(), density: -1, breaks: 'softly', look: { ...brick().look, skin: 'red' } };
    expect(() => checkMaterial(wrong)).toThrow(/breaks must be one of.*density must be a number from 100.*look\.skin must be a colour/);
    expect(() => checkMaterial({ ...brick(), textures: { skin: { ...brick().textures?.skin, maps: { colour: 'x' } } } })).toThrow('a map in textures.skin.maps');
    expect(() => checkMaterial(null)).toThrow('must be an object');
  });

  it('are known by key once registered, without joining the list or replacing one on it', () => {
    const before = Object.keys(materials);
    registerMaterial(brick());
    expect(registeredMaterial('testBrick')?.label).toBe('Test brick');
    expect(Object.keys(materials)).toEqual(before);
    expect(JSON.stringify(materials)).not.toContain('testBrick');
    expect(() => registerMaterial({ ...brick(), key: 'granite' })).toThrow('built-in');
    expect(registeredMaterial('granite')).toBeUndefined();
  });

  it('travel in a recipe, and break in a worker that has never heard of them', () => {
    const own = defineMaterial('travelling', { from: 'granite', density: 1234, yield: 5 });
    const recipe = createRockRecipe('quarry-granite', { material: { key: own.key, own } });
    const again = normalizeRockRecipe(JSON.parse(serializeRockRecipe(recipe)));
    expect(again.material).toEqual(recipe.material);
    expect(generateRockScene(again).parts[0].material?.key).toBe('travelling');
    const fresh = defineMaterial('worker', { from: 'granite', density: 1234 });
    const { shards } = answerBreak({ id: 1, solid: solidOf('worker'), damage: NO_DAMAGE, own: fresh });
    expect(shards[0].mass / shards[0].volume).toBeCloseTo(1234, 3);
    const solid = solidOf('travelling');
    const struck = strikeRock(solid, NO_DAMAGE, { point: [0, 0.5, 0], direction: [0, -1, 0], tool: 'pickaxe', force: 500 });
    expect(Object.keys(struck.yields)).toEqual(['travelling']);
    expect(struck.shards?.length).toBeGreaterThan(1);
  });

  it('are written to a file and read back', () => {
    const own = brick();
    const { material, images } = materialFromJson(JSON.parse(JSON.stringify(materialToJson(own, { 'brick-color': 'data:image/png;base64,AA==' }))));
    expect(material).toEqual(own);
    expect(images).toEqual({ 'brick-color': 'data:image/png;base64,AA==' });
    expect(materialFromJson(own).material).toEqual(own);
    expect(() => materialFromJson({ format: 'psl-preset', version: 1 })).toThrow('Not a rock material');
    expect(imagesOf(own).sort()).toEqual(['brick-color', 'brick-normal']);
  });
});

describe('own materials in a project', () => {
  const editing = (mutate: (draft: ProjectState) => void, from = createDefaultProject()): ProjectState => {
    const draft = structuredClone(from);
    mutate(draft);
    return normalizeProject(draft);
  };

  it('are copied, changed, restored and deleted, and built-in ones never change', () => {
    const before = JSON.stringify(materials);
    let state = editing((draft) => {
      draft.material = normalizeMaterial('copper');
    });
    state = editing((draft) => editMaterial(draft, (material) => ({ ...material, density: 5000 })), state);
    expect(state.material?.own).toMatchObject({ label: 'My copper', density: 5000, origin: 'copper' });
    expect(state.materials).toEqual([state.material?.own]);
    state = editing((draft) => copyMaterial(draft), state);
    expect(state.materials.map(({ label }) => label)).toEqual(['My copper', 'My my copper']);
    state = editing(restoreMaterial, state);
    expect(state.material?.own?.density).toBe(materials.copper.density);
    state = editing(deleteMaterial, state);
    expect(state.material).toMatchObject({ key: 'copper' });
    expect(state.material?.own).toBeUndefined();
    expect(state.materials).toHaveLength(1);
    expect(JSON.stringify(materials)).toBe(before);
  });

  it('survive the project, the recipe and a link, textures and all', async () => {
    const state = editing((draft) => addMaterial(draft, brick()));
    expect(normalizeProject(JSON.parse(JSON.stringify(state)))).toEqual(state);
    expect(recipeFromProject(state).material?.own).toEqual(brick());
    const link = await createShareLink('https://example.com/', state, { position: [1, 1, 1], target: [0, 0, 0] });
    const shared = normalizeProject((await readShareLink(new URL(link).hash))?.project);
    expect(shared.material).toEqual(state.material);
    expect(shared.materials).toEqual(state.materials);
  });

  it('get by without a material that cannot be read', () => {
    const state = editing((draft) => addMaterial(draft, brick()));
    const broken = JSON.parse(JSON.stringify(state).replaceAll('"density":2300', '"density":"heavy"'));
    expect(normalizeProject(broken)).toMatchObject({ material: null, materials: [] });
  });

  it('keep the mesh while only the look or a picture changes', () => {
    const state = editing((draft) => addMaterial(draft, brick()));
    const look = editing((draft) => editMaterial(draft, (material) => ({ ...material, look: { ...material.look, skin: '#123456' } })), state);
    const worn = editing((draft) => editTextures(draft, 'inside', (part) => ({ ...part, maps: { color: 'x' } })), look);
    expect(geometryKey(worn, 1)).toBe(geometryKey(state, 1));
    expect(geometryKey(editing((draft) => editMaterial(draft, (material) => ({ ...material, breaks: 'slabs' })), state), 1)).not.toBe(geometryKey(state, 1));
  });

  it('can be edited through every control of the Inspector', () => {
    let state = editing((draft) => {
      draft.material = normalizeMaterial('copper');
    });
    const controls = (): ReturnType<typeof controlGroups>[number]['controls'] => controlGroups(state).filter(({ tab }) => tab === 'material').flatMap((group) => group.controls);
    expect(controls().some((control) => control.id !== 'material.key' && isChanged(state, control) && control.id.split('.').length > 2)).toBe(false);
    for (const { id } of controls().filter(({ id: name }) => name.split('.').length > 2)) {
      const control = controls().find((entry) => entry.id === id);
      if (control === undefined || control.type === 'images') {
        continue;
      }
      const value = control.type === 'color' ? '#0a0b0c' : control.type === 'range' ? control.range.max : 'options' in control ? control.options.at(-1)!.id : '';
      state = editing((draft) => writeControl(draft, control, value), state);
      expect(state.material?.own, id).toBeDefined();
      expect(control.read(state), id).toBe(value);
    }
  });
});

describe('own textures', () => {
  const recipe = createRockRecipe('quarry-granite', { material: { key: 'testBrick', own: brick() } });

  it('are laid on where they are at hand', () => {
    const { uniforms, fragment, key } = compiled(recipe, new NamedTextures({ 'brick-color': picture(200, 80, 40), 'brick-normal': picture(128, 128, 255) }));
    expect(fragment).toContain('wearOwn(STONE_OWN_SKIN');
    expect(fragment).not.toContain('wearOwn(STONE_OWN_VEIN');
    expect(key).toContain('STONE_OWN');
    const { image } = uniforms.uOwnColor.value as THREE.DataArrayTexture;
    expect([image.width, image.depth]).toEqual([4, 1]);
    expect([...(image.data as Uint8Array).slice(0, 3)]).toEqual([200, 80, 40]);
    expect(uniforms.uOwnPlace.value[0].x).toBeCloseTo(1 / 1.2);
    expect(uniforms.uOwnPresent.value[0].toArray()).toEqual([1, 1, 0, 0]);
  });

  it('leave the drawn look alone when they are missing', () => {
    const without = createRockRecipe('quarry-granite', { material: { key: 'testBrick', own: defineMaterial('testBrick', { from: brick(), textures: null }) } });
    const plain = compiled(without);
    for (const source of [undefined, new NamedTextures({})]) {
      const { fragment, key, uniforms } = compiled(recipe, source);
      expect(fragment).toBe(plain.fragment);
      expect(key).toBe(plain.key);
      expect(uniforms).not.toHaveProperty('uOwnColor');
    }
  });

  it('turn up once they have loaded', async () => {
    const late = new THREE.Texture();
    let arrive = (): void => undefined;
    const ready = new Promise<void>((resolve) => {
      arrive = resolve;
    });
    const source: StoneTextureSource = { texture: (path) => (path === 'brick-color' ? late : undefined), ready: () => ready };
    const { uniforms } = compiled(recipe, source);
    expect(uniforms.uOwnPresent.value[0].x).toBe(0);
    late.image = picture(10, 20, 30, 8).image;
    arrive();
    await ready;
    await Promise.resolve();
    expect(uniforms.uOwnPresent.value[0].x).toBe(1);
    expect((uniforms.uOwnColor.value as THREE.DataArrayTexture).image.width).toBe(8);
  });

  it('cost rock without them nothing', () => {
    for (const material of [null, { key: 'granite' }, { key: 'copper' }]) {
      const { fragment, key } = compiled(createRockRecipe('quarry-granite', { material: material as never }));
      expect(fragment).not.toMatch(/wearOwn|PatternShape|uOreChips/);
      expect(key).not.toMatch(/OWN|PATTERN|SOFT/);
    }
  });

  it.each([
    ['brick_albedo.png', 'color'],
    ['Brick_BaseColor_2K.jpg', 'color'],
    ['rock wall 07 diff 1k.jpg', 'color'],
    ['brick_nor_gl_1k.png', 'normal'],
    ['BrickNormal.png', 'normal'],
    ['brick_n.png', 'normal'],
    ['brick_rough.webp', 'roughness'],
    ['brick-Roughness.png', 'roughness'],
    ['metal_rough_metallic.png', 'metalness'],
    ['brick_ao.png', 'occlusion'],
    ['Brick_AmbientOcclusion.png', 'occlusion'],
    ['brick_arm_4k.jpg', 'arm'],
    ['brick_OcclusionRoughnessMetallic.png', 'arm'],
    ['brick_disp_1k.png', 'height'],
    ['lava_emissive.png', 'glow'],
    ['IMG_2041.HEIC', 'color']
  ])('%s is taken for %s', (name, map) => {
    expect(guessMap(name).map).toBe(map);
  });

  it('knows normal maps for DirectX by their names', () => {
    expect(['a_normal_dx.png', 'a_NormalDX.png', 'a_nor_directx.png', 'a_normal.png', 'a_normal_gl.png', 'dx_albedo.png'].map((name) => guessMap(name).flipNormal)).toEqual([true, true, true, false, false, false]);
  });
});

describe('every material', () => {
  it.each(Object.keys(materials))('%s breaks into sound pieces', (key) => {
    const solid = solidOf(key);
    const shards = breakSolid(solid);
    const whole = meshVolume(solid.mesh);
    expect(shards.length).toBeGreaterThan(1);
    expect(shards.reduce((sum, { volume }) => sum + volume, 0) / whole).toBeCloseTo(1, 2);
    for (const { mesh, volume, mass, fresh } of shards) {
      expect(volume).toBeGreaterThan(0);
      expect(mass / volume).toBeCloseTo(materials[key].density, 3);
      expect(mesh.positions.every(Number.isFinite)).toBe(true);
      expect(fresh.some((value) => value === 1)).toBe(true);
      expect(meshVolume(mesh) / volume).toBeCloseTo(1, 2);
    }
    expect(hostOf(materialOf({ key })).host).toBeUndefined();
  });
});

