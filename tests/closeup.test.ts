import { describe, expect, it } from 'vitest';
import { DRESSING_CONFIG, USUAL_MESH } from '../src/config/dressingConfig';
import { FORMATION_CONFIG, type FormationControls } from '../src/config/formationConfig';
import { createDefaultProject, minedKey, normalizeProject } from '../src/app/ProjectState';
import { splitCreases } from '../src/world/stones/formation/CreaseNormals';
import { generateFormation, type Formation } from '../src/world/stones/formation/FormationMesh';

const build = (id: 'granite-tor' | 'crystal-cave', changes: Partial<FormationControls>): Formation =>
  generateFormation(id, 3, { ...FORMATION_CONFIG.kinds[id].defaults, detail: 0.3, ...changes });
const fingerprints = ({ pieces }: Formation): number[] => pieces.map(({ mesh }) => mesh.metrics.fingerprint);

describe('rock seen from close by', () => {
  it('turns a lone triangle towards the faces round it', () => {
    // A flat grid of 4 by 4 squares, one half of whose middle square is said to face aside.
    const side = 5;
    const positions = Array.from({ length: side * side }, (_, at) => [at % side, 0, Math.floor(at / side)]).flat();
    const indices: number[] = [];
    for (let row = 0; row < side - 1; row += 1) {
      for (let column = 0; column < side - 1; column += 1) {
        const at = row * side + column;
        indices.push(at, at + side, at + 1, at + 1, at + side, at + side + 1);
      }
    }
    const facings = Array.from({ length: indices.length }, (_, at) => (at % 3 === 1 ? 1 : 0));
    facings.splice(20 * 3, 3, 1, 0, 0);
    const { normals, ridge } = splitCreases({ positions, indices, facings });
    expect(normals.length).toBe(positions.length);
    normals.forEach((value, at) => expect(value).toBeCloseTo(at % 3 === 1 ? 1 : 0, 5));
    expect(Math.max(...ridge)).toBe(0);
  });

  it('has a density of its own, which follows the quality unless one is chosen', () => {
    const project = createDefaultProject();
    expect(project.surface.mesh).toBe(USUAL_MESH);
    expect(DRESSING_CONFIG.meshes[USUAL_MESH].detail).toBeUndefined();
    project.surface.mesh = 'fine';
    expect(normalizeProject(JSON.parse(JSON.stringify(project))).surface.mesh).toBe('fine');
    expect(normalizeProject({ ...JSON.parse(JSON.stringify(project)), surface: { ...project.surface, mesh: 'none' } }).surface.mesh).toBe(USUAL_MESH);
  });
});

describe('broken cliffs', () => {
  it('step back in shoulders and are cut by gullies', () => {
    const plain = fingerprints(build('granite-tor', {}));
    for (const change of [{ terraces: 0.8 }, { gullies: 0.8 }, { benches: 0.8 }]) {
      expect(fingerprints(build('granite-tor', change))).not.toEqual(plain);
    }
    /** Share of the rock that lies level or stands upright, where a dome has every slope alike. */
    const decided = (formation: Formation): number => {
      const [{ mesh: { positions, indices } }] = formation.pieces;
      let [sum, whole] = [0, 0];
      for (let face = 0; face < indices.length; face += 3) {
        const [a, b, c] = [0, 1, 2].map((corner) => indices[face + corner] * 3);
        const u = [0, 1, 2].map((axis) => positions[b + axis] - positions[a + axis]);
        const v = [0, 1, 2].map((axis) => positions[c + axis] - positions[a + axis]);
        const normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        const area = Math.hypot(...normal);
        whole += area;
        sum += Math.abs(normal[1]) / (area || 1) > 0.9 || Math.abs(normal[1]) / (area || 1) < 0.35 ? area : 0;
      }
      return sum / whole;
    };
    expect(decided(build('granite-tor', { terraces: 1 }))).toBeGreaterThan(decided(build('granite-tor', {})));
  });

  it('differ in tone from block to block', () => {
    /** Spread of tones over steep faces. */
    const spread = (formation: Formation): number => {
      const { normals, tones } = formation.pieces[0].mesh;
      const steep = Array.from(tones).filter((_, vertex) => Math.abs(normals[vertex * 3 + 1]) < 0.3);
      const mean = steep.reduce((sum, tone) => sum + tone, 0) / steep.length;
      return Math.sqrt(steep.reduce((sum, tone) => sum + (tone - mean) ** 2, 0) / steep.length);
    };
    expect(spread(build('granite-tor', { benches: 1 }))).toBeGreaterThan(spread(build('granite-tor', {})));
  });

  it('break into blocks whose tops and undersides stand out from the wall', () => {
    /** Area of the rock halfway up that looks down, as it does under a ledge. */
    const overhung = (formation: Formation): number => {
      const { positions, indices } = formation.pieces[0].mesh;
      let sum = 0;
      for (let face = 0; face < indices.length; face += 3) {
        const [a, b, c] = [0, 1, 2].map((corner) => indices[face + corner] * 3);
        const u = [0, 1, 2].map((axis) => positions[b + axis] - positions[a + axis]);
        const v = [0, 1, 2].map((axis) => positions[c + axis] - positions[a + axis]);
        const normal = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        const area = Math.hypot(...normal);
        const high = positions[a + 1] > formation.height * 0.25 && positions[a + 1] < formation.height * 0.85;
        sum += high && normal[1] / (area || 1) < -0.5 ? area / 2 : 0;
      }
      return sum;
    };
    expect(overhung(build('granite-tor', { benches: 1 }))).toBeGreaterThan(overhung(build('granite-tor', {})) * 1.5);
  });

  it('leave the damage of older rocks valid', () => {
    const project = createDefaultProject();
    expect(minedKey(project)).not.toMatch(/terraces|gullies|benches|caveSockets/);
  });
});

describe('crystal caves', () => {
  it('bed their great crystals in broken rock and rib their pillars', () => {
    const bare = build('crystal-cave', { caveSockets: 0, cavePillarRibs: 0, cavePillars: 2 });
    const bedded = build('crystal-cave', { caveSockets: 1, cavePillarRibs: 0, cavePillars: 2 });
    expect(bedded.pieces.length).toBe(bare.pieces.length + 1);
    const flow = ({ pieces: [{ mesh }] }: Formation): number => Array.from(mesh.ice!).filter((value, at) => at % 2 === 1 && value > 0.1).length;
    expect(flow(bare)).toBe(0);
    expect(flow(build('crystal-cave', { cavePillarRibs: 1, cavePillars: 2 }))).toBeGreaterThan(50);
  });
});
