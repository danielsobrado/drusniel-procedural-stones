import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { applyPresetToDraft } from '../src/app/PresetDraft';
import { createDefaultProject, normalizeProject } from '../src/app/ProjectState';
import { recipeFromProject } from '../src/app/ProjectRecipe';
import { CAVE_LOOK, CAVE_PLAN } from '../src/config/caveConfig';
import { LAB_CONFIG } from '../src/config/labConfig';
import { WALK_CONFIG } from '../src/config/walkConfig';
import { createRockRecipe, generateFormation, generateRockScene } from '../src/library/index';
import { STONE_PRESETS } from '../src/stones/presets';
import { exportCave } from '../src/cave/CaveExport';
import { CaveView } from '../src/cave/CaveView';
import { createRockMeshes } from '../src/library/three/rockObject';
import { CollisionWorld } from '../src/walk/CollisionWorld';
import { WalkerBody } from '../src/walk/WalkerBody';
import { caveControls } from '../src/world/cave/CaveFormation';
import { CaveFloor } from '../src/world/cave/CaveFloor';
import { offWay } from '../src/world/cave/CavePlan';
import { growCrystals } from '../src/world/cave/CaveCrystals';
import { trimmed } from '../src/world/cave/CaveSight';
import { hangDrips } from '../src/world/cave/CaveBodies';
import { CaveShape } from '../src/world/cave/CaveShape';
import { readBlobs } from './support/readBlobs';

const state = createDefaultProject();
applyPresetToDraft(state, STONE_PRESETS.find(({ id }) => id === 'azure-lake')!);
const controls = normalizeProject(state).formation;
const SEEDS = Array.from({ length: 24 }, (_, index) => index * 37 + 1);

function caveOf(seed: number) {
  const cave = new CaveShape(caveControls(controls), seed);
  return { cave, floor: new CaveFloor(cave), plan: cave.plan! };
}

/** Walls and ground as one solid. */
function worldOf(seed: number): CollisionWorld {
  const { cave, floor } = caveOf(seed);
  const [lining] = generateFormation('crystal-cave', seed, { ...controls, detail: 0.35, caveCrystals: 0, caveLamps: 0 }).pieces;
  const positions: number[] = [...lining.mesh.indices].flatMap((vertex) => [...lining.mesh.positions.slice(vertex * 3, vertex * 3 + 3)]);
  const [wide, pitch] = [cave.controls.width / 2 + 2, 0.4];
  const at = (x: number, z: number): number[] => [x, floor.height(x, z), z];
  for (let z = -cave.half; z < cave.half; z += pitch) {
    for (let x = -wide; x < wide; x += pitch) {
      positions.push(...at(x, z), ...at(x, z + pitch), ...at(x + pitch, z), ...at(x + pitch, z), ...at(x, z + pitch), ...at(x + pitch, z + pitch));
    }
  }
  return new CollisionWorld(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(positions, 3)));
}

describe('a cave laid out along a way', () => {
  it('leaves room for a walker from end to end, whatever the seed', () => {
    for (const seed of SEEDS) {
      const { cave, floor, plan } = caveOf(seed);
      for (let z = plan.from; z <= plan.to; z += 0.4) {
        const x = plan.way(z);
        for (const aside of [-0.35, 0, 0.35]) {
          const ground = floor.height(x + aside, z);
          for (const over of [0.35, 1, 1.8]) {
            expect(cave.ice(x + aside, ground + over, z), `seed ${seed} at ${z.toFixed(1)}, ${over} m up`).toBeGreaterThan(0.05);
          }
        }
        expect(Math.abs(floor.height(plan.way(z + 0.4), z + 0.4) - floor.height(x, z))).toBeLessThan(0.35);
      }
      for (const { x, z, radius } of floor.stones().filter((stone) => stone.radius > 0.25)) {
        expect(offWay(plan, x, 0, z)).toBeGreaterThan(radius * 0.5);
      }
    }
  });

  it.each([5, 57, 131])('lets the walker of the Lab through (seed %i)', (seed) => {
    const { floor, plan } = caveOf(seed);
    const { walk } = LAB_CONFIG;
    const body = new WalkerBody(worldOf(seed), {
      ...WALK_CONFIG.walker, gravity: walk.gravity.default, jumpHeight: walk.jumpHeight.default, stepHeight: walk.stepHeight.default, maxSlope: walk.maxSlope.default
    });
    const start = plan.to - 1;
    body.teleport(plan.way(start), floor.height(plan.way(start), start) + 0.3, start);
    for (let frame = 0; frame < 60 * 60 && body.feet.z > plan.from + 1; frame += 1) {
      const { x, z } = body.feet;
      const way = new THREE.Vector2(plan.way(z - 0.8) - x, -0.8).normalize();
      body.update(1 / 60, { x: way.x, z: way.y, run: false, jump: false });
    }
    expect(body.feet.z).toBeLessThan(plan.from + 1);
  });

  it('puts crystals and lamps beside the way, and lamps apart from each other', () => {
    for (const seed of SEEDS.slice(0, 6)) {
      const { floor, plan } = caveOf(seed);
      const { cave, view } = generateFormation('crystal-cave', seed, { ...controls, detail: 0.3 });
      const { all } = cave!.crystals!;
      for (const { at, along, length } of all.filter((crystal) => crystal.length > 0.6)) {
        const [x, y, z] = at.map((value, axis) => value + along[axis] * length);
        expect(offWay(plan, x, y - floor.height(x, z), z)).toBeGreaterThan(-0.01);
      }
      const lamps = all.filter(({ lamp }) => lamp !== undefined);
      const roots = lamps.filter((_, index) => index % CAVE_PLAN.lamps.shoots === 0).map(({ at }) => new THREE.Vector3(...at));
      expect(roots.length).toBeGreaterThan(2);
      roots.forEach((root, index) => roots.slice(index + 1).forEach((other) => expect(root.distanceTo(other)).toBeGreaterThan(CAVE_PLAN.lamps.spacing * 0.7)));
      expect(cave!.lamps.length).toBeGreaterThan(2);
      expect(view!.distance).toBe(CAVE_PLAN.view.ahead);
    }
  });

  it('crowds smaller crystals round the foot of every great one', () => {
    const { crystals } = generateRockScene(createRockRecipe('azure-lake'), { detail: 0.3 }).cave!;
    const crowds = crystals!.all.filter(({ length }) => length > 4).map((great) =>
      crystals!.all.filter(({ at, length }) => length < great.length * 0.4 && Math.hypot(...at.map((value, axis) => value - great.at[axis])) < great.length * 0.6).length);
    expect(crowds.length).toBeGreaterThan(5);
    expect(crowds.reduce((sum, count) => sum + count, 0) / crowds.length).toBeGreaterThan(10);
  });

  it('is written to a file with its walls, ground, crystals, lamps and a mesh to walk on', async () => {
    readBlobs();
    const scene = generateRockScene(createRockRecipe('azure-lake'), { detail: 0.3 });
    const view = new CaveView();
    view.show(scene.cave);
    view.setLook({ ...CAVE_LOOK, crystal: 'azure' }, 180, 20);
    const meshes = createRockMeshes(scene, new THREE.MeshStandardMaterial());
    const [lamps, lit] = await Promise.all([false, true].map(async (bright) => {
      const [file] = await exportCave([{ meshes, detail: 1, reach: 0 }], view, { name: 'cave', layout: 'together', collision: 'mesh', lit: bright });
      const bytes = new DataView(file.data.buffer, file.data.byteOffset);
      return JSON.parse(new TextDecoder().decode(file.data.subarray(20, 20 + bytes.getUint32(12, true)))) as { nodes: { name: string }[]; extensions?: { KHR_lights_punctual?: { lights: unknown[] } } };
    }));
    const names = lamps.nodes.map(({ name }) => name);
    for (const part of ['cave_ice', 'cave_ground', 'cave_water', 'cave_crystals', 'cave-colonly']) {
      expect(names).toContain(part);
    }
    expect(lamps.extensions!.KHR_lights_punctual!.lights.length).toBe(scene.cave!.lamps.length);
    expect(lit.extensions?.KHR_lights_punctual).toBeUndefined();
  });

  it('comes the same from the library', () => {
    const scene = generateRockScene(createRockRecipe('azure-lake'), { detail: 0.3 });
    expect(scene.composed).toBe(true);
    expect(scene.cave!.lamps.length).toBeGreaterThan(0);
    expect(scene.cave!.start).toBeDefined();
  });
});

