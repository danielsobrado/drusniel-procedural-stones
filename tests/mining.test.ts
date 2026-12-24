// @ts-expect-error The app has no Node types; tests run in Node.
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { createDefaultStoneAssetRecipe, createRockRecipe, decodePiece, generateRockScene, generateStone, type PieceSet, type StoneFormId, type StoneMeshData } from '../src/library';
import { RockBuilder } from '../src/library/three';
import { PIECE_CONFIG } from '../src/config/pieceConfig';
import { answerBreak, previewBreak } from '../src/mining/breakJob';
import { MATERIAL_CONFIG, breakSolid, buildShardSurface, crackField, meshInPlace, NO_DAMAGE, strikeRock, workToBreak, yieldOf, type RockDamage, type RockShard, type Solid, type Strike } from '../src/mining';
import { Rubble } from '../src/mining/Rubble';
import { fillOutline } from '../src/mining/Triangulation';
import { applySculptOffsets, prepareSculptMesh } from '../src/sculpt/SculptMesh';

const MATERIALS = Object.keys(MATERIAL_CONFIG.materials);

function rock(archetype: StoneFormId, seed: number, material = 'granite'): Solid {
  return { mesh: generateStone({ archetype, seed }).mesh, material, seed, generation: 0 };
}

function blow({ mesh }: Solid, tool = 'pickaxe'): Strike {
  const { height, footprintRadius } = mesh.metrics;
  return { point: [footprintRadius * 0.7, height * 0.7, 0], direction: [-0.8, -0.6, 0], tool };
}

function volumeOf({ positions: p, indices }: StoneMeshData): number {
  let volume = 0;
  for (let at = 0; at < indices.length; at += 3) {
    const [a, b, c] = [indices[at] * 3, indices[at + 1] * 3, indices[at + 2] * 3];
    volume +=
      p[a] * (p[b + 1] * p[c + 2] - p[b + 2] * p[c + 1]) -
      p[a + 1] * (p[b] * p[c + 2] - p[b + 2] * p[c]) +
      p[a + 2] * (p[b] * p[c + 1] - p[b + 1] * p[c]);
  }
  return volume / 6;
}

/** Edges that are not run once each way by the triangles around them. */
function openEdges({ positions, indices }: StoneMeshData): number {
  const names = new Map<string, number>();
  const points = Array.from({ length: positions.length / 3 }, (_, vertex) => {
    const key = positions.slice(vertex * 3, vertex * 3 + 3).join();
    names.set(key, names.get(key) ?? names.size);
    return names.get(key)!;
  });
  const edges = new Map<number, number>();
  for (let at = 0; at < indices.length; at += 3) {
    for (let corner = 0; corner < 3; corner += 1) {
      const [a, b] = [points[indices[at + corner]], points[indices[at + ((corner + 1) % 3)]]];
      const key = Math.min(a, b) * names.size + Math.max(a, b);
      edges.set(key, (edges.get(key) ?? 0) + Math.sign(b - a));
    }
  }
  return [...edges.values()].filter((sum) => sum !== 0).length;
}

function expectSound(shards: readonly RockShard[], volume: number, tolerance = 0.02): void {
  expect(shards.length).toBeGreaterThan(1);
  expect(Math.abs(shards.reduce((sum, shard) => sum + shard.volume, 0) / volume - 1)).toBeLessThan(tolerance);
  shards.forEach((shard, index) => {
    const { mesh, fresh, hull, touching, center } = shard;
    expect(openEdges(mesh)).toBe(0);
    expect(shard.volume).toBeGreaterThan(0);
    expect(Math.abs(volumeOf(mesh) / shard.volume - 1)).toBeLessThan(0.01);
    expect(mesh.metrics.triangleCount).toBeGreaterThan(3);
    for (const stream of [mesh.positions, mesh.normals, mesh.tones, mesh.wears, mesh.cavities, mesh.minerals, hull, center]) {
      expect([...stream].every(Number.isFinite)).toBe(true);
    }
    expect(fresh.length).toBe(mesh.metrics.vertexCount);
    expect(hull.length).toBeGreaterThanOrEqual(12);
    expect(touching).not.toContain(index);
    touching.forEach((other) => expect(shards[other].touching).toContain(index));
  });
}

