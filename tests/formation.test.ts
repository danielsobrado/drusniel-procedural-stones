import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { applyPresetToDraft } from '../src/app/PresetDraft';
import { createDefaultProject, normalizeProject } from '../src/app/ProjectState';
import { FORMATION_CONFIG, FORMATION_IDS, type FormationControls } from '../src/config/formationConfig';
import { LAB_CONFIG } from '../src/config/labConfig';
import { WALK_CONFIG } from '../src/config/walkConfig';
import { STONE_PRESETS } from '../src/stones/presets';
import { buildClusterPreview } from '../src/stones/StonePreview';
import { buildSceneCollision } from '../src/walk/CourseBuilder';
import { CollisionWorld } from '../src/walk/CollisionWorld';
import { analyseWalkability } from '../src/walk/Walkability';
import { WalkerBody } from '../src/walk/WalkerBody';
import { generateFormation, generateFormationPiece, type Formation } from '../src/world/stones/formation/FormationMesh';
import { jointPlan } from '../src/world/stones/formation/JointPlan';
import { StoneRandom } from '../src/world/stones/StoneRandom';
import { planFormation } from '../src/world/stones/formation/FormationLayout';

const NEAR_BUDGET = 250000;
const SEED = 3;
/** Whole scenes take seconds to build on a busy machine. */
const BUILD_TIMEOUT = 240_000;
const FAR = FORMATION_CONFIG.mesh.farDetail;

function controls(id: (typeof FORMATION_IDS)[number], changes: Partial<FormationControls> = {}): FormationControls {
  return { ...FORMATION_CONFIG.kinds[id].defaults, detail: FAR, ...changes };
}

function triangles({ pieces }: Formation): number {
  return pieces.reduce((sum, { mesh }) => sum + mesh.metrics.triangleCount, 0);
}

function fingerprints({ pieces }: Formation): number[] {
  return pieces.map(({ mesh }) => mesh.metrics.fingerprint);
}

