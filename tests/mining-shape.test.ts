import { beforeAll, describe, expect, it } from 'vitest';
import { generateStone, type StoneFormId } from '../src/library';
import { breakSolid, MATERIAL_CONFIG, type RockShard, type Solid, type Strike } from '../src/mining';
import { createRapierAnimator } from '../src/mining/physics';
import type { BreakAnimator, Obstacle } from '../src/mining';
import { middle, pieceShape, type PieceShape } from './pieceShape';

const FORMS: readonly StoneFormId[] = ['alpine-granite-block', 'boulder', 'block', 'crag-cleft', 'alpine-scree-block', 'carved-boulder'];
const SEEDS = [1, 7, 23];

function broken(archetype: StoneFormId, seed: number, material: string): { readonly shards: readonly RockShard[]; readonly strike: Strike } {
  const { mesh } = generateStone({ archetype, seed });
  const { height, footprintRadius } = mesh.metrics;
  const strike: Strike = { point: [footprintRadius * 0.7, height * 0.7, 0], direction: [-0.8, -0.6, 0], tool: 'pickaxe' };
  const solid: Solid = { mesh, material, seed, generation: 0 };
  return { shards: breakSolid(solid, { strike }), strike };
}

interface Target {
  /** Most pieces, as a share, that may be thinner than 0.35 of their length. */
  readonly thin: number;
  /** Most that may be flaps, with less than 0.45 of the volume that a cube has for its surface. */
  readonly flaps: number;
  /** Usual length of blade-sharp edges, in breadths of a piece, and usual share of pleated fresh surface. */
  readonly blades: number;
  readonly folds: number;
  /** Least share of its convex hull that the usual piece fills. */
  readonly solid: number;
}

const TARGETS: Readonly<Record<string, Target>> = {
  blocks: { thin: 0.06, flaps: 0.02, blades: 0.1, folds: 0.05, solid: 0.78 },
  crumble: { thin: 0.08, flaps: 0.02, blades: 0.12, folds: 0.08, solid: 0.78 },
  cubes: { thin: 0.1, flaps: 0.02, blades: 0.1, folds: 0.15, solid: 0.78 },
  slabs: { thin: 0.6, flaps: 0.05, blades: 0.35, folds: 0.35, solid: 0.72 },
  columns: { thin: 0.4, flaps: 0.05, blades: 0.35, folds: 1, solid: 0.78 },
  shards: { thin: 0.65, flaps: 0.05, blades: 0.2, folds: 0.05, solid: 0.76 },
  flakes: { thin: 0.75, flaps: 0.1, blades: 0.3, folds: 0.1, solid: 0.74 },
  plates: { thin: 1, flaps: 0.55, blades: 0.35, folds: 0.15, solid: 0.74 },
  bricks: { thin: 0.8, flaps: 0.03, blades: 0.1, folds: 0.05, solid: 0.8 }
};

describe('shape of the pieces', () => {
  it.each(Object.keys(TARGETS))('is what broken rock of its kind has: %s', (style) => {
    const materials = Object.entries(MATERIAL_CONFIG.materials).filter(([, { breaks }]) => breaks === style).map(([key]) => key);
    expect(materials.length).toBeGreaterThan(0);
    const { thin, flaps, blades, folds, solid } = TARGETS[style];
    const shapes: PieceShape[] = [];
    // Every rock meets some of the materials, and every material some of the rocks.
    FORMS.forEach((form, row) => SEEDS.forEach((seed, column) => {
      const { shards } = broken(form, seed, materials[(row * SEEDS.length + column) % materials.length]);
      const whole = shards.reduce((sum, { volume }) => sum + volume, 0);
      // Crumbs may look as they like.
      shapes.push(...shards.filter(({ volume }) => volume > whole * 0.015).map(pieceShape));
    }));
    const share = (bad: (shape: PieceShape) => boolean): number => shapes.filter(bad).length / shapes.length;
    expect(share(({ ratio }) => ratio < 0.35)).toBeLessThanOrEqual(thin);
    expect(share(({ compact }) => compact < 0.45)).toBeLessThanOrEqual(flaps);
    expect(middle(shapes.map((shape) => shape.blades))).toBeLessThanOrEqual(blades);
    expect(middle(shapes.map((shape) => shape.folds))).toBeLessThanOrEqual(folds);
    expect(middle(shapes.map((shape) => shape.solid))).toBeGreaterThanOrEqual(solid);
    // From crumbs to blocks many times as large.
    const volumes = shapes.map(({ volume }) => volume).sort((a, b) => a - b);
    expect(volumes[Math.floor(volumes.length * 0.9)] / volumes[Math.floor(volumes.length * 0.1)]).toBeGreaterThan(3);
  });
});

describe('a broken rock', () => {
  let rapier: BreakAnimator;
  beforeAll(async () => {
    rapier = await createRapierAnimator();
  });
  const ground: Obstacle = { id: 'ground', shape: { kind: 'field', columns: 24, rows: 24, size: [24, 24], heights: new Float32Array(625) } };

  it.each(['granite', 'limestone', 'sandstone', 'slate', 'obsidian'])('comes apart, lies still, and keeps its momentum within reason: %s', (material) => {
    for (const [form, seed] of [['alpine-granite-block', 3], ['boulder', 7], ['block', 1]] as const) {
      const { shards, strike } = broken(form, seed, material);
      const whole = shards.reduce((sum, { volume }) => sum + volume, 0);
      const breadth = Math.cbrt(whole);
      const running = rapier.begin({ shards, blow: { strike }, surroundings: [ground] });
      const places = (): (readonly number[])[] => shards.map(({ id }) => running.pose(id)!.position);
      let time = 0;
      const [paces, quiet]: [number[], number] = [[], 30];
      let last = places();
      while (time < 8 && !(running.settled && time > 0.2)) {
        running.step(1 / 60);
        time += 1 / 60;
        const next = places();
        paces.push(Math.max(...next.map((place, at) => Math.hypot(...place.map((value, axis) => value - last[at][axis])) * 60)));
        last = next;
      }
      expect(time).toBeLessThan(6);
      // It stops for good rather than creeping on.
      expect(Math.max(...paces.slice(-quiet))).toBeLessThan(0.4);
      const moved = shards.reduce((sum, { center, volume }, at) => sum + volume * Math.hypot(...last[at].map((value, axis) => value - center[axis])), 0) / whole / breadth;
      expect(moved).toBeGreaterThan(0.3);
      running.dispose();
    }
  });
});
