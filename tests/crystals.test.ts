import { beforeAll, describe, expect, it } from 'vitest';
import { CAVE_LOOK } from '../src/config/caveConfig';
import { CRYSTAL_CONFIG } from '../src/config/crystalConfig';
import { FORMATION_CONFIG } from '../src/config/formationConfig';
import { createDefaultProject, minedKey, normalizeProject } from '../src/app/ProjectState';
import { applyPresetToDraft } from '../src/app/PresetDraft';
import { CAVE_PRESETS } from '../src/stones/presets/caves';
import { crystalForms, MOST_FACES } from '../src/world/crystal/CrystalForm';
import { generateFormation, type Formation } from '../src/world/stones/formation/FormationMesh';

const PRESETS = CAVE_PRESETS.filter(({ archetype }) => archetype === 'crystal-cave');
const controls = { ...FORMATION_CONFIG.kinds['crystal-cave'].defaults, detail: 0.35 };
let cave: Formation;

beforeAll(() => {
  cave = generateFormation('crystal-cave', 5, controls);
}, 60_000);

describe('crystal forms', () => {
  it.each(Object.entries(CRYSTAL_CONFIG.habits))('closes every %s between its faces', (_, habit) => {
    for (const { planes, positions, normals } of crystalForms(habit)) {
      expect(planes.length).toBeLessThanOrEqual(MOST_FACES);
      expect(positions.length).toBeGreaterThan(0);
      let top = 0;
      for (let at = 0; at < positions.length; at += 3) {
        const point = [positions[at], positions[at + 1], positions[at + 2]];
        top = Math.max(top, point[1]);
        for (const [x, y, z, far] of planes) {
          expect(x * point[0] + y * point[1] + z * point[2]).toBeLessThan(far + 1e-4);
        }
      }
      expect(top).toBeGreaterThan(0.85);
      // Triangles turn the way that their normals point.
      for (let at = 0; at < positions.length; at += 9) {
        const [a, b, c] = [0, 3, 6].map((corner) => [0, 1, 2].map((axis) => positions[at + corner + axis]));
        const [u, v] = [b, c].map((corner) => corner.map((value, axis) => value - a[axis]));
        const turned = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        expect(turned[0] * normals[at] + turned[1] * normals[at + 1] + turned[2] * normals[at + 2]).toBeGreaterThan(-1e-9);
      }
    }
  });

  it('gives every species a habit', () => {
    for (const { habit } of Object.values(CRYSTAL_CONFIG.species)) {
      expect(CRYSTAL_CONFIG.habits[habit]).toBeDefined();
    }
  });
});

describe('crystal caves', () => {
  it('grows the same crystals from the same seed', () => {
    const again = generateFormation('crystal-cave', 5, controls);
    expect(again.cave!.crystals!.all).toEqual(cave.cave!.crystals!.all);
    expect(cave.cave!.crystals!.all.length).toBeGreaterThan(100);
  }, 60_000);

  it('lights the cave brightest beside its crystals', () => {
    const { light, crystals } = cave.cave!;
    const { min, size, count } = light;
    const at = (place: readonly number[]): number => {
      const [x, y, z] = place.map((value, axis) => Math.round(((value - min[axis]) / size[axis]) * (count[axis] - 1)));
      const here = (x + (y + z * count[1]) * count[0]) * 2;
      return Math.max(crystals!.light[here], crystals!.light[here + 1]);
    };
    const greatest = crystals!.all.reduce((one, other) => (other.length > one.length ? other : one));
    const tip = greatest.at.map((value, axis) => value + greatest.along[axis] * greatest.length * 0.7);
    const mean = crystals!.light.reduce((sum, value) => sum + value, 0) / crystals!.light.length;
    expect(at(tip)).toBeGreaterThan(mean * 2);
  });

  it('leaves caves without crystals dark and light', () => {
    const plain = generateFormation('ice-cave', 7, { ...FORMATION_CONFIG.kinds['ice-cave'].defaults, detail: 0.3 });
    expect(plain.cave!.crystals).toBeUndefined();
  }, 60_000);

  it.each(PRESETS)('keeps every setting of $id in range', (preset) => {
    const draft = createDefaultProject();
    applyPresetToDraft(draft, preset);
    expect(normalizeProject(draft)).toEqual(draft);
    expect(draft.cave.crystal).toBe(preset.cave?.crystal);
  });

  it('leaves the keys of damage saved before there were crystals or clean snow', () => {
    const project = { ...createDefaultProject(), archetype: 'red-basin' } as ReturnType<typeof createDefaultProject>;
    project.formation = { ...FORMATION_CONFIG.kinds['red-basin'].defaults };
    expect(minedKey(project)).not.toMatch(/snowTidy|snowBank|caveRock|caveCrystal/);
    project.formation.snowTidy = 1;
    expect(minedKey(project)).toContain('snowTidy');
  });

  it('falls back to the usual crystal for an unknown one', () => {
    const draft = createDefaultProject();
    expect(normalizeProject({ ...draft, cave: { ...draft.cave, crystal: 'cheese' } }).cave.crystal).toBe(CAVE_LOOK.crystal);
  });
});
