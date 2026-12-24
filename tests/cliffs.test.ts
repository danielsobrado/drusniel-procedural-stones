import { beforeAll, describe, expect, it } from 'vitest';
import { FORMATION_CONFIG, isFormationId, type FormationId } from '../src/config/formationConfig';
import { MATERIAL_CONFIG } from '../src/config/materialConfig';
import { createRockRecipe } from '../src/library/presets';
import { biteFormation, FormationMine, formationSourceOf } from '../src/library/minedScene';
import { generateRockScene, type RockScene } from '../src/library/rockScene';
import { normalizeFormationDamage } from '../src/mining/cliffs/damage';
import { MinedFormation, type CliffPiece, type FormationDamage } from '../src/mining/cliffs/MinedFormation';
import type { Point, RockShard, Strike } from '../src/mining/MiningTypes';
import { strikeRock } from '../src/mining/strikeRock';
import type { StoneMeshData } from '../src/world/stones/StoneGeometry';

type Net = Pick<StoneMeshData, 'positions' | 'indices'>;

/** Volume under a mesh; what is missing at its foot is missing before and after. */
function volumeOf({ positions: p, indices }: Net): number {
  let volume = 0;
  for (let at = 0; at < indices.length; at += 3) {
    const [a, b, c] = [indices[at] * 3, indices[at + 1] * 3, indices[at + 2] * 3];
    volume += p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) - p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) + p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]);
  }
  return volume / 6;
}

/** Edges that do not have a triangle on both sides. */
function openEdges(nets: readonly Net[]): Set<string> {
  const edges = new Map<string, number>();
  for (const { positions, indices } of nets) {
    const name = (vertex: number): string => [0, 1, 2].map((axis) => Math.fround(positions[vertex * 3 + axis]).toFixed(5)).join();
    for (let at = 0; at < indices.length; at += 3) {
      const corners = [0, 1, 2].map((corner) => name(indices[at + corner]));
      corners.forEach((from, corner) => {
        const to = corners[(corner + 1) % 3];
        if (from !== to) {
          const [key, way] = from < to ? [`${from}|${to}`, 1] : [`${to}|${from}`, -1];
          edges.set(key, (edges.get(key) ?? 0) + way);
        }
      });
    }
  }
  return new Set([...edges].filter(([, count]) => count !== 0).map(([key]) => key));
}

function piecesOf(scene: RockScene): CliffPiece[] {
  return scene.parts.map(({ mesh, place, grid, worn, home, material }) => ({ mesh, place, grid, worn, home, grown: material?.solid }));
}

function mine(scene: RockScene, material: string): MinedFormation {
  return new MinedFormation(formationSourceOf(scene.recipe)!, material, piecesOf(scene));
}

/** Where a line towards the middle meets the rock that is left. */
function surfaceAt(distance: (x: number, y: number, z: number) => number, y: number, turn: number, from = 26, towards: readonly [number, number] = [0, 0]): Strike | undefined {
  const [dx, dz] = [Math.sin(turn), Math.cos(turn)];
  for (let far = from; far > -from; far -= 0.02) {
    if (distance(towards[0] + dx * far, y, towards[1] + dz * far) < 0) {
      return { point: [towards[0] + dx * far, y, towards[1] + dz * far], direction: [-dx, 0, -dz], tool: 'pickaxe' };
    }
  }
  return undefined;
}

const PITCH = 0.13;

/** Points of a fine lattice round a place that lie in rock. */
/** A fixed share of a cell, so that samples never line up with level beds. */
function scatter(index: number): number {
  const wave = Math.sin(index * 12.9898) * 43758.5453;
  return wave - Math.floor(wave);
}

function sampled(distance: (x: number, y: number, z: number) => number, [x, y, z]: Point): number {
  let count = 0;
  for (let index = 0; index < 34 ** 3; index += 1) {
    const [i, j, k] = [index % 34, Math.floor(index / 34) % 34, Math.floor(index / 1156)];
    const at = (cell: number, axis: number): number => (cell - 17 + scatter(index * 3 + axis)) * PITCH;
    count += distance(x + at(i, 0), y + at(j, 1), z + at(k, 2)) < 0 ? 1 : 0;
  }
  return count;
}

