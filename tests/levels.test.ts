import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { applyPresetToDraft } from '../src/app/PresetDraft';
import { recipeFromProject } from '../src/app/ProjectRecipe';
import { createDefaultProject, normalizeProject, type ProjectState } from '../src/app/ProjectState';
import { LIBRARY_CONFIG } from '../src/config/libraryConfig';
import { exportLevels, trianglesOf, zipFiles, type ExportFile, type LevelExportOptions } from '../src/export/LevelExport';
import { createRockRecipe } from '../src/library/presets';
import { normalizeRockRecipe, serializeRockRecipe } from '../src/library/RockRecipe';
import { generateRockLevels, generateRockScene } from '../src/library/rockScene';
import { createRock } from '../src/library/three/createRock';
import { geometryKey } from '../src/preview/previewKey';
import { runJob } from '../src/preview/previewJobs';
import { unpackMesh } from '../src/preview/PreviewPacket';
import { levelAt, levelSetOf, normalizeLevels, withAddedLevel, withLevel } from '../src/stones/DetailLevels';
import { recipeAtSize } from '../src/stones/SceneSize';
import { STONE_PRESETS } from '../src/stones/presets';

const SMALL = { cluster: { budget: 3, radius: 4, tiers: 2 }, stages: { fissures: { enabled: false } } };

function project(id: string, change: (state: ProjectState) => void = () => undefined): ProjectState {
  const state = createDefaultProject();
  applyPresetToDraft(state, STONE_PRESETS.find((preset) => preset.id === id)!);
  change(state);
  return normalizeProject(state);
}

describe('levels of detail', () => {
  it('default to the library and accept lists of one to five', () => {
    expect(normalizeLevels(undefined)).toEqual(LIBRARY_CONFIG.levels);
    expect(normalizeLevels([])).toEqual(LIBRARY_CONFIG.levels);
    expect(normalizeLevels([{ detail: 0.8, reach: 12 }])).toEqual([{ detail: 0.8, reach: 0 }]);
    expect(normalizeLevels(Array.from({ length: 9 }, () => ({ detail: 1, reach: 4 })))).toHaveLength(LIBRARY_CONFIG.mostLevels);
  });

  it('get lighter and farther from one to the next', () => {
    const levels = normalizeLevels([{ detail: 0.5 }, { detail: 0.9, reach: 30 }, { detail: 'x', reach: 10 }, null]);
    levels.slice(1).forEach(({ detail, reach }, index) => {
      expect(detail).toBeLessThanOrEqual(levels[index].detail);
      expect(reach).toBeGreaterThanOrEqual(levels[index].reach);
    });
  });

  it('stop at their neighbours when one is changed', () => {
    const levels = normalizeLevels(undefined);
    expect(withLevel(levels, 1, { detail: 0.01 })[1].detail).toBe(levels[2].detail);
    expect(withLevel(levels, 1, { reach: 200 })[1].reach).toBe(levels[2].reach);
    expect(withLevel(levels, 1, { detail: 0.01 })[2]).toEqual(levels[2]);
  });

  it('can be added until the list is full', () => {
    let levels = normalizeLevels(LIBRARY_CONFIG.levelSets.one.levels);
    expect(levelSetOf(levels)).toBe('one');
    for (let count = 0; count < 9; count += 1) {
      levels = withAddedLevel(levels);
    }
    expect(levels).toHaveLength(LIBRARY_CONFIG.mostLevels);
    expect(levelAt(levels, 0)).toBe(0);
    expect(levelAt(levels, 1000)).toBe(levels.length - 1);
  });

  it('are what a recipe is generated with, unless the host asks for others', async () => {
    const recipe = createRockRecipe('cracked-collection', { ...SMALL, levels: [{ detail: 0.6, reach: 0 }, { detail: 0.2, reach: 9 }] });
    expect(generateRockLevels(recipe).map(({ detail }) => detail)).toEqual([0.6, 0.2]);
    const own = await createRock(recipe, { dressing: false });
    const host = await createRock(recipe, { dressing: false, levels: [{ detail: 0.3, reach: 0 }] });
    expect([own.levels.length, host.levels.length]).toEqual([2, 1]);
    own.dispose();
    host.dispose();
  });
});

describe('scene size', () => {
  it('leaves a scene as it was designed by default', () => {
    const usual = STONE_PRESETS.filter(({ scene }) => scene === undefined);
    expect(usual.length).toBeGreaterThan(30);
    for (const { id } of usual) {
      const recipe = createRockRecipe(id);
      expect(recipeAtSize(recipe)).toEqual({ recipe, density: 1 });
    }
  });

  it('gives a collection more ground and more rocks of the same size', () => {
    const usual = generateRockScene(createRockRecipe('cracked-collection', SMALL));
    const large = generateRockScene(createRockRecipe('cracked-collection', { ...SMALL, scene: { size: 2 } }));
    expect(large.parts.length).toBe(usual.parts.length * 4);
    expect(large.radius).toBeGreaterThan(usual.radius * 1.4);
    expect(large.height).toBeLessThan(usual.height * 1.5);
  });

  it('grows the masses of a formation with its camera, and keeps beds and joints', () => {
    const recipe = createRockRecipe('red-basin', { scene: { size: 2 } });
    const { recipe: sized, density } = recipeAtSize(recipe);
    expect(sized.formation.height).toBe(recipe.formation.height * 2);
    expect(sized.formation.bedThickness).toBe(recipe.formation.bedThickness);
    expect(sized.formation.jointSpacing).toBe(recipe.formation.jointSpacing);
    expect(density).toBeLessThan(1);
    const coarse = { formation: { detail: 0.3 } };
    const usual = generateRockScene(createRockRecipe('moorland-tor', coarse));
    const large = generateRockScene(createRockRecipe('moorland-tor', { ...coarse, scene: { size: 2 } }));
    expect(large.radius / usual.radius).toBeGreaterThan(1.7);
    expect(large.view?.distance).toBeCloseTo((usual.view?.distance ?? 0) * 2);
    expect(large.stand?.z).toBeGreaterThan(usual.stand?.z ?? 0);
  }, 60000);

  it('is part of the project, the recipe and the identity of the meshes', () => {
    const large = project('red-basin', (state) => {
      state.scene.size = 1.8;
      state.levels = normalizeLevels(LIBRARY_CONFIG.levelSets.world.levels);
    });
    const recipe = normalizeRockRecipe(JSON.parse(serializeRockRecipe(recipeFromProject(large))));
    expect(recipe.scene.size).toBe(1.8);
    expect(recipe.levels).toEqual(large.levels);
    expect(geometryKey(large, 1)).not.toBe(geometryKey(project('red-basin'), 1));
    expect(normalizeProject({ scene: { size: 99 } }).scene.size).toBeLessThan(99);
  });
});

