import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { MATERIAL_CONFIG } from '../src/config/materialConfig';
import { MINING_CONFIG, miningLook } from '../src/config/miningConfig';
import { ROCK_TEXTURE_CONFIG } from '../src/config/rockTextureConfig';
import { RUBBLE_CONFIG } from '../src/config/rubbleConfig';
import { generateRockScene } from '../src/library/index';
import { createRockGeometry } from '../src/library/three/rockObject';
import { brokenRocks, exportBroken, pieceName } from '../src/mine/MineExport';
import { counted, MineLedger, pieceKey, replay, rockOf } from '../src/mine/MineLedger';
import { guessMaterial, normalizeMineSettings } from '../src/mine/MineSettings';
import { rimCracks, sharedCrystals, solidFromStage, stageGeometry } from '../src/mine/StageSolid';
import { ToolSwing } from '../src/mine/ToolSwing';
import { breakSolid, crackField, meshVolume, withoutPiece, yieldOf, type Strike } from '../src/mining';

const stage = (() => {
  const [part] = generateRockScene({ archetype: 'alpine-granite-block', seed: 3 }).parts;
  const geometry = createRockGeometry(part);
  const count = geometry.getAttribute('position').count;
  geometry.setAttribute('stoneOcclusion', new THREE.BufferAttribute(new Float32Array(count).fill(0.25), 1));
  return new THREE.Mesh(geometry);
})();
const made = solidFromStage(stage, 'granite', 11);
const rocks = () => new Map([['0', made.solid]]);

/** A blow from above, at the highest point. */
function blow(solid = made.solid, tool = 'pickaxe', force = 1): Strike {
  const { positions } = solid.mesh;
  let top = 0;
  for (let at = 0; at < positions.length; at += 3) {
    top = positions[at + 1] > positions[top + 1] ? at : top;
  }
  return { point: [positions[top], positions[top + 1], positions[top + 2]], direction: [0, -1, 0], tool, force };
}

function broken(): MineLedger {
  const ledger = new MineLedger(rocks());
  while (ledger.entry('0') !== undefined) {
    ledger.strike('0', blow());
  }
  return ledger;
}

describe('rock from the stage', () => {
  it('looks the same once it is a solid', () => {
    const again = stageGeometry(made.solid, made.look);
    for (const name of ['position', 'normal', 'color', 'stoneMoss', 'stoneWet', 'stoneLichen', 'stoneWeathering', 'stoneGrowthPosition', 'stoneGrowthSeed', 'stoneBedding', 'stoneMossColor', 'stoneOcclusion']) {
      expect(Array.from(again.getAttribute(name).array), name).toEqual(Array.from(stage.geometry.getAttribute(name).array));
    }
    const wear = ({ geometry }: { readonly geometry: THREE.BufferGeometry }): number[] =>
      Array.from({ length: geometry.getAttribute('stoneEdge').count }, (_, vertex) => geometry.getAttribute('stoneEdge').getX(vertex));
    expect(wear({ geometry: again })).toEqual(wear(stage));
  });

  it('scales with its mesh', () => {
    const large = new THREE.Mesh(stage.geometry);
    large.scale.setScalar(2);
    expect(meshVolume(solidFromStage(large, 'granite', 1).solid.mesh)).toBeCloseTo(meshVolume(made.solid.mesh) * 8, 3);
  });

  it('lets nothing grow on broken faces', () => {
    const [shard] = [...broken().pieces().values()];
    const geometry = stageGeometry(shard, made.look);
    shard.fresh.forEach((fresh, vertex) => {
      if (fresh > 0.5) {
        expect(geometry.getAttribute('stoneMoss').getX(vertex)).toBeLessThan(-2.5);
        expect(geometry.getAttribute('stoneLichen').getX(vertex)).toBe(0);
      }
    });
  });

  it('keeps the cracks on the pieces they become', () => {
    const damage = { work: 1, marks: [{ ...blow(), work: 1 }] };
    const field = crackField(made.solid, damage)!;
    const [shard] = breakSolid(made.solid, { damage });
    const { distance } = rimCracks(shard, field);
    const skin = [...shard.fresh.keys()].filter((vertex) => shard.fresh[vertex] < 0.5);
    expect(skin.some((vertex) => distance[vertex] === 0)).toBe(true);
    expect(skin.filter((vertex) => distance[vertex] === 1).length).toBeLessThan(skin.length * 0.02);
  });

  it('leaves a closed hole where a piece has dropped off', () => {
    const damage = { work: 1, marks: [{ ...blow(), work: 1 }] };
    const field = crackField(made.solid, damage)!;
    const shards = breakSolid(made.solid, { damage });
    const loose = shards.reduce((least, shard) => (shard.volume < least.volume ? shard : least));
    const { mesh } = withoutPiece(field, loose);
    expect(meshVolume(mesh)).toBeCloseTo(meshVolume(field.mesh) - loose.volume, 2);
  });

  it('gives every crystal to a piece', () => {
    const parts = generateRockScene({ archetype: 'carved-boulder', seed: 2, material: { key: 'copper' } }).parts;
    const crystals = parts.find(({ material }) => material?.solid);
    expect(crystals).toBeDefined();
    const mesh = new THREE.Mesh(createRockGeometry(crystals!));
    mesh.scale.setScalar(crystals!.scale);
    const rock = new THREE.Mesh(createRockGeometry(parts[0]));
    rock.scale.copy(mesh.scale);
    const { solid } = solidFromStage(rock, 'limestone', 1);
    const shared = sharedCrystals(mesh, breakSolid(solid));
    const count = shared.reduce((sum, geometry) => sum + (geometry?.getAttribute('position').count ?? 0), 0);
    expect(count).toBe(mesh.geometry.getIndex()?.count ?? mesh.geometry.getAttribute('position').count);
    expect(shared.filter((geometry) => geometry !== undefined).length).toBeGreaterThan(1);
  });
});