const sceneOf = (preset: string, detail = 0.6): RockScene => generateRockScene(createRockRecipe(preset, { source: { kind: 'procedural' } }), { detail });

function shardsAreSolid(shards: readonly RockShard[]): void {
  for (const shard of shards) {
    expect(openEdges([shard.mesh]).size, shard.id).toBe(0);
    expect(shard.volume).toBeGreaterThan(0);
    expect(volumeOf(shard.mesh)).toBeCloseTo(shard.volume, 3);
    expect(shard.mesh.positions.every(Number.isFinite)).toBe(true);
  }
}

describe('bites out of formations', () => {
  const cases = [
    ['spire-group', 'limestone', 0.2],
    ['spire-group', 'granite', 1.9],
    ['red-basin', 'sandstone', 0],
    ['canyon-wall', 'slate', 0.4],
    ['moorland-tor', 'granite', 0.7],
    ['glacier-field', 'ice', 0.3]
  ] as const;

  it.each(cases)('takes exact chunks out of %s as %s', (preset, material, turn) => {
    const scene = sceneOf(preset);
    const mined = mine(scene, material);
    const before = scene.parts.map(({ mesh }) => mesh.positions.slice());
    const open = scene.parts.map(({ mesh }) => openEdges([mesh]));
    let chunks = 0;
    for (const y of [1.3, 1.6, 1.1, 1.4]) {
      const strike = surfaceAt(mined.distance, y, turn);
      if (strike === undefined) {
        continue;
      }
      const count = sampled(mined.distance, strike.point);
      const { chunk, falls, change, refused } = mined.bite({ ...strike, tool: 'drill', force: 6 });
      expect(refused).toBeUndefined();
      if (chunk === undefined || chunk.shards.length === 0) {
        continue;
      }
      chunks += 1;
      expect(chunk.volume).toBeGreaterThan(0);
      expect(chunk.shards.reduce((sum, shard) => sum + shard.volume, 0)).toBeGreaterThan(chunk.volume * 0.97 - 0.002);
      shardsAreSolid(chunk.shards);
      expect(chunk.shards.every(({ fresh }) => fresh.some((value) => value === 1))).toBe(true);
      // Measured apart from any mesh: what the cliff has lost is what came out.
      if (falls.length === 0) {
        const lost = (count - sampled(mined.distance, strike.point)) * PITCH ** 3;
        expect(Math.abs(lost - chunk.volume)).toBeLessThan(chunk.volume * 0.08 + 0.02);
      }
      expect(change!.pieces.length).toBeGreaterThan(0);
    }
    expect(chunks).toBeGreaterThan(1);
    // Untouched vertices are the very same, and no seam has opened.
    scene.parts.forEach(({ mesh }, index) => expect(mesh.positions).toEqual(before[index]));
    const parts = mined.pieces(scene.parts);
    scene.parts.forEach((part, index) => {
      if (part.grid !== undefined) {
        const now = parts.filter(({ place, grid, role }) => place === part.place && grid === part.grid && role === part.role);
        const added = [...openEdges(now.map(({ mesh }) => mesh))].filter((edge) => !open[index].has(edge));
        // Bodies hide faces inside each other, whose rims move with a cut; alone they stay closed.
        expect(added.length).toBeLessThanOrEqual(open[index].size === 0 ? 0 : open[index].size * 1.5 + 40);
      }
    });
    const patches = parts.filter(({ fresh }) => fresh !== undefined);
    expect(patches.length).toBeGreaterThan(0);
    patches.forEach(({ mesh, fresh }) => fresh!.forEach((value, vertex) => value === 1 && expect(mesh.mosses[vertex]).toBeLessThan(0)));
  }, 120_000);

  it('gives the same cliff again from its damage', () => {
    const scene = sceneOf('spire-group');
    const run = (): { readonly damage: FormationDamage; readonly marks: string; readonly mined: MinedFormation } => {
      const mined = mine(scene, 'limestone');
      const marks: string[] = [];
      for (const [y, turn] of [[1.2, 0.1], [1.5, 0.2], [0.9, 0.3], [1.3, 2.2]]) {
        const strike = surfaceAt(mined.distance, y, turn);
        const result = strike && mined.bite(strike);
        marks.push(result?.chunk?.shards.map(({ mesh }) => mesh.metrics.fingerprint).join() ?? '');
      }
      return { damage: mined.damage, marks: marks.join(';'), mined };
    };
    const [first, second] = [run(), run()];
    expect(second.damage).toEqual(first.damage);
    expect(second.marks).toBe(first.marks);
    const saved = normalizeFormationDamage(JSON.parse(JSON.stringify(first.damage)))!;
    expect(saved).toEqual(first.damage);
    const again = mine(scene, saved.material);
    again.replay(saved);
    const prints = (mined: MinedFormation): unknown[] => mined.pieces(scene.parts).map(({ mesh }) => [mesh.metrics.fingerprint, mesh.indices.length]);
    expect(prints(again)).toEqual(prints(first.mined));
    expect(JSON.stringify(saved).length).toBeLessThan(4000);
  }, 60_000);

  it('goes through a recipe at every level of detail', () => {
    const recipe = createRockRecipe('spire-group');
    const scene = generateRockScene(recipe, { detail: 0.6 });
    const strike = surfaceAt(new FormationMine(scene).distance.bind(new FormationMine(scene)), 1.3, 0.1)!;
    const { damage, chunk } = biteFormation(scene, null, strike, { material: 'limestone' });
    expect(chunk!.volume).toBeGreaterThan(0.05);
    const [x, y, z] = strike.point.map((value, axis) => value + strike.direction[axis] * 0.2) as unknown as Point;
    for (const detail of [0.6, 0.25]) {
      const mined = generateRockScene({ ...recipe, mined: damage }, { detail });
      const patches = mined.parts.filter(({ fresh }) => fresh !== undefined);
      patches.forEach(({ surface, mesh }) => expect(surface.colors.length).toBe(mesh.positions.length));
      const near = patches.some(({ mesh: { positions } }) => positions.some((_, at) => at % 3 === 0 && Math.hypot(positions[at] - x, positions[at + 1] - y, positions[at + 2] - z) < 0.9));
      expect(near).toBe(true);
    }
    // Damage of another blow goes on where the last one ended.
    const next = biteFormation(scene, damage, { ...strike, point: [x, y, z] }, { material: 'limestone' });
    expect(next.damage.cuts.length).toBeGreaterThanOrEqual(damage.cuts.length);
  }, 60_000);

  it('takes the crystals off with the rock they stand on', () => {
    const scene = sceneOf('copper-outcrop', 0.4);
    const mined = mine(scene, 'limestone');
    const grown = scene.parts.flatMap(({ material }, index) => (material?.solid === true ? [index] : []));
    expect(grown.length).toBeGreaterThan(0);
    let gone = 0;
    for (let turn = 0; turn < 16; turn += 1) {
      const strike = surfaceAt(mined.distance, 0.8 + (turn % 4) * 0.4, turn * 0.55, 34);
      const change = strike && mined.bite(strike).change;
      for (const { piece, patch, gone: off } of change?.pieces ?? []) {
        gone += off?.length ?? 0;
        // Crystals are no rock, so nothing is cut into them.
        expect(grown.includes(piece) && patch !== undefined).toBe(false);
      }
    }
    expect(gone).toBeGreaterThan(0);
    expect(mined.pieces(scene.parts).filter(({ fresh }) => fresh !== undefined).every(({ material }) => material?.key === 'copper' && !material.solid)).toBe(true);
  }, 120_000);

  it('breaks its pieces further like any other rock', () => {
    const mined = mine(sceneOf('spire-group'), 'limestone');
    const { chunk } = mined.bite(surfaceAt(mined.distance, 1.3, 0.1)!);
    const largest = [...chunk!.shards].sort((a, b) => b.volume - a.volume)[0];
    const [x, y, z] = largest.mesh.positions;
    let result = strikeRock(largest, { work: 0, marks: [] }, { point: [x, y, z], direction: [0, -1, 0], tool: 'hammer' });
    for (let blow = 0; blow < 20 && result.shards === undefined; blow += 1) {
      result = strikeRock(largest, result.damage, { point: [x, y, z], direction: [0, -1, 0], tool: 'hammer' });
    }
    expect(result.shards!.length).toBeGreaterThan(1);
  }, 60_000);

  it('glances off with tools that are too weak, and works up to a chunk with small ones', () => {
    const scene = sceneOf('spire-group');
    const hard = mine(scene, 'skyIron');
    const strike = surfaceAt(hard.distance, 1.3, 0.1)!;
    expect(hard.bite(strike).refused).toBe('weak');
    const soft = mine(scene, 'granite');
    const first = soft.bite({ ...strike, tool: 'drill' });
    expect(first.chunk).toBeUndefined();
    expect(first.strain).toBeGreaterThan(0);
    let blows = 2;
    while (blows < 12 && soft.bite({ ...strike, tool: 'drill' }).chunk === undefined) {
      blows += 1;
    }
    expect(blows).toBeGreaterThan(1);
    expect(blows).toBeLessThan(12);
  }, 60_000);
});