const prints = (shards: readonly RockShard[]): number[] => shards.map(({ mesh }) => mesh.metrics.fingerprint);

describe('filling outlines', () => {
  it('fills a face with a hole and refuses one that crosses itself', () => {
    const [xs, ys] = [[0, 4, 4, 0, 1, 1, 3, 3], [0, 0, 4, 4, 1, 3, 3, 1]];
    const filling = fillOutline(xs, ys, [0, 1, 1, 2, 2, 3, 3, 0, 4, 5, 5, 6, 6, 7, 7, 4])!;
    let area = 0;
    for (let at = 0; at < filling.length; at += 3) {
      const [a, b, c] = filling.slice(at, at + 3);
      area += ((xs[b] - xs[a]) * (ys[c] - ys[a]) - (ys[b] - ys[a]) * (xs[c] - xs[a])) / 2;
    }
    expect(area).toBeCloseTo(12);
    expect(fillOutline([0, 1, 0, 1], [0, 1, 1, 0], [0, 1, 1, 2, 2, 3, 3, 0])).toBeUndefined();
  });

  it('refuses points at one place instead of going round for ever', () => {
    expect(fillOutline([0, 4, 4, 0, 4], [0, 0, 4, 4, 0], [0, 1, 1, 2, 2, 3, 3, 0])).toBeUndefined();
  });
});