describe('exported levels', () => {
  const state = project('cracked-collection', (draft) => {
    Object.assign(draft.cluster, SMALL.cluster);
    draft.levels = [{ detail: 1, reach: 0 }, { detail: 0.5, reach: 10 }, { detail: 0.25, reach: 40 }];
  });
  const levels = runJob('levels', { state, draft: false, detail: 1, turn: 0 }).levels.map((packed, index) => ({
    ...state.levels[index],
    meshes: packed.map((mesh) => unpackMesh(mesh, new THREE.MeshBasicMaterial()))
  }));

  beforeAll(() => {
    // The exporter reads its blobs the way browsers do.
    globalThis.FileReader ??= class {
      public result: ArrayBuffer | null = null;
      public onloadend: (() => void) | null = null;
      public readAsArrayBuffer(blob: Blob): void {
        void blob.arrayBuffer().then((buffer) => {
          this.result = buffer;
          this.onloadend?.();
        });
      }
    } as unknown as typeof FileReader;
  });

  const write = (options: Partial<LevelExportOptions> = {}): Promise<ExportFile[]> =>
    exportLevels(levels, { name: 'rocks', layout: 'together', collision: 'none', joined: true, ...options });

  async function parse({ data }: ExportFile) {
    const { scene, parser } = await new GLTFLoader().parseAsync(data.buffer, '');
    return { scene, json: parser.json as { nodes: { name: string; extensions?: Record<string, { ids: number[] }> }[]; materials: unknown[]; extensionsUsed: string[] } };
  }
  const meshesIn = (root: THREE.Object3D): THREE.Mesh[] => {
    const found: THREE.Mesh[] = [];
    root.traverse((node) => {
      if (node instanceof THREE.Mesh) {
        found.push(node);
      }
    });
    return found;
  };

  it('share a file, a material, their place and the names and extension that importers know', async () => {
    const [file, ...others] = await write();
    expect([file.name, others.length]).toEqual(['rocks.glb', 0]);
    const { scene, json } = await parse(file);
    const nodes = levels.map((_, index) => scene.getObjectByName(`rocks_LOD${index}`)!);
    expect(nodes.map((node) => trianglesOf(meshesIn(node)))).toEqual(levels.map(({ meshes }) => trianglesOf(meshes)));
    expect(json.extensionsUsed).toContain('MSFT_lod');
    const nearest = json.nodes.find(({ name }) => name === 'rocks_LOD0');
    expect(nearest?.extensions?.MSFT_lod.ids.map((id) => json.nodes[id].name)).toEqual(['rocks_LOD1', 'rocks_LOD2']);
    expect(json.materials).toHaveLength(1);

    const stage = new THREE.Group().add(...levels[0].meshes.map((mesh) => mesh.clone()));
    const [expected, ...bounds] = [stage, ...nodes].map((node) => new THREE.Box3().setFromObject(node, true));
    expect(bounds[0].min.distanceTo(expected.min)).toBeLessThan(1e-3);
    expect(bounds[0].max.distanceTo(expected.max)).toBeLessThan(1e-3);
    bounds.slice(1).forEach((box) => expect(box.max.distanceTo(expected.max)).toBeLessThan(0.5));
  });

  it('can be a file each, and packed', async () => {
    const files = await write({ layout: 'apart' });
    expect(files.map(({ name }) => name)).toEqual(['rocks_LOD0.glb', 'rocks_LOD1.glb', 'rocks_LOD2.glb']);
    const { scene, json } = await parse(files[1]);
    expect(json.extensionsUsed ?? []).not.toContain('MSFT_lod');
    expect(trianglesOf(meshesIn(scene))).toBe(trianglesOf(levels[1].meshes));
    expect([...zipFiles(files).slice(0, 2)]).toEqual([0x50, 0x4b]);
  });

  it('bring collision shapes and keep rocks apart on demand', async () => {
    const [hulls] = await write({ collision: 'hulls', joined: false });
    const { scene } = await parse(hulls);
    const names = meshesIn(scene).map(({ name }) => name);
    expect(names.filter((name) => name.startsWith('UCX_rocks_LOD0_'))).toHaveLength(levels[2].meshes.length);
    expect(names).toContain('rocks_LOD0_00');
    const [mesh] = await write({ collision: 'mesh' });
    const body = (await parse(mesh)).scene.getObjectByName('rocks-colonly')!;
    expect(trianglesOf(meshesIn(body))).toBe(trianglesOf(levels[2].meshes));
  });
});
