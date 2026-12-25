import { beforeAll, describe, expect, it } from 'vitest';
import { CAVE_KEYS, FORMATION_CONFIG, FORMATION_IDS, isCaveId } from '../src/config/formationConfig';
import { createDefaultProject, minedKey } from '../src/app/ProjectState';
import { normalizeFormationDamage } from '../src/mining/cliffs/damage';
import { MinedFormation, type CliffPiece } from '../src/mining/cliffs/MinedFormation';
import { CAVE_PRESETS } from '../src/stones/presets/caves';
import { caveControls } from '../src/world/cave/CaveFormation';
import { CaveFloor } from '../src/world/cave/CaveFloor';
import { CaveShape } from '../src/world/cave/CaveShape';
import { generateFormation, type Formation } from '../src/world/stones/formation/FormationMesh';

const SEED = 7;
const defaults = FORMATION_CONFIG.kinds['ice-cave'].defaults;
const controls = { ...defaults, detail: 0.45 };
const source = { id: 'ice-cave', seed: SEED, controls } as const;
let cave: Formation;
const shape = new CaveShape(caveControls(defaults), SEED);

beforeAll(() => {
  cave = generateFormation('ice-cave', SEED, controls);
}, 60_000);

const mine = (): MinedFormation => new MinedFormation(source, 'ice', cave.pieces as readonly CliffPiece[]);

describe('ice caves', () => {
  it('gives the same cave for the same seed', () => {
    const again = generateFormation('ice-cave', SEED, controls);
    expect(again.pieces.map(({ mesh }) => mesh.metrics.fingerprint)).toEqual(cave.pieces.map(({ mesh }) => mesh.metrics.fingerprint));
    expect(again.cave!.light.data.every((value, at) => value === cave.cave!.light.data[at])).toBe(true);
  }, 60_000);

  it('gives every vertex its ice, finite places and normals of length one', () => {
    for (const { mesh } of cave.pieces) {
      expect(mesh.ice).toHaveLength((mesh.positions.length / 3) * 2);
      expect(mesh.positions.every(Number.isFinite)).toBe(true);
      expect(Math.max(...mesh.indices.slice(0, 3000))).toBeLessThan(mesh.positions.length / 3);
      for (let at = 0; at < mesh.normals.length; at += 303) {
        expect(Math.hypot(mesh.normals[at], mesh.normals[at + 1], mesh.normals[at + 2])).toBeCloseTo(1, 1);
      }
    }
  });

  it('is open from the viewer to the mouth in every preset that has one', () => {
    for (const { seed, formation } of CAVE_PRESETS.filter(({ archetype }) => archetype === 'ice-cave')) {
      const own = new CaveShape(caveControls({ ...defaults, ...formation }), seed);
      const floor = new CaveFloor(own);
      for (let z = own.half * 0.5; z > -own.half; z -= 0.25) {
        // Somewhere across the tunnel a person can pass.
        const [half] = own.section(z);
        const clear = Array.from({ length: 21 }, (_, at) => own.middle(z) + (at / 10 - 1) * half * 0.8).some((x) => own.ice(x, floor.height(x, z) + 0.9, z) > 0.4);
        expect(clear, `seed ${seed}, z ${z}`).toBe(true);
      }
    }
  });

  it('is darker away from the mouth', () => {
    const { data, count } = cave.cave!.light;
    const open = (z: number): number => data[(Math.floor(count[0] / 2) + (6 + z * count[1]) * count[0]) * 4 + 2];
    expect(open(8)).toBeGreaterThan(open(count[2] - 8) + 20);
  });

  it('takes a chunk out of a wall, the same one every time', () => {
    const [x, y, z] = [shape.middle(1), 1.4, 1];
    let at = x;
    while (shape.ice(at, y, z) > 0) at -= 0.02;
    const strike = { point: [at, y, z], direction: [-1, 0, 0], tool: 'pickaxe', force: 4 } as const;
    const [first, second] = [mine().bite(strike), mine().bite(strike)];
    expect(first.refused).toBeUndefined();
    expect(first.chunk!.volume).toBeGreaterThan(0.01);
    expect(second.chunk!.shards.map(({ mesh }) => mesh.metrics.fingerprint)).toEqual(first.chunk!.shards.map(({ mesh }) => mesh.metrics.fingerprint));
    const fresh = first.change!.pieces.find(({ patch }) => patch !== undefined)!.patch!;
    expect([...fresh.mesh.ice!].some((value, index) => index % 2 === 1 && value > 1.05)).toBe(true);
  }, 60_000);

  it('snaps an icicle off and leaves the wall as it was', () => {
    const { mesh } = cave.pieces.find(({ place }) => place === undefined)!;
    let lowest = 0;
    for (let vertex = 1; vertex < mesh.positions.length / 3; vertex += 1) {
      if (mesh.positions[vertex * 3 + 1] < mesh.positions[lowest * 3 + 1]) lowest = vertex;
    }
    const point = [0, 1, 2].map((axis) => mesh.positions[lowest * 3 + axis]) as unknown as readonly [number, number, number];
    const mined = mine();
    const { change, damage } = mined.bite({ point, direction: [0, 0, -1], tool: 'hammer' });
    expect(change!.pieces).toHaveLength(1);
    expect(change!.pieces[0].indices.length).toBeLessThan(mesh.indices.length);
    expect(damage.cuts.map(({ kind }) => kind)).toEqual(['snap']);
    expect(normalizeFormationDamage(JSON.parse(JSON.stringify(damage)))).toEqual(damage);
    const replayed = mine().replay(damage)!;
    expect(replayed.pieces[0].indices).toEqual(change!.pieces[0].indices);
  }, 60_000);

  it('leaves other formations and their saved damage alone', () => {
    for (const id of FORMATION_IDS.filter((name) => !isCaveId(name))) {
      expect(CAVE_KEYS.every((key) => FORMATION_CONFIG.kinds[id].defaults[key] === 0)).toBe(true);
    }
    const project = { ...createDefaultProject(), archetype: 'red-basin' as const };
    expect(CAVE_KEYS.some((key) => minedKey(project).includes(key))).toBe(false);
  });
});