describe('rock formations', { timeout: BUILD_TIMEOUT }, () => {
  it.each(FORMATION_IDS)('builds finite, indexed %s pieces', (id) => {
    const formation = generateFormation(id, SEED, controls(id));
    expect(formation.pieces.length).toBeGreaterThan(1);
    for (const { mesh } of formation.pieces) {
      const { vertexCount } = mesh.metrics;
      expect(vertexCount).toBeLessThanOrEqual(65535);
      expect(mesh.indices.every((index) => index < vertexCount)).toBe(true);
      for (const stream of [mesh.positions, mesh.normals, mesh.tones, mesh.wears, mesh.mosses, mesh.cavities]) {
        expect(stream.every(Number.isFinite)).toBe(true);
      }
    }
  });

  it('repeats by seed and changes with it', () => {
    const settings = controls('hero-cliff');
    const first = fingerprints(generateFormation('hero-cliff', SEED, settings));
    expect(fingerprints(generateFormation('hero-cliff', SEED, settings))).toEqual(first);
    expect(fingerprints(generateFormation('hero-cliff', SEED + 1, settings))).not.toEqual(first);
  });

  it('winds triangles the way their normals point', () => {
    const mesh = generateFormationPiece('hero-cliff', SEED);
    const corner = (index: number) => new THREE.Vector3().fromArray(mesh.positions, index * 3);
    let agreeing = 0;
    for (let face = 0; face < mesh.indices.length; face += 3) {
      const [a, b, c] = [0, 1, 2].map((offset) => mesh.indices[face + offset]);
      const facing = new THREE.Triangle(corner(a), corner(b), corner(c)).getNormal(new THREE.Vector3());
      agreeing += facing.dot(new THREE.Vector3().fromArray(mesh.normals, a * 3)) > 0 ? 1 : 0;
    }
    expect(agreeing / (mesh.indices.length / 3)).toBeGreaterThan(0.97);
  });

  it('keeps the near hero scene within budget and far cheaper at a distance', () => {
    const near = triangles(generateFormation('hero-cliff', SEED));
    expect(near).toBeLessThan(NEAR_BUDGET);
    expect(triangles(generateFormation('hero-cliff', SEED, controls('hero-cliff')))).toBeLessThan(near * 0.3);
  });

  it('follows its controls', () => {
    const count = (part: string, changes: Partial<FormationControls>) =>
      planFormation('hero-cliff', SEED, controls('hero-cliff', changes)).bodies.filter(
        (body) => body.part === part
      ).length;
    expect(count('stack', { columns: 4, spread: 1.2 })).toBe(4);
    // Close towers are joined by lower rock: one curtain between each pair in a row.
    expect(count('stack', { columns: 4, spread: 0.8 })).toBe(6);
    expect(count('block', { shoulders: 0 })).toBe(0);
    expect(count('ledge', { ledgeLevels: 2 })).toBe(2);
    expect(count('paving', { paving: 0 })).toBe(0);
    expect(planFormation('hero-cliff', SEED, controls('hero-cliff', { rubble: 0 })).groups).toHaveLength(0);
    const bare = generateFormation('hero-cliff', SEED, controls('hero-cliff', { moss: 0 }));
    expect(bare.pieces.every(({ mesh }) => mesh.mosses.every((moss) => moss === 0))).toBe(true);
  });

  it('packs basalt from single blocks that share no body', () => {
    const { bodies, groups } = planFormation('basalt-columns', SEED, controls('basalt-columns'));
    expect(bodies).toHaveLength(0);
    const upright = groups.flatMap(({ blocks }) => blocks).filter(({ axis }) => axis[1] > 0.99);
    expect(upright.length).toBeGreaterThan(200);
  });

  it('splits a bed into slabs of very unequal size that never overlap', () => {
    const cells = jointPlan(
      { minX: -6, maxX: 6, minZ: -3, maxZ: 3, area: [0.5, 12], gap: 0, strike: 0.2 },
      StoneRandom.fromSeed(SEED)
    );
    const holds = (x: number, z: number) =>
      cells.filter((cell) =>
        cell.sides.every(({ nx, nz, reach }) => (x - cell.x) * nx + (z - cell.z) * nz < reach - 1e-6)
      ).length;
    for (let step = 0; step < 200; step += 1) {
      expect(holds(((step * 0.618) % 1) * 11 - 5.5, ((step * 0.414) % 1) * 5 - 2.5)).toBeLessThanOrEqual(1);
    }
    const radii = cells.map(({ radius }) => radius);
    expect(Math.max(...radii) / Math.min(...radii)).toBeGreaterThan(2);
  });

  it('gives ledges tops that can be walked on', () => {
    const { pieces } = generateFormation('mossy-ledges', SEED, controls('mossy-ledges'));
    const area = pieces
      .filter(({ part }) => part === 'ledge')
      .reduce((sum, { mesh }) => sum + analyseWalkability(mesh, 1, LAB_CONFIG.walk.maxSlope.default).area, 0);
    expect(area).toBeGreaterThan(30);
  });

  it('holds a walker standing on a ledge of the hero cliff', () => {
    const project = createDefaultProject();
    applyPresetToDraft(project, STONE_PRESETS.find(({ id }) => id === 'hero-cliff')!);
    project.formation.detail = 0.6;
    const { meshes, bounds, stand } = buildClusterPreview(project, new THREE.MeshBasicMaterial());
    const world = new CollisionWorld(buildSceneCollision(meshes, bounds.radius).collision);
    const { maxSlope, stepHeight, jumpHeight, gravity } = project.walk;
    const body = new WalkerBody(world, { ...WALK_CONFIG.walker, maxSlope, stepHeight, jumpHeight, gravity });
    body.teleport(stand!.x, stand!.y + 0.5, stand!.z);
    for (let frame = 0; frame < 90; frame += 1) {
      body.update(1 / 60, { x: 0, z: 0, run: false, jump: false });
    }
    expect(body.grounded).toBe(true);
    expect(Math.abs(body.feet.y - stand!.y)).toBeLessThan(0.4);
  });

  it('centres a single piece on the origin', () => {
    const { metrics } = generateFormationPiece('spire-group', SEED, controls('spire-group'));
    expect(metrics.height).toBeGreaterThan(3);
    expect(metrics.footprintRadius).toBeLessThan(FORMATION_CONFIG.kinds['spire-group'].defaults.columnWidth * 1.6);
  });

  it('restores saved formation controls within their ranges', () => {
    const project = normalizeProject({ archetype: 'spire-group', formation: { columns: 99, moss: 0.2 } });
    expect(project.formation.columns).toBe(LAB_CONFIG.formation.columns.max);
    expect(project.formation.moss).toBe(0.2);
    expect(project.formation.taper).toBe(FORMATION_CONFIG.kinds['spire-group'].defaults.taper);
  });
});
