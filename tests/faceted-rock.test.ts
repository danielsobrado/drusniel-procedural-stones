import { describe, expect, it } from 'vitest';
import { FACETED_ROCK_CONFIG, FACETED_ROCK_IDS } from '../src/config/facetedRockConfig';
import { composeCollection, tierDetail } from '../src/stones/CollectionComposition';
import { generateFacetedRockMesh } from '../src/world/stones/faceted/FacetedRockMesh';
import {
  composeRock,
  NEUTRAL_FACETED_ROCK_CONTROLS,
  type FacetedRockControls
} from '../src/world/stones/faceted/FacetedRockShape';

const CRACKS = { count: 3, rings: 0.4, width: 0.014, depth: 1, length: 0.55, wander: 0.5, branches: 0.6, pits: 0.35 };
const CRACKED: FacetedRockControls = { ...NEUTRAL_FACETED_ROCK_CONTROLS, cracks: CRACKS };
/** One body without loose pieces. */
const BARE: FacetedRockControls = { ...NEUTRAL_FACETED_ROCK_CONTROLS, extraRubble: -8 };

function openEdges(indices: Uint16Array): number {
  const uses = new Map<string, number>();
  for (let index = 0; index < indices.length; index += 1) {
    const from = indices[index];
    const to = indices[index % 3 === 2 ? index - 2 : index + 1];
    const key = from < to ? `${from}:${to}` : `${to}:${from}`;
    uses.set(key, (uses.get(key) ?? 0) + 1);
  }
  return [...uses.values()].filter((count) => count !== 2).length;
}

describe('faceted rocks', () => {
  it('defines exactly the rocks the code names', () => {
    expect(Object.keys(FACETED_ROCK_CONFIG.rocks)).toEqual([...FACETED_ROCK_IDS]);
  });

  it.each(FACETED_ROCK_IDS)('generates a sound cracked %s', (id) => {
    const mesh = generateFacetedRockMesh(id, 5, { ...CRACKED, detail: 0.5 });
    expect(mesh.positions.every(Number.isFinite)).toBe(true);
    expect(mesh.metrics.vertexCount).toBeLessThan(65536);
    for (let offset = 0; offset < mesh.normals.length; offset += 3) {
      expect(Math.hypot(...mesh.normals.subarray(offset, offset + 3))).toBeCloseTo(1, 4);
    }
    for (const stream of [mesh.tones, mesh.wears, mesh.mosses, mesh.cavities]) {
      expect(stream).toHaveLength(mesh.metrics.vertexCount);
      expect(stream.every((value) => value >= 0 && value <= 1)).toBe(true);
    }
  });

  it('keeps a single body watertight after cracks are cut into it', () => {
    const plain = generateFacetedRockMesh('carved-monolith', 8, BARE);
    const cracked = generateFacetedRockMesh('carved-monolith', 8, { ...BARE, cracks: CRACKS });
    expect(openEdges(plain.indices)).toBe(0);
    expect(openEdges(cracked.indices)).toBe(0);
    expect(plain.cavities.some((value) => value === 1)).toBe(false);
    expect(cracked.cavities.some((value) => value === 1)).toBe(true);
  });

  it('is deterministic per seed and varies between seeds', () => {
    const fingerprint = (seed: number): number =>
      generateFacetedRockMesh('carved-boulder', seed, CRACKED).metrics.fingerprint;
    expect(fingerprint(4)).toBe(fingerprint(4));
    expect(fingerprint(4)).not.toBe(fingerprint(5));
  });

  it('spends fewer triangles at lower detail', () => {
    const count = (detail: number): number =>
      generateFacetedRockMesh('carved-boulder', 2, { ...CRACKED, detail }).metrics.triangleCount;
    expect(count(tierDetail(2))).toBeLessThan(count(1) * 0.7);
  });

  it('splits a body into the requested blocks', () => {
    const blocks = (extraBlocks: number): number =>
      composeRock('carved-boulder', 1, { ...BARE, extraBlocks }).masses.length;
    expect(blocks(0)).toBe(1);
    expect(blocks(4)).toBe(5);
  });

  it('breaks bundled prisms at heights of their own', () => {
    const { masses } = composeRock('carved-column', 2, { ...NEUTRAL_FACETED_ROCK_CONTROLS, extraRubble: -8 });
    const tops = masses.map(({ centre, size }) => centre[1] + size[1]);
    expect(new Set(tops.map((top) => top.toFixed(2))).size).toBeGreaterThan(masses.length * 0.7);
  });

  it('cuts a step without opening the surface', () => {
    const mesh = generateFacetedRockMesh('carved-pebble', 3, { ...CRACKED, extraSteps: 2 });
    expect(openEdges(mesh.indices)).toBe(0);
    expect(mesh.metrics.fingerprint).not.toBe(generateFacetedRockMesh('carved-pebble', 3, CRACKED).metrics.fingerprint);
  });
});

describe('collections', () => {
  it('stays within the family of its hero', () => {
    const settings = { seed: 3, budget: 12, radius: 6, aspect: 0.8, tiers: 3, tierRatio: 0.55, spacing: 0.3 };
    const { heroes, middle, small } = FACETED_ROCK_CONFIG.collection.families.split;
    const stones = composeCollection('carved-column', settings, () => 1);
    expect(stones[0].rock).toBe('carved-column');
    expect(stones.every(({ rock }) => [...heroes, ...middle, ...small].includes(rock))).toBe(true);
  });
});