describe('breaking', () => {
  const forms: readonly StoneFormId[] = ['pebble', 'boulder', 'slab', 'block', 'shard', 'outcrop', 'alpine-granite-block', 'crag-cleft', 'sandstone-strata-block', 'carved-boulder', 'carved-slab', 'carved-pebble'];
  it.each(forms)('fills %s exactly', (form) => {
    for (const seed of [1, 7, 23]) {
      MATERIALS.forEach((material) => {
        const solid = rock(form, seed, material);
        expectSound(breakSolid(solid, { strike: blow(solid) }), volumeOf(solid.mesh), 0.0005);
      });
    }
  });

  // Built to stand on the ground or against each other, these are open.
  it.each(['carved-monolith', 'carved-tooth', 'carved-pile', 'carved-terrace', 'carved-block', 'carved-column', 'mossy-ledges', 'stepped-blocks'] as const)(
    'closes %s before it breaks',
    (form) => {
      for (const seed of [1, 7]) {
        const solid = rock(form, seed, 'limestone');
        const shards = breakSolid(solid, { strike: blow(solid) });
        const closed = new Rubble(solid.mesh).whole().reduce((sum, { volume }) => sum + volume, 0);
        expectSound(shards, closed, 0.001);
      }
    }
  );

  it.each(Object.keys(MATERIAL_CONFIG.styles))('knows the style %s', (breaks) => {
    const materials = MATERIAL_CONFIG.materials as Record<string, (typeof MATERIAL_CONFIG.materials)[string]>;
    materials.trial = { ...materials.granite, breaks };
    try {
      for (const seed of [2, 5]) {
        const solid = rock('alpine-scree-block', seed, 'trial');
        expectSound(breakSolid(solid, { strike: blow(solid) }), volumeOf(solid.mesh), 0.0005);
      }
    } finally {
      delete materials.trial;
    }
  });

  it('gives the same pieces for the same blow, and others for another seed', () => {
    const solid = rock('alpine-granite-block', 3);
    const again = rock('alpine-granite-block', 3);
    const first = breakSolid(solid, { strike: blow(solid) });
    expect(prints(breakSolid(again, { strike: blow(again) }))).toEqual(prints(first));
    expect(prints(breakSolid({ ...again, mesh: { ...again.mesh }, seed: 4 }, { strike: blow(again) }))).not.toEqual(prints(first));
  });

  it('leaves unequal pieces that lie against each other', () => {
    const solid = rock('alpine-granite-block', 3);
    const shards = breakSolid(solid, { strike: blow(solid) });
    const volumes = shards.map(({ volume }) => volume).sort((a, b) => a - b);
    expect(volumes[volumes.length - 1] / volumes[Math.floor(volumes.length / 2)]).toBeGreaterThan(1.8);
    const places = shards.map((shard) => {
      const { positions } = meshInPlace(shard);
      return new Set(Array.from({ length: positions.length / 3 }, (_, at) => [0, 1, 2].map((axis) => Math.round(positions[at * 3 + axis] * 1e4)).join()));
    });
    shards.forEach(({ touching, fresh, mesh }, index) => {
      expect(touching.length).toBeGreaterThan(0);
      const own = meshInPlace(shards[index]).positions;
      let [shared, all] = [0, 0];
      for (let vertex = 0; vertex < mesh.metrics.vertexCount; vertex += 1) {
        if (fresh[vertex] === 1) {
          const key = [0, 1, 2].map((axis) => Math.round(own[vertex * 3 + axis] * 1e4)).join();
          all += 1;
          shared += touching.some((other) => places[other].has(key)) ? 1 : 0;
        }
      }
      expect(shared / all).toBeGreaterThan(0.7);
    });
  });

  it('keeps the skin as it was and leaves fresh faces bare', () => {
    const solid = rock('alpine-granite-block', 3);
    const known = new Set(Array.from(solid.mesh.tones));
    for (const shard of breakSolid(solid, { strike: blow(solid) })) {
      const { mesh, fresh } = shard;
      let kept = 0;
      fresh.forEach((share, vertex) => {
        if (share === 1) {
          expect(mesh.mosses[vertex]).toBeLessThan(0);
        } else {
          kept += known.has(mesh.tones[vertex]) ? 1 : 0;
        }
      });
      expect(kept > 0 || fresh.every((share) => share === 1)).toBe(true);
      const surface = buildShardSurface(shard, createDefaultStoneAssetRecipe());
      expect(fresh.every((share, vertex) => share === 0 || surface.lichen[vertex] === 0)).toBe(true);
    }
  });

  it('breaks pieces again until they are pickups', () => {
    const solid = rock('alpine-granite-block', 5, 'sandstone');
    const [first] = [...breakSolid(solid, { strike: blow(solid) })].sort((a, b) => b.volume - a.volume);
    expect(first.pickup).toBe(false);
    const seconds = breakSolid(first);
    expectSound(seconds, first.volume);
    const [second] = [...seconds].sort((a, b) => b.volume - a.volume);
    expect(second.id.startsWith(`${first.id}.`)).toBe(true);
    expect(second.fresh.some((share) => share === 1)).toBe(true);
    const thirds = breakSolid(second);
    expectSound(thirds, second.volume);
    expect(thirds.every(({ pickup }) => pickup)).toBe(true);
    // Places still count from the whole rock.
    const [x, y, z] = second.origin;
    const { height, footprintRadius } = solid.mesh.metrics;
    expect(y).toBeGreaterThan(-0.2);
    expect(y).toBeLessThan(height);
    expect(Math.hypot(x, z)).toBeLessThan(footprintRadius * 1.3);
  });

  it('breaks sculpted rocks', () => {
    const base = prepareSculptMesh(generateStone({ archetype: 'boulder', seed: 4 }).mesh, 5000);
    const offsets = base.positions.map((value, at) => (at % 3 === 1 && value > 0.4 ? Math.sin(at) * 0.004 + 0.05 : 0));
    const mesh = applySculptOffsets(base, offsets);
    const solid: Solid = { mesh, material: 'granite', seed: 4, generation: 0 };
    expectSound(breakSolid(solid, { strike: blow(solid) }), volumeOf(mesh));
  });

  it('breaks single rocks laid from scans, with the colours of the scan', () => {
    const pieces: PieceSet = Object.fromEntries(
      Object.entries(PIECE_CONFIG.pieces).map(([key, { file }]) => {
        const bytes: Uint8Array = readFileSync(`public/models/pieces/${file}.glb`);
        return [key, decodePiece(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer)];
      })
    );
    for (const preset of ['limestone-kopje', 'meadow-boulder', 'sandstone-ledge']) {
      const { parts } = generateRockScene(createRockRecipe(preset, { source: { kind: 'pieces' } }), { pieces });
      const { mesh } = parts.reduce((a, b) => (b.mesh.indices.length > a.mesh.indices.length ? b : a));
      expect(mesh.scanColors).toBeDefined();
      const solid: Solid = { mesh, material: 'limestone', seed: 2, generation: 0 };
      const shards = breakSolid(solid, { strike: blow(solid) });
      expectSound(shards, shards.reduce((sum, { volume }) => sum + volume, 0));
      expect(shards.every((shard) => shard.mesh.scanColors?.length === shard.mesh.positions.length)).toBe(true);
    }
  });

  it('hands back a solid without volume as it is', () => {
    const { mesh } = rock('pebble', 1);
    const flat: Solid = { mesh: { ...mesh, positions: mesh.positions.map((value, at) => (at % 3 === 1 ? 0 : value)) }, material: 'granite', seed: 1, generation: 0 };
    expect(breakSolid(flat).every((shard) => [...shard.mesh.positions].every(Number.isFinite))).toBe(true);
  });
});

