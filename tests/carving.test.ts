import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createDefaultProject, normalizeProject } from '../src/app/ProjectState';
import { CARVE_KINDS, CARVING_CONFIG } from '../src/config/carvingConfig';
import { FORMATION_CONFIG } from '../src/config/formationConfig';
import { LAB_CONFIG } from '../src/config/labConfig';
import { WALK_CONFIG } from '../src/config/walkConfig';
import { createRockRecipe, normalizeRockRecipe, serializeRockRecipe } from '../src/library/index';
import { CollisionWorld } from '../src/walk/CollisionWorld';
import { buildSceneCollision } from '../src/walk/CourseBuilder';
import { WalkerBody, type WalkerSettings } from '../src/walk/WalkerBody';
import { carveAt, carvesAtSize, normalizeCarves, type Carve } from '../src/world/stones/carve/Carve';
import { CarveField } from '../src/world/stones/carve/CarveField';
import { suggestCarves, type RockHit, type ScannedRock } from '../src/world/stones/carve/suggestCarves';
import { generateFormation } from '../src/world/stones/formation/FormationMesh';

const CLIMBED = 'canyon-wall';

/** A round tower, as rays find it. */
const tower = (thick: number, height: number): ScannedRock => ({
  radius: thick,
  height,
  facing: 0,
  cast: ([x, y, z], [tx, ty, tz]) => {
    const long = Math.hypot(tx - x, ty - y, tz - z);
    const [dx, dy, dz] = [(tx - x) / long, (ty - y) / long, (tz - z) / long];
    const hit = (px: number, py: number, pz: number, normal: readonly [number, number, number]): RockHit => ({ point: [px, py, pz], normal });
    if (dy !== 0) {
      return Math.hypot(x, z) < thick ? [hit(x, height, z, [0, 1, 0])] : [];
    }
    if (y > height) {
      return [];
    }
    return [-thick, thick].map((at) => hit(dx * at, y, dz * at, [dx * Math.sign(at), 0, dz * Math.sign(at)]));
  }
});

describe('carvings', () => {
  it('are kept in range, and nonsense is dropped', () => {
    const [carve, ...rest] = normalizeCarves([{ kind: 'crack', at: [1, 2, 3], yaw: 725, width: 900 }, { kind: 'door', at: [0, 0, 0] }, { kind: 'ledge', at: [0, NaN, 0] }, null]);
    expect(rest).toEqual([]);
    expect(carve).toMatchObject({ kind: 'crack', yaw: 5, width: 20, depth: CARVING_CONFIG.kinds.crack.start.depth });
    expect(normalizeCarves(Array.from({ length: 99 }, () => carve))).toHaveLength(CARVING_CONFIG.most);
  });

  it('live in projects and recipes, but only of formations', () => {
    const carves = [carveAt('opening', [0, 0, 3], 180)];
    const project = { ...createDefaultProject(), archetype: 'hero-cliff' };
    const normal = normalizeProject({ ...project, formation: { ...project.formation, carves } });
    const formation = Object.keys(FORMATION_CONFIG.kinds)[0];
    expect(normalizeProject({ ...normal, archetype: formation, formation: { carves } }).formation.carves).toEqual(carves);
    expect(normalizeProject({ ...normal, archetype: 'boulder', formation: { carves } }).formation).not.toHaveProperty('carves');
    const recipe = createRockRecipe('hero-cliff', { formation: { carves } });
    expect(normalizeRockRecipe(JSON.parse(serializeRockRecipe(recipe))).formation.carves).toEqual(carves);
    expect(createRockRecipe('hero-cliff').formation).not.toHaveProperty('carves');
  });

  it('grow with the scene', () => {
    expect(carvesAtSize([carveAt('ledge', [1, 2, 3], 0)], 2)[0]).toMatchObject({ at: [2, 4, 6], width: 10 });
  });

  it('leave room where they are, and none beside', () => {
    const open = (carve: Carve): ((x: number, y: number, z: number) => number) => {
      const field = new CarveField([carve]);
      return (x, y, z) => field.open(x, y, z);
    };
    // Into the rock is +z here.
    const cave = open(carveAt('opening', [0, 0, 0], 0));
    expect(cave(0, 1, 2)).toBeLessThan(-0.5);
    expect(cave(0, -0.3, 2)).toBeGreaterThan(0);
    expect(cave(2.2, 1, 2)).toBeGreaterThan(0.3);
    expect(cave(0, 1, 6)).toBeGreaterThan(0.3);
    const ledge = open(carveAt('ledge', [0, 3, 0], 90));
    expect(ledge(1, 4, 0)).toBeLessThan(-0.3);
    expect(ledge(1, 2.7, 0)).toBeGreaterThan(0);
    expect(ledge(1, 4, 3.4)).toBeGreaterThan(0.3);
    const top = open(carveAt('plateau', [0, 5, 0], 0));
    expect(top(1, 9, 1)).toBeLessThan(0);
    expect(top(1, 4.5, 1)).toBeGreaterThan(0);
  });
});

