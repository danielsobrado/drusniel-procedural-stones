import { describe, expect, it } from 'vitest';
import { DRESSING_CONFIG } from '../src/config/dressingConfig';
import { scatterFront } from '../src/dressing/FrontScatter';

const VIEW = { azimuth: 0, elevation: 0, distance: 30, target: [0, 0, 0], fov: 45 } as const;
const GROUND = { reach: 8, heightAt: () => 0, lightAt: () => 1, clearanceAt: () => 10 };

/** Places on the ground of everything in a list. */
const places = ({ roots }: { readonly roots: readonly number[] }): [number, number][] =>
  Array.from({ length: roots.length / 4 }, (_, index) => [roots[index * 4], roots[index * 4 + 2]]);

const count = (brush: ReadonlyMap<unknown, { readonly count: number }>): number => [...brush.values()].reduce((sum, list) => sum + list.count, 0);

describe('what frames a view', () => {
  it('stands before the eye, with trees at both edges and the middle left free', () => {
    const { trees, brush } = scatterFront(GROUND, { amount: 1, view: VIEW });
    const stems = places(trees);
    expect(stems.length).toBe(DRESSING_CONFIG.front.trees.length);
    expect(new Set(stems.map(([x]) => Math.sign(x))).size).toBe(2);
    for (const [x, z] of stems) {
      const edge = Math.tan((VIEW.fov / 2) * (Math.PI / 180)) * DRESSING_CONFIG.front.aspect * (VIEW.distance - z);
      expect(Math.abs(x) / edge).toBeGreaterThan(0.7);
    }
    expect(brush.size).toBe(DRESSING_CONFIG.front.scrub.shapes.length);
    expect([...brush.values()].flatMap(places).every(([, z]) => z < VIEW.distance && z > 0)).toBe(true);
  });

  it('keeps off rock and trails', () => {
    const { trees, brush } = scatterFront({ ...GROUND, clearanceAt: () => 0 }, { amount: 1, view: VIEW });
    expect(trees.count + count(brush)).toBe(0);
  });

  it('keeps out of tracks', () => {
    const all = scatterFront(GROUND, { amount: 1, view: VIEW });
    const some = scatterFront({ ...GROUND, pressedAt: (x) => (x > 0 ? 1 : 0) }, { amount: 1, view: VIEW });
    expect([...some.brush.values()].flatMap(places).every(([x]) => x <= 0)).toBe(true);
    expect(count(some.brush)).toBeGreaterThan(0);
    expect(count(some.brush)).toBeLessThan(count(all.brush));
  });
});
