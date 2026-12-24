// @ts-expect-error The project has no types for Node.
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { LAB_CONFIG } from '../src/config/labConfig';
import { PIECE_CONFIG } from '../src/config/pieceConfig';
import { WALK_CONFIG } from '../src/config/walkConfig';
import { createRockCollision } from '../src/library/collision';
import { createRockRecipe } from '../src/library/presets';
import { normalizeRockRecipe } from '../src/library/RockRecipe';
import { generateRockScene, type RockScene } from '../src/library/rockScene';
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
function worldOf(scene: RockScene): CollisionWorld {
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
});
