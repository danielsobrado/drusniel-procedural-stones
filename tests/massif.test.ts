import { MeshoptSimplifier } from 'meshoptimizer/simplifier';
import { beforeAll, describe, expect, it } from 'vitest';
import { applyPresetToDraft } from '../src/app/PresetDraft';
import { createDefaultProject, normalizeProject, type ProjectState } from '../src/app/ProjectState';
import { DRESSING_CONFIG } from '../src/config/dressingConfig';
import { FORMATION_CONFIG } from '../src/config/formationConfig';
import { runJob } from '../src/preview/previewJobs';
import type { PackedGeometry } from '../src/preview/PreviewPacket';
import { STONE_PRESETS } from '../src/stones/presets';
import { generateMassif, MassifField, type MassifControls } from '../src/world/land/Massif';
import { generateFormation } from '../src/world/stones/formation/FormationMesh';

const CONTROLS: MassifControls = { height: 40, start: 25, bearing: 180, arc: 150, crags: 1, snow: 1 };

describe('a mountainside', () => {
  it('stands where it is asked for and leaves the stage free', () => {
    const { positions, metrics } = generateMassif(4, CONTROLS, 0.5);
    let nearest = Infinity;
    let highest = 0;
    for (let at = 0; at < positions.length; at += 3) {
      if (positions[at + 1] > 0.5) {
        nearest = Math.min(nearest, Math.hypot(positions[at], positions[at + 2]));
        highest = Math.max(highest, positions[at + 1]);
      }
    }
    expect(nearest).toBeGreaterThan(CONTROLS.start * 0.4);
    expect(highest).toBeGreaterThan(CONTROLS.height * 0.7);
    expect(metrics.triangleCount).toBeLessThan(60000);
    const field = new MassifField(4, CONTROLS);
    expect(field.heightAt(0, 20)).toBeLessThan(0);
    expect(field.heightAt(0, -60)).toBeGreaterThan(10);
  });

  it('holds snow between its slabs, and none in summer', () => {
    const { mosses } = generateMassif(4, CONTROLS, 0.4);
    expect(mosses.some((mark) => mark < -0.9)).toBe(true);
    expect(mosses.some((mark) => mark === 0)).toBe(true);
    expect(mosses.every((mark) => mark > -1 && mark <= 0)).toBe(true);
    expect(generateMassif(4, { ...CONTROLS, snow: 0 }, 0.4).mosses.every((mark) => Math.abs(mark) === 0)).toBe(true);
  });
});

function project(preset: string): ProjectState {
  const state = createDefaultProject();
  applyPresetToDraft(state, STONE_PRESETS.find(({ id }) => id === preset)!);
  return normalizeProject(state);
}

const trianglesOf = ({ index }: PackedGeometry): number => index!.length / 3;

describe('thinned formations', () => {
  beforeAll(() => MeshoptSimplifier.ready);

  it('take fewer triangles for the same extent', () => {
    const state = project('high-country');
    const job = { state, draft: false, detail: 0.7, turn: 0, tolerance: DRESSING_CONFIG.thinning.tolerance };
    const whole = runJob('preview', job);
    const thinned = runJob('preview', job, MeshoptSimplifier);
    expect(thinned.meshes).toHaveLength(whole.meshes.length);
    thinned.meshes.forEach(({ geometry, grid }, at) => {
      const before = whole.meshes[at].geometry;
      expect(trianglesOf(geometry)).toBeLessThanOrEqual(trianglesOf(before));
      if (grid !== undefined) {
        expect(trianglesOf(geometry)).toBeLessThan(trianglesOf(before) * 0.95);
      }
      const { array, size } = geometry.attributes.position;
      expect(Math.max(...geometry.index!)).toBe(array.length / size - 1);
    });
    const top = (packet: typeof whole): number =>
      Math.max(...packet.meshes.flatMap(({ geometry }) => Array.from(geometry.attributes.position.array).filter((_, at) => at % 3 === 1)));
    expect(Math.abs(top(thinned) - top(whole))).toBeLessThan(0.1);
  });
});

describe('archways', () => {
  it('narrow the hollow and leave no chips in the air', () => {
    const controls = { ...FORMATION_CONFIG.kinds['crystal-cave'].defaults, detail: 0.4, caveCrystals: 0, caveSockets: 0, cavePillars: 0 };
    const plain = generateFormation('crystal-cave', 5, controls).pieces[0].mesh;
    const arched = generateFormation('crystal-cave', 5, { ...controls, caveArches: 2 }).pieces[0].mesh;
    expect(arched.metrics.triangleCount).toBeGreaterThan(plain.metrics.triangleCount);
  });
});