describe('support', () => {
  const ids = Object.keys(FORMATION_CONFIG.kinds).filter((id): id is FormationId => isFormationId(id));

  it.each(ids)('leaves an untouched %s standing', (id) => {
    const scene = generateRockScene(createRockRecipe('hero-cliff', { archetype: id, formation: FORMATION_CONFIG.kinds[id].defaults }), { detail: 0.2 });
    const mined = mine(scene, 'chalk');
    expect(mined.unsettled()).toBeUndefined();
  }, 60_000);

  interface Foot {
    readonly cells: readonly (readonly [number, number])[];
    readonly height: number;
  }

  /** Slender stems at a height, with the height of the rock over them, thinnest first. */
  function feet(mined: MinedFormation, level: number, half = 15): Foot[] {
    const step = 0.4;
    const count = Math.round((half * 2) / step);
    const solid = Array.from({ length: count * count }, (_, at) => mined.distance((at % count) * step - half, level, Math.floor(at / count) * step - half) < 0);
    const seen = new Set<number>();
    const found: Foot[] = [];
    solid.forEach((value, start) => {
      if (!value || seen.has(start)) {
        return;
      }
      const cells = [start];
      seen.add(start);
      for (const at of cells) {
        for (const next of [at - 1, at + 1, at - count, at + count]) {
          if (solid[next] && !seen.has(next)) {
            seen.add(next);
            cells.push(next);
          }
        }
      }
      const spots = cells.map((at) => [(at % count) * step - half, Math.floor(at / count) * step - half] as const);
      let height = level;
      while (spots.some(([x, z]) => mined.distance(x, height + 0.5, z) < 0)) {
        height += 0.5;
      }
      found.push({ cells: spots, height });
    });
    return found.sort((p, q) => p.cells.length - q.cells.length);
  }

  /** Cut a foot away from one side until something falls. */
  function undercut(mined: MinedFormation, { cells }: Foot, level: number, most = 60): { readonly blows: number; readonly fallen: RockShard[] } {
    for (let blows = 1; blows <= most; blows += 1) {
      const left = cells.filter(([x, z]) => mined.distance(x, level, z) < -0.05).sort((p, q) => q[1] - p[1] || p[0] - q[0]);
      if (left.length === 0) {
        break;
      }
      const [x, z] = left[0];
      const strike = surfaceAt(mined.distance, level, 0, 1.2, [x, z])!;
      const { falls } = mined.bite({ ...strike, force: 1.5 });
      if (falls.length > 0) {
        return { blows, fallen: falls.flatMap(({ shards }) => shards) };
      }
    }
    return { blows: most, fallen: [] };
  }

  const stand = (preset: string, material: string): MinedFormation => mine(sceneOf(preset, 0.4), material);

  it('brings down a pillar that is cut at its foot, to the side it was cut from', () => {
    const mined = stand('desert-pillars', 'sandstone');
    const foot = feet(mined, 1.4).find(({ cells, height }) => cells.length > 8 && height > 5)!;
    const { blows, fallen } = undercut(mined, foot, 1.4);
    expect(blows).toBeGreaterThan(1);
    expect(fallen.length).toBeGreaterThan(1);
    shardsAreSolid(fallen);
    // What comes down is all there was above, and leans over the cut.
    const top = Math.max(...fallen.map(({ center }) => center[1]));
    expect(top).toBeGreaterThan(foot.height * 0.6);
    for (const [x, z] of foot.cells) {
      expect(mined.distance(x, foot.height - 0.7, z)).toBeGreaterThan(-0.05);
    }
    const mass = fallen.reduce((sum, shard) => sum + shard.mass, 0);
    const middle = fallen.reduce((sum, shard) => sum + shard.center[2] * shard.mass, 0) / mass;
    const rest = foot.cells.filter(([x, z]) => mined.distance(x, 1.4, z) < 0);
    if (rest.length > 0) {
      expect(middle).toBeGreaterThan(rest.reduce((sum, [, z]) => sum + z, 0) / rest.length);
    }
  }, 120_000);

  it('brings down an arch that has lost a leg', () => {
    const mined = stand('wind-arches', 'sandstone');
    const legs = feet(mined, 1.4).filter(({ cells, height }) => cells.length > 6 && height > 4);
    let fallen: readonly RockShard[] = [];
    for (const leg of legs.slice(0, 2)) {
      fallen = [...fallen, ...undercut(mined, leg, 1.4, 70).fallen];
    }
    expect(fallen.length).toBeGreaterThan(1);
    shardsAreSolid(fallen);
  }, 180_000);

  it('drops an overhang whose root is cut', () => {
    const mined = stand('mushroom-rocks', 'sandstone');
    const stems = feet(mined, 1.6).filter(({ cells, height }) => cells.length > 4 && height > 3.5);
    const fallen = stems.slice(0, 3).flatMap((stem) => undercut(mined, stem, 1.6).fallen);
    expect(fallen.length).toBeGreaterThan(0);
  }, 120_000);
});

