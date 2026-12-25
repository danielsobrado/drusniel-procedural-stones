// @ts-expect-error The project has no types for Node.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { applyPresetToDraft } from '../src/app/PresetDraft';
import { createDefaultProject } from '../src/app/ProjectState';
import { LAB_CONFIG } from '../src/config/labConfig';
import { PIECE_CONFIG } from '../src/config/pieceConfig';
import { WALK_CONFIG } from '../src/config/walkConfig';
import { exportLevels } from '../src/export/LevelExport';
import { createRockCollision } from '../src/library/collision';
import { createRockRecipe } from '../src/library/presets';
import { normalizeRockRecipe } from '../src/library/RockRecipe';
import { generateRockLevels, generateRockScene, type RockScene } from '../src/library/rockScene';
import { createRockMeshes } from '../src/library/three/rockObject';
import { geometryKey } from '../src/preview/previewKey';
import { meshHome, planHome } from '../src/settlement/homes';
import { Stroller } from '../src/settlement/stroll';
import { STONE_PRESETS } from '../src/stones/presets';
import { decodePiece, type PieceSet } from '../src/world/stones/pieces/PieceGeometry';
import { piecesNeeded } from '../src/stones/RockSource';
import { CollisionWorld } from '../src/walk/CollisionWorld';
import { CoursePilot } from '../src/walk/CoursePilot';
import { trailCourse } from '../src/walk/TrailWalk';
import { WalkerBody, type WalkerSettings } from '../src/walk/WalkerBody';
import type { Trail } from '../src/world/stones/trails/TrailPlan';

const FRAME = 1 / 60;
const FLOOR = 160;
const settings: WalkerSettings = {
  ...WALK_CONFIG.walker,
  gravity: LAB_CONFIG.walk.gravity.default,
  jumpHeight: LAB_CONFIG.walk.jumpHeight.default,
  stepHeight: LAB_CONFIG.walk.stepHeight.default,
  maxSlope: LAB_CONFIG.walk.maxSlope.default
};

interface Case {
  readonly preset: string;
  readonly seed?: number;
  readonly size?: number;
  readonly pieces?: boolean;
}

/** The scene's own triangles on a level floor. */
function worldOf(scene: Pick<RockScene, 'parts'>): CollisionWorld {
  const { positions, indices } = createRockCollision(scene);
  const corners = [-FLOOR, 0, -FLOOR, FLOOR, 0, -FLOOR, -FLOOR, 0, FLOOR, FLOOR, 0, FLOOR];
  const first = positions.length / 3;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(Float32Array.from([...positions, ...corners]), 3));
  geometry.setIndex([...indices, first, first + 2, first + 1, first + 1, first + 2, first + 3]);
  return new CollisionWorld(geometry);
}

/** Let the pilot walk a trail; it may not jump, because feet have to do. */
function walk(world: CollisionWorld, trail: Trail): CoursePilot['results'] {
  const pilot = new CoursePilot(new WalkerBody(world, { ...settings, jumpHeight: 0 }), world, trailCourse(trail));
  while (!pilot.finished) {
    pilot.update(FRAME);
  }
  return pilot.results;
}

function sceneOf({ preset, seed, size = 1, pieces = false }: Case, homes = 3): RockScene {
  const base = createRockRecipe(preset);
  const recipe = normalizeRockRecipe({
    ...base,
    seed: seed ?? base.seed,
    scene: { size },
    source: { ...base.source, kind: pieces ? 'pieces' : 'procedural' },
    formation: { ...base.formation, detail: base.formation.detail * 0.6 },
    paths: { count: 2, homes }
  });
  return generateRockScene(recipe, { pieces: pieces ? loadPieces(piecesNeeded(recipe.source)) : undefined, detail: pieces ? 0.5 : 1 });
}

function loadPieces(keys: readonly string[]): PieceSet {
  return Object.fromEntries(
    keys.map((key) => {
      const bytes: Uint8Array = readFileSync(`public/models/pieces/${PIECE_CONFIG.pieces[key].file}.glb`);
      return [key, decodePiece(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer)];
    })
  );
}

const CASES: readonly Case[] = [
  { preset: 'hero-cliff' },
  { preset: 'hero-cliff', seed: 21, size: 1.6 },
  { preset: 'mossy-ledges', size: 2 },
  { preset: 'basalt-columns' },
  { preset: 'canyon-wall', size: 1.7 },
  { preset: 'canyon-wall', seed: 9 },
  { preset: 'red-basin', size: 2 },
  { preset: 'snow-pass', size: 1.8 },
  { preset: 'high-country', size: 1.5 },
  { preset: 'frozen-shore', seed: 12, size: 2 },
  { preset: 'amber-valley', size: 2 },
  { preset: 'red-basin', size: 1.3, pieces: true }
];