describe('suggested places', () => {
  it('make a way up in jumps', () => {
    const way = suggestCarves('ledge', tower(5, 9), 1);
    const { rise, step: [near, far] } = CARVING_CONFIG.suggest.climb;
    expect(way.length).toBeGreaterThan(6);
    way.slice(1).forEach(({ at: [x, y, z] }, index) => {
      const [px, py, pz] = way[index].at;
      expect(y - py).toBeCloseTo(rise, 5);
      const away = Math.hypot(x - px, z - pz);
      expect(away).toBeGreaterThanOrEqual(near - 1e-3);
      expect(away).toBeLessThanOrEqual(far + 1e-3);
    });
  });

  it('go through where the rock is thin, and leave slim rock alone', () => {
    const [through] = suggestCarves('opening', tower(4, 9), 1);
    expect(through.depth).toBeGreaterThan(8);
    expect(suggestCarves('opening', tower(40, 9), 1)[0].depth).toBe(CARVING_CONFIG.kinds.opening.start.depth);
    expect(suggestCarves('ledge', tower(1, 9), 1)).toEqual([]);
  });

  it.each(CARVE_KINDS)('are the same for the same seed: %s', (kind) => {
    expect(suggestCarves(kind, tower(5, 9), 3)).toEqual(suggestCarves(kind, tower(5, 9), 3));
    expect(suggestCarves(kind, tower(5, 9), 3).length).toBeGreaterThan(0);
  });
});

describe('a carved formation', () => {
  const kinds = Object.entries(FORMATION_CONFIG.kinds).filter(([, { columnStyle }]) => columnStyle !== 'cave').map(([id]) => id as keyof typeof FORMATION_CONFIG.kinds);
  const surface = (id: (typeof kinds)[number], carves: readonly Carve[]) => {
    const { defaults } = FORMATION_CONFIG.kinds[id];
    return generateFormation(id, 7, { ...defaults, detail: 0.35, ...(carves.length > 0 && { carves }) }).pieces;
  };

  it.each(kinds)('%s has no rock left in an opening', (id) => {
    const whole = surface(id, []);
    // Dig in from the front, wherever the rock starts at chest height.
    const front = Math.max(...whole.flatMap(({ mesh: { positions } }) => Array.from({ length: positions.length / 3 }, (_, at) => at * 3)
      .filter((at) => Math.abs(positions[at]) < 1 && Math.abs(positions[at + 1] - 1.2) < 0.6).map((at) => positions[at + 2])), 0);
    const carve = carveAt('opening', [0, 0, front], 180, { width: 3, height: 3, depth: 6 });
    const field = new CarveField([carve]);
    const inside = (pieces: ReturnType<typeof surface>): number =>
      pieces.reduce((sum, { mesh: { positions } }) => {
        let count = 0;
        for (let at = 0; at < positions.length; at += 3) {
          count += field.open(positions[at], positions[at + 1], positions[at + 2]) < -0.35 ? 1 : 0;
        }
        return sum + count;
      }, 0);
    const [before, after] = [inside(whole), inside(surface(id, [carve]))];
    expect(after).toBeLessThanOrEqual(before * 0.1);
  });
});

describe('a way up', () => {
  it('can be climbed on foot', () => {
    const { defaults } = FORMATION_CONFIG.kinds[CLIMBED];
    const meshesOf = (carves: readonly Carve[]): THREE.Mesh[] =>
      generateFormation(CLIMBED, 7, { ...defaults, detail: 0.6, ...(carves.length > 0 && { carves }) }).pieces.map(({ mesh: { positions, indices } }) =>
        new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(positions, 3)).setIndex(new THREE.BufferAttribute(new Uint32Array(indices), 1))));
    const whole = meshesOf([]);
    whole.forEach(({ geometry }) => geometry.computeVertexNormals());
    const caster = new THREE.Raycaster();
    const box = whole.reduce((sum, mesh) => sum.expandByObject(mesh), new THREE.Box3());
    const way = suggestCarves('ledge', {
      radius: Math.min(12, box.max.x),
      height: box.max.y,
      facing: 0,
      cast: (from, to) => [[from, to], [to, from]].flatMap(([start, end]) => {
        const origin = new THREE.Vector3(...start);
        caster.set(origin, new THREE.Vector3(...end).sub(origin).normalize());
        return caster.intersectObjects(whole, false);
      })
        .sort((a, b) => a.point.distanceTo(new THREE.Vector3(...from)) - b.point.distanceTo(new THREE.Vector3(...from)))
        .map(({ point, face }) => ({ point: point.toArray(), normal: face!.normal.toArray() }))
    }, 1);
    expect(way.length).toBeGreaterThanOrEqual(4);
    const settings = { ...WALK_CONFIG.walker, ...Object.fromEntries(Object.entries(LAB_CONFIG.walk).map(([key, range]) => [key, range.default])) } as unknown as WalkerSettings;
    const world = new CollisionWorld(buildSceneCollision(meshesOf(way), 12).collision);
    const body = new WalkerBody(world, settings);
    const stands = way.map(({ at: [x, y, z], yaw, depth }): THREE.Vector3 => {
      const into = THREE.MathUtils.degToRad(yaw);
      return new THREE.Vector3(x + (Math.sin(into) * depth) / 2, y, z + (Math.cos(into) * depth) / 2);
    });
    body.teleport(stands[0].x, stands[0].y + 0.3, stands[0].z);
    let climbed = 0;
    for (const [index, stand] of stands.slice(1).entries()) {
      body.teleport(stands[index].x, stands[index].y + 0.1, stands[index].z);
      for (let frame = 0; frame < 420; frame += 1) {
        const [dx, dz] = [stand.x - body.feet.x, stand.z - body.feet.z];
        const away = Math.hypot(dx, dz);
        if (away < 0.7 && body.grounded && Math.abs(body.feet.y - stand.y) < 0.35) {
          climbed += 1;
          break;
        }
        body.update(1 / 60, { x: dx / away, z: dz / away, run: false, jump: body.grounded && frame % 30 === 20 });
      }
    }
    expect(climbed).toBeGreaterThanOrEqual(way.length - 2);
  });
});