describe('striking', () => {
  function mine(solid: Solid, tool: string) {
    let damage: RockDamage = NO_DAMAGE;
    const stages: number[] = [];
    const freed: number[] = [];
    for (let count = 1; count < 200; count += 1) {
      const result = strikeRock(solid, damage, blow(solid, tool));
      damage = JSON.parse(JSON.stringify(result.damage)) as RockDamage;
      stages.push(result.stage);
      freed.push(result.yields[solid.material]);
      if (result.shards) {
        return { count, damage, stages, freed, shards: result.shards };
      }
    }
    throw new Error('The rock never broke.');
  }

  it('cracks in stages, then breaks into the pieces its saved damage stands for', () => {
    const solid = rock('alpine-granite-block', 3);
    const { damage, stages, shards, freed } = mine(solid, 'pickaxe');
    expect(stages).toEqual([...stages].sort((a, b) => a - b));
    expect(new Set(stages).size).toBeGreaterThan(2);
    expect(JSON.stringify(damage).length).toBeLessThan(2500);
    const again = rock('alpine-granite-block', 3);
    expect(prints(breakSolid(again, { damage }))).toEqual(prints(shards));
    const total = freed.reduce((sum, value) => sum + value, 0) + yieldOf(solid).granite;
    expect(total).toBeCloseTo(volumeOf(solid.mesh) * MATERIAL_CONFIG.materials.granite.yield, 3);
  });

  it('takes more work for harder rock and less with a heavier tool', () => {
    const solid = rock('boulder', 3);
    expect(workToBreak(solid)).toBeGreaterThan(workToBreak({ ...solid, material: 'sandstone' }));
    expect(mine(solid, 'pickaxe').count).toBeGreaterThan(mine(solid, 'hammer').count);
  });

  it('glances off with a tool that is too weak, and bites less at a flat angle', () => {
    const materials = MATERIAL_CONFIG.materials as Record<string, (typeof MATERIAL_CONFIG.materials)[string]>;
    materials.trial = { ...materials.granite, tier: 3 };
    const solid = rock('boulder', 3);
    try {
      const result = strikeRock({ ...solid, material: 'trial' }, NO_DAMAGE, blow(solid, 'hammer'));
      expect(result).toMatchObject({ glanced: true, stage: 0, damage: NO_DAMAGE });
    } finally {
      delete materials.trial;
    }
    const crown = [0, solid.mesh.metrics.height, 0] as const;
    const square = strikeRock(solid, NO_DAMAGE, { point: crown, direction: [0, -1, 0], tool: 'pickaxe' });
    const flat = strikeRock(solid, NO_DAMAGE, { point: crown, direction: [1, 0, 0], tool: 'pickaxe' });
    expect(square.damage.work).toBeGreaterThan(flat.damage.work);
  });

  it('turns the last pieces into their yield', () => {
    const solid = { ...rock('pebble', 3), generation: MATERIAL_CONFIG.breaking.generations };
    expect(mine(solid, 'hammer').shards).toEqual([]);
  });
});