describe('trails and homes', () => {
  let scene: RockScene;
  let mined: MinedFormation;
  let spot: Point;

  beforeAll(() => {
    scene = sceneOf('canyon-hamlet', 0.4);
    mined = mine(scene, 'sandstone');
    // A trodden spot that lies on the formation itself.
    const [trail] = scene.trails!.trails;
    const high = trail.points.filter(({ x, y, z }) => y > 1.5 && mined.distance(x, y - 0.5, z) < 0);
    const { x, y, z } = high[high.length >> 1];
    let level = y + 1;
    while (mined.distance(x, level, z) > 0) {
      level -= 0.02;
    }
    spot = [x, level, z];
  }, 120_000);

  it('are protected unless the host lets go of them', () => {
    const strike: Strike = { point: spot, direction: [0, -1, 0], tool: 'hammer' };
    expect(mined.bite(strike).refused).toBe('trail');
    expect(mined.damage.cuts).toHaveLength(0);
    const free = mined.bite(strike, true);
    expect(free.refused).toBeUndefined();
    expect(free.chunk!.volume).toBeGreaterThan(0);
    expect(mined.brokenTrails()).toEqual([0]);
  }, 60_000);

  it('keep their ground when rock beside them is mined', () => {
    const own = mine(scene, 'sandstone');
    const { x, z } = scene.trails!.homes[0];
    for (let turn = 0; turn < 6; turn += 1) {
      const strike = surfaceAt(own.distance, 1, turn, 10, [x, z]);
      strike && own.bite(strike);
    }
    expect(own.brokenTrails()).toEqual([]);
  }, 60_000);
});

it('knows every material it can be mined as', () => {
  expect(Object.keys(MATERIAL_CONFIG.materials).length).toBeGreaterThan(20);
  expect(normalizeFormationDamage({ material: 'nothing', cuts: [] })).toBeNull();
  expect(normalizeFormationDamage({ material: 'granite', cuts: [{ kind: 'bite', point: [0, 1] }] })).toBeNull();
});