describe('ledger', () => {
  it('loses no material between dust, grit and pieces', () => {
    const ledger = broken();
    const { yield: worth } = MATERIAL_CONFIG.materials.granite;
    const left = [...ledger.pieces().values()].reduce((sum, shard) => sum + yieldOf(shard).granite, 0);
    expect(ledger.tally.granite + left).toBeCloseTo(meshVolume(made.solid.mesh) * worth, 0);
  });

  it('counts pickups once and only pickups', () => {
    const ledger = broken();
    const large = ledger.keys().find((key) => ledger.entry(key)?.shard?.pickup === false)!;
    expect(ledger.collect(large)).toBeUndefined();
    const open = [large];
    let pieces = 0;
    while (open.length > 0) {
      const key = open.pop()!;
      while (ledger.entry(key) !== undefined) {
        ledger.strike(key, blow(ledger.entry(key)!.solid, 'hammer', 20))?.shards?.forEach(({ id, pickup }) => {
          if (!pickup && open.length < 3) {
            open.push(pieceKey('0', id));
          }
        });
      }
    }
    for (const key of ledger.keys()) {
      const before = ledger.tally.granite;
      const worth = ledger.collect(key);
      if (worth !== undefined) {
        pieces += 1;
        expect(ledger.tally.granite).toBeCloseTo(before + worth.granite, 9);
        expect(ledger.collect(key)).toBeUndefined();
      }
    }
    expect(pieces).toBeGreaterThan(0);
    expect(counted(ledger.tally)).toEqual([{ material: 'granite', label: 'Granite', count: Math.floor(ledger.tally.granite + 1e-6) }]);
  });

  it('replays to the same rubble, with what dropped off early', () => {
    const ledger = new MineLedger(rocks());
    ledger.strike('0', blow());
    const { solid, damage } = ledger.entry('0')!;
    const [early] = breakSolid(solid, { damage });
    ledger.loosen('0', early);
    while (ledger.entry('0') !== undefined) {
      ledger.strike('0', blow());
    }
    const key = ledger.keys().find((other) => other !== pieceKey('0', early.id))!;
    ledger.strike(key, blow(ledger.entry(key)!.solid, 'hammer'));
    expect(ledger.keys().filter((other) => other === pieceKey('0', early.id))).toHaveLength(1);
    const again = replay(rocks(), JSON.parse(JSON.stringify(ledger.events)));
    expect(again.tally).toEqual(ledger.tally);
    expect(again.keys()).toEqual(ledger.keys());
    const prints = (of: MineLedger) => [...of.pieces().values()].map(({ mesh }) => mesh.metrics.fingerprint);
    expect(prints(again)).toEqual(prints(ledger));
  });

  it('tells a blow that breaks before it lands', () => {
    const ledger = new MineLedger(rocks());
    let steps = 0;
    while (!ledger.breaks('0', blow())) {
      expect(ledger.strike('0', blow())?.shards).toBeUndefined();
      steps += 1;
    }
    expect(steps).toBeGreaterThan(0);
    expect(ledger.progress('0')).toBeLessThan(1);
    expect(ledger.strike('0', blow())?.shards?.length).toBeGreaterThan(3);
  });
});