describe('cracks', () => {
  const solid = rock('alpine-granite-block', 3);
  const { damage } = strikeRock(solid, NO_DAMAGE, blow(solid));

  it('run along the lines the pieces part on', () => {
    expect(crackField(solid)).toBeUndefined();
    const { mesh, distance, arrival } = crackField(solid, damage)!;
    expect(volumeOf(mesh)).toBeCloseTo(volumeOf(solid.mesh), 4);
    const edges = new Set<string>();
    const nameOf = (positions: Float32Array, vertex: number): string => [0, 1, 2].map((axis) => Math.round(positions[vertex * 3 + axis] * 1e4)).join();
    for (const shard of breakSolid(solid, { damage })) {
      const { positions } = meshInPlace(shard);
      const skin = new Set<string>();
      shard.fresh.forEach((share, vertex) => share === 0 && skin.add(nameOf(positions, vertex)));
      shard.fresh.forEach((share, vertex) => share === 1 && skin.has(nameOf(positions, vertex)) && edges.add(nameOf(positions, vertex)));
    }
    const onLine = [...distance.keys()].filter((vertex) => distance[vertex] === 0);
    expect(onLine.length).toBeGreaterThan(100);
    expect(onLine.filter((vertex) => edges.has(nameOf(mesh.positions, vertex))).length / onLine.length).toBeGreaterThan(0.98);
    expect([...arrival].every((value) => value >= 0 && value <= 1)).toBe(true);
  });

  it('come closer with every mark and never draw back', () => {
    const before = crackField(solid, damage)!;
    const more = strikeRock(solid, damage, { ...blow(solid), point: [0, 0.5, 1] }).damage;
    const after = crackField(solid, more)!;
    expect(after.mesh.metrics.fingerprint).toBe(before.mesh.metrics.fingerprint);
    // Away from the lines the nearest one may change; on them nothing arrives later.
    expect([...after.arrival].every((value, vertex) => before.distance[vertex] > 0 || value <= before.arrival[vertex] + 1e-6)).toBe(true);
  });
});

describe('breaking in a worker', () => {
  it('answers copies of a solid with the same pieces', () => {
    const solid = rock('boulder', 6);
    const { damage } = strikeRock(solid, NO_DAMAGE, blow(solid));
    const here = previewBreak(solid, damage);
    const there = answerBreak(structuredClone({ id: 1, solid, damage }));
    expect(prints(there.shards)).toEqual(prints(here.shards));
    expect(there.cracks?.distance.length).toBe(here.cracks?.distance.length);
  });

  it('is offered by the rock builder', async () => {
    const solid = rock('boulder', 6);
    const { damage } = strikeRock(solid, NO_DAMAGE, blow(solid));
    vi.stubGlobal('Worker', class {});
    const broken = { postMessage: vi.fn(), terminate: vi.fn(), onerror: null as (() => void) | null };
    const builder = new RockBuilder(() => broken as unknown as Worker);
    vi.unstubAllGlobals();
    const answer = builder.break(solid, damage);
    expect(broken.postMessage).toHaveBeenCalledOnce();
    broken.onerror?.();
    expect((await answer).shards.length).toBeGreaterThan(1);
  });
});