describe('trails', () => {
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

  it.each(CASES)('can be walked from start to viewpoint: %o', (example) => {
    const scene = sceneOf(example);
    const trails = scene.trails?.trails ?? [];
    expect(trails.length).toBeGreaterThan(0);
    const world = worldOf(scene);
    for (const trail of trails) {
      const legs = walk(world, trail);
      expect(legs.length).toBeGreaterThan(3);
      const stuck = legs.filter(({ passed }) => !passed).map(({ platform }) => `${platform.label} at ${platform.x.toFixed(1)}, ${platform.top.toFixed(1)}, ${platform.z.toFixed(1)}`);
      expect(stuck).toEqual([]);
      expect(Math.max(...legs.map(({ steepest }) => steepest))).toBeLessThanOrEqual(settings.maxSlope);
    }
  });

  it('come from the seed alone, whatever the mesh density', () => {
    const recipe = createRockRecipe('canyon-hamlet', { formation: { detail: 0.2 } });
    const [near, far] = generateRockLevels(recipe, [1, 0.5]);
    expect(near.trails?.trails).toHaveLength(recipe.paths.count);
    expect(far.trails).toEqual(near.trails);
    expect(generateRockScene(recipe).trails).toEqual(near.trails);
    expect(generateRockScene({ ...recipe, seed: recipe.seed + 1 }).trails).not.toEqual(near.trails);
  });

  it('follow their settings', () => {
    const steepestOf = ({ points }: Trail): number =>
      Math.max(...points.slice(1).map((point, at) => {
        const before = points[at];
        return (Math.atan2(point.y - before.y, Math.hypot(point.x - before.x, point.z - before.z)) * 180) / Math.PI;
      }));
    const build = (paths: object): RockScene =>
      generateRockScene(createRockRecipe('hero-cliff', { formation: { detail: 0.15 }, scene: { size: 1.5 }, paths: { count: 1, ...paths } }));
    const [gentle] = build({ grade: 10 }).trails!.trails;
    expect(steepestOf(gentle)).toBeLessThanOrEqual(10.5);
    const heightAt = (climb: number): number => build({ climb }).trails!.trails[0].viewpoint[1];
    expect(heightAt(0.15)).toBeLessThan(heightAt(0.6));
    expect(build({ rests: 3 }).trails!.trails[0].rests).toHaveLength(3);
    const widthOf = (width: number): number => {
      const { points } = build({ width }).trails!.trails[0];
      return points.reduce((sum, { half }) => sum + half, 0) / points.length;
    };
    expect(widthOf(2.8)).toBeGreaterThan(widthOf(1));
  });

  it('leave a formation alone while there are none', () => {
    const plain = createRockRecipe('mossy-ledges', { formation: { detail: 0.4 } });
    expect(plain.paths.count).toBe(0);
    const prints = (recipe: object): number[] => generateRockScene(recipe).parts.map(({ mesh }) => mesh.metrics.fingerprint);
    const before = prints(plain);
    expect(prints({ ...plain, paths: { ...plain.paths, homes: 6, width: 3, villagers: 9 } })).toEqual(before);
    expect(prints({ ...plain, paths: undefined })).toEqual(before);
    expect(generateRockScene(plain).trails).toBeUndefined();
  });

  it.each(['canyon-hamlet', 'mountain-hamlet', 'valley-hamlet'])('gives %s homes on firm, open ground', (preset) => {
    const scene = generateRockScene(createRockRecipe(preset, { formation: { detail: 0.4 } }));
    const { trails, homes } = scene.trails!;
    expect(homes).toHaveLength(createRockRecipe(preset).paths.homes);
    const ground = { parts: scene.parts.filter(({ home }) => home === undefined) };
    const world = worldOf(ground);
    for (const { x, y, z, yaw, size, wide, deep } of homes) {
      for (const [along, out] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, 0]]) {
        const [px, pz] = [(along * wide * size) / 2, (out * deep * size) / 2];
        const spot = [x + px * Math.cos(yaw) + pz * Math.sin(yaw), z + pz * Math.cos(yaw) - px * Math.sin(yaw)] as const;
        // Nothing hangs into the home, and its foot is covered on every side.
        const floor = y + 2 - world.drop(spot[0], y + 2, spot[1]);
        expect(Math.abs(floor - y)).toBeLessThan(0.45);
      }
      for (const { points } of trails) {
        const nearest = Math.min(...points.map((point) => Math.hypot(point.x - x, point.z - z) - point.half));
        expect(nearest).toBeGreaterThan(deep * size * 0.5);
      }
    }
  });

  it('carry people from place to place without leaving the ground they walk on', () => {
    const { trails } = generateRockScene(createRockRecipe('valley-hamlet', { formation: { detail: 0.1 } }));
    const strollers = [0, 1, 2, 3].map((index) => [new Stroller(trails!, index, 5), new Stroller(trails!, index, 5)] as const);
    const heights = trails!.trails.flatMap(({ points }) => points.map(({ y }) => y));
    let travelled = 0;
    for (let step = 0; step < 120 * 20; step += 1) {
      for (const [stroller, twin] of strollers) {
        const { x, y, z } = stroller.pose;
        stroller.advance(0.05);
        twin.advance(0.05);
        const moved = Math.hypot(stroller.pose.x - x, stroller.pose.z - z);
        expect(moved).toBeLessThan(0.2);
        expect(Math.abs(stroller.pose.y - y)).toBeLessThan(0.15);
        expect(stroller.pose.y).toBeGreaterThanOrEqual(Math.min(...heights) - 0.01);
        travelled += moved;
      }
    }
    strollers.forEach(([stroller, twin]) => expect(twin.pose).toEqual(stroller.pose));
    expect(travelled).toBeGreaterThan(60);
  });

  it('are named places in an exported model', async () => {
    const recipe = createRockRecipe('valley-hamlet', { formation: { detail: 0.1 }, paths: { homes: 2 } });
    const scene = generateRockScene(recipe);
    const meshes = createRockMeshes(scene, new THREE.MeshStandardMaterial());
    const [{ data }] = await exportLevels([{ detail: 1, reach: 0, meshes }], {
      name: 'hamlet', layout: 'together', collision: 'none', joined: true, places: scene.trails
    });
    const { parser } = await new GLTFLoader().parseAsync(data.buffer, '');
    const { nodes } = parser.json as { nodes: { name: string; extras?: Record<string, unknown> }[] };
    const names = nodes.map(({ name }) => name);
    expect(names).toEqual(expect.arrayContaining(['trail_0_start', 'trail_0_rest_0', 'trail_0_viewpoint', 'home_0', 'home_1']));
    expect(nodes.find(({ name }) => name === 'home_0')?.extras).toMatchObject({ style: 'valley' });
    expect(nodes.find(({ name }) => name === 'trail_0_start')?.extras?.points).toHaveLength(scene.trails!.trails[0].points.length);
  });

  it('do not rebuild rock for lights and people', () => {
    const state = createDefaultProject();
    applyPresetToDraft(state, STONE_PRESETS.find(({ id }) => id === 'canyon-hamlet')!);
    const key = geometryKey(state, 1);
    state.paths.lights = 0.1;
    state.paths.villagers = 1;
    expect(geometryKey(state, 1)).toBe(key);
    state.paths.homes = 1;
    expect(geometryKey(state, 1)).not.toBe(key);
  });
});

describe('a home in the thaw', () => {
  const site = { x: 0, y: 0, z: 0, yaw: 0, radius: 3.3, trail: 0, point: 0 } as Parameters<typeof planHome>[0];
  const roofOf = (thaw: number): { readonly triangles: number; readonly snowy: number } => {
    const { indices, snowy } = meshHome(planHome(site, 0, 'snow', 3, { snowed: 0.9, thaw }), 1);
    return { triangles: indices.length / 3, snowy: snowy.reduce((sum, share) => sum + share, 0) };
  };

  it('is left as it was without one', () => {
    expect(roofOf(0)).toEqual(((): ReturnType<typeof roofOf> => {
      const { indices, snowy } = meshHome(planHome(site, 0, 'snow', 3, { snowed: 0.9 }), 1);
      return { triangles: indices.length / 3, snowy: snowy.reduce((sum, share) => sum + share, 0) };
    })());
  });

  it('gets slabs, laths and icicles, and stays light', () => {
    const [before, after] = [roofOf(0), roofOf(0.7)];
    expect(after.triangles).toBeGreaterThan(before.triangles);
    expect(after.triangles).toBeLessThan(before.triangles * 2.5);
    expect(after.snowy).toBeGreaterThan(0);
  });
});