describe('scenes under a mountainside', () => {
  it('bring it from the library, outside of their own parts and size', () => {
    const camp = createDefaultProject();
    applyPresetToDraft(camp, STONE_PRESETS.find(({ id }) => id === 'winter-camp')!);
    const recipe = recipeFromProject(normalizeProject({ ...camp, mode: 'cluster' }));
    const scene = generateRockScene(recipe, { detail: 0.4 });
    expect(scene.massif!.mesh.metrics.height).toBeGreaterThan(20);
    expect(scene.radius).toBeLessThan(scene.massif!.mesh.metrics.footprintRadius);
    expect(scene.composed).toBe(true);
    expect(generateRockScene({ ...recipe, ground: { ...recipe.ground, massif: 0 } }, { detail: 0.4 }).massif).toBeUndefined();
    expect(createRockRecipe('winter-camp').ground.massif).toBeGreaterThan(0);
  });
});

describe('sculpted caves', () => {
  it('add folds and hanging stone only where they are asked for', () => {
    const plain = { ...controls, detail: 0.35, caveCrystals: 0, caveLamps: 0, caveFolds: 0, caveDrips: 0 };
    const [bare, hung] = [plain, { ...plain, caveDrips: 1 }].map((wanted) => generateFormation('crystal-cave', 3, wanted).pieces);
    expect(hung.length).toBe(bare.length + 1);
    expect([...hung[0].mesh.positions]).toEqual([...bare[0].mesh.positions]);
    const [folded] = generateFormation('crystal-cave', 3, { ...plain, caveFolds: 1 }).pieces;
    expect(folded.mesh.positions.length).not.toBe(bare[0].mesh.positions.length);
  });

  it('keep hanging stone, stumps and the bank before the first view out of the way', () => {
    for (const seed of SEEDS.slice(0, 8)) {
      const { cave, floor, plan } = caveOf(seed);
      const ground = (x: number, z: number): number => floor.height(x, z);
      const spikes = hangDrips(cave, ground, []).flatMap(({ positions }) => [...positions]);
      for (let at = 0; at < spikes.length; at += 3) {
        const [x, y, z] = [0, 1, 2].map((axis) => spikes[at + axis]);
        expect(offWay(plan, x, y - ground(x, z), z), `seed ${seed}`).toBeGreaterThan(-0.05);
      }
      for (const { x, y, z, radius } of growCrystals(cave, ground).stones) {
        expect(offWay(plan, x, Math.max(0, y - ground(x, z)), z), `seed ${seed}`).toBeGreaterThan(-radius * 0.5);
      }
    }
  });

  it('show no crystal near the eye that floats into the first view', () => {
    for (const seed of SEEDS.slice(0, 8)) {
      const { cave, floor } = caveOf(seed);
      const { all, view } = growCrystals(cave, (x, z) => floor.height(x, z));
      expect(trimmed(all, view!).length).toBe(all.length);
    }
  });
});