describe('swing', () => {
  const land = (tool: string, material: string) => {
    const swing = new ToolSwing(tool, material);
    swing.begin();
    for (let time = 0; time < 2; time += 1 / 60) {
      const impact = swing.advance(1 / 60);
      if (impact !== null) {
        let back = swing.angle;
        for (let step = 0; step < 6; step += 1) {
          swing.advance(1 / 60);
          back = Math.max(back, swing.angle);
        }
        return { time, impact, swing, back };
      }
    }
    throw new Error('It never lands.');
  };

  it('lands about as fast as the library takes for granted', () => {
    for (const tool of ['pickaxe', 'hammer']) {
      const { time, impact } = land(tool, 'granite');
      expect(time).toBeGreaterThan(0.2);
      expect(time).toBeLessThan(0.7);
      expect(impact.speed / RUBBLE_CONFIG.tools[tool].speed).toBeGreaterThan(0.75);
      expect(impact.speed / RUBBLE_CONFIG.tools[tool].speed).toBeLessThan(1.3);
    }
  });

  it('bounces off hard rock and bites into soft rock', () => {
    const [hard, soft] = [land('pickaxe', 'basalt'), land('pickaxe', 'sandstone')];
    expect(hard.back).toBeGreaterThan(soft.back);
    expect(soft.impact.bite).toBeGreaterThan(hard.impact.bite * 2);
  });

  it('comes to rest and can be swung again', () => {
    const { swing } = land('hammer', 'granite');
    for (let step = 0; step < 90; step += 1) {
      swing.advance(1 / 60);
    }
    expect(swing.ready).toBe(true);
    expect(swing.angle).toBeCloseTo(MINING_CONFIG.swing.rest, 1);
  });
});

describe('export', () => {
  it('names pieces and gives them mass, material and yield', () => {
    const ledger = broken();
    const places = new Map([['0', { look: made.look, position: new THREE.Vector3(1, 0, 0), quaternion: new THREE.Quaternion() }]]);
    const { root, dispose } = brokenRocks(ledger.pieces(), places, undefined);
    const [group] = root.children;
    expect(group.name).toBe('rock_0');
    expect(group.children.map(({ name }) => name)).toEqual([...ledger.pieces().keys()].map(pieceName));
    const [first] = ledger.pieces().values();
    expect(group.children[0].userData).toMatchObject({ material: 'granite', pickup: first.pickup });
    expect(group.children[0].userData.mass).toBeCloseTo(first.mass, 3);
    expect(group.children[0].position.toArray()).toEqual([...first.origin]);
    // Each piece turns about its own centre.
    const box = new THREE.Box3().setFromBufferAttribute((group.children[0] as THREE.Mesh).geometry.getAttribute('position') as THREE.BufferAttribute);
    expect(box.containsPoint(new THREE.Vector3())).toBe(true);
    dispose();
  });

  it('refuses while nothing is broken', async () => {
    await expect(exportBroken(new Map(), new Map(), undefined)).rejects.toThrow('Break a rock first');
  });

  it('names nested pieces by their path', () => {
    expect(pieceName(pieceKey('4', '3.1'))).toBe('piece_3_1');
    expect(rockOf(pieceKey('4', '3.1'))).toBe('4');
  });
});

describe('settings', () => {
  it('coerces whatever it is given', () => {
    const usual = normalizeMineSettings(null);
    expect(usual).toMatchObject({ slow: 1, explode: 0, sound: true, hulls: false });
    expect(normalizeMineSettings({ tool: 'spoon', slow: 9, seed: 'x', explode: -4, volume: Number.NaN })).toEqual(usual);
    expect(normalizeMineSettings({ ...usual, tool: 'drill', slow: 0.331 })).toMatchObject({ tool: 'drill', slow: 0.35 });
  });

  it('knows a material for every texture, and a look and a feel for every material and tool', () => {
    for (const key of Object.keys(ROCK_TEXTURE_CONFIG.surfaces)) {
      expect(Object.keys(MATERIAL_CONFIG.materials)).toContain(guessMaterial(key));
    }
    expect(guessMaterial('beddedSandstone')).toBe('sandstone');
    expect(guessMaterial('alpine-granite-block', 'basalt')).toBe('granite');
    for (const config of [MINING_CONFIG.tools, RUBBLE_CONFIG.tools]) {
      expect(Object.keys(config)).toEqual(Object.keys(MATERIAL_CONFIG.tools));
    }
    for (const key of Object.keys(MATERIAL_CONFIG.materials)) {
      const { tone, fresh, dust } = miningLook(key);
      expect([tone, dust, ...fresh].every((value) => value > 0)).toBe(true);
    }
  });
});
