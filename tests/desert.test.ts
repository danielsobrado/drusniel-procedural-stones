import { describe, expect, it } from 'vitest';
import { FORMATION_CONFIG, FORMATION_IDS, type FormationControls, type FormationId } from '../src/config/formationConfig';
import { DESERT_PRESETS } from '../src/stones/presets/desert';
import { latticeOf } from '../src/world/stones/formation/DistanceLattice';
import { generateFormation, generateFormationPiece, type Formation } from '../src/world/stones/formation/FormationMesh';
import { FLUSH, foldFacets, FractureField } from '../src/world/stones/formation/Fracture';
import { planFormation } from '../src/world/stones/formation/FormationLayout';
import { windDepth, windReach, type WindRelief } from '../src/world/stones/formation/WindRelief';

const SEED = 3;
const FAR = FORMATION_CONFIG.mesh.farDetail;
const NEAR_BUDGET = 165000;
const BUILD_TIMEOUT = 240_000;

/** Meshes of the kinds that wind does not carve, at far detail. */
const ESTABLISHED: Readonly<Partial<Record<FormationId, readonly number[]>>> = {
  'hero-cliff': [3026754649, 3079890778, 4114650566, 2644780764, 422168246, 1503660182, 203255254, 3484169895, 2160769759, 1781748086, 3589036292, 3283631034, 2865253515, 3610666369, 1982865190, 2182992183],
  'spire-group': [3614943291, 2086304371, 1088008738],
  'basalt-columns': [4184879087, 1995190627, 2144129381, 4277935586],
  'mossy-ledges': [2033178432, 1373606062, 1345526121, 1677072774, 2186681640, 1522476006, 2467559117, 2177085865, 1853484948, 1344831881, 1681332362, 3452021865, 2219960337],
  'granite-tor': [3606337728, 800400278, 436990575, 856120462, 3979899910, 881770630, 202951545, 1792450065, 2239803558, 2273641580]
};

const DESERT_KINDS = DESERT_PRESETS.map(({ archetype }) => archetype as FormationId);

function build(id: FormationId, changes: Partial<FormationControls> = {}): Formation {
  return generateFormation(id, SEED, { ...FORMATION_CONFIG.kinds[id].defaults, detail: FAR, ...changes });
}

const fingerprints = ({ pieces }: Formation): number[] => pieces.map(({ mesh }) => mesh.metrics.fingerprint);

describe('wind-carved rock', { timeout: BUILD_TIMEOUT }, () => {
  it.each(Object.keys(ESTABLISHED) as FormationId[])('leaves the meshes of %s as they are', (id) => {
    expect(fingerprints(build(id))).toEqual(ESTABLISHED[id]);
  });

  it.each(DESERT_KINDS)('changes %s with every wind control', (id) => {
    const { bedding, undercut, overhang, pockets } = FORMATION_CONFIG.kinds[id].defaults;
    const plain = fingerprints(build(id));
    for (const change of [
      { bedding: bedding + 0.2 },
      { bedThickness: 2 },
      { undercut: undercut + 0.5 },
      { pockets: pockets + 0.4 }
    ]) {
      expect(fingerprints(build(id, change))).not.toEqual(plain);
    }
    const heads = planFormation(id, SEED).bodies.some(({ shafts }) => shafts.some(({ waist }) => (waist?.overhang ?? 0) > 0));
    if (heads) {
      expect(fingerprints(build(id, { overhang: overhang + 0.5 }))).not.toEqual(plain);
    }
  });

  it.each(DESERT_KINDS)('changes %s with every fracture control', (id) => {
    const plain = fingerprints(build(id));
    for (const change of [{ fracture: 0.4 }, { jointSpacing: 3.1 }, { jointHeight: 2.6 }, { cracks: 1 }]) {
      expect(fingerprints(build(id, change))).not.toEqual(plain);
    }
  });

  it.each(DESERT_KINDS)('keeps %s within the near budget', (id) => {
    const { pieces } = generateFormation(id, SEED);
    expect(pieces.reduce((sum, { mesh }) => sum + mesh.metrics.triangleCount, 0)).toBeLessThan(NEAR_BUDGET);
  });

  it('carves towers of other kinds on request', () => {
    const plain = fingerprints(build('hero-cliff'));
    for (const change of [{ bedding: 0.3 }, { undercut: 0.5 }, { overhang: 0.5 }, { pockets: 0.3 }, { arches: 1 }]) {
      expect(fingerprints(build('hero-cliff', change))).not.toEqual(plain);
    }
  });

  it('opens as many holes as asked for', () => {
    const holes = (arches: number): number =>
      planFormation('wind-arches', SEED, { ...FORMATION_CONFIG.kinds['wind-arches'].defaults, arches }).bodies
        .flatMap((body) => body.holes ?? []).length;
    expect([0, 1, 2].map(holes)).toEqual([0, 1, 2]);
  });

  it.each(DESERT_KINDS)('changes %s with how calm, round and coloured its beds are', (id) => {
    const plain = fingerprints(build(id));
    const streams = ({ pieces }: Formation): number[] => pieces.map(({ mesh }) => mesh.minerals.reduce((sum, value) => sum + value, 0));
    expect(fingerprints(build(id, { calm: 0 }))).not.toEqual(plain);
    expect(fingerprints(build(id, { bedRound: 0 }))).not.toEqual(plain);
    expect(streams(build(id, { bedTint: 0 }))).not.toEqual(streams(build(id)));
  });

  it('gathers breaks at crowns and feet once faces are calm', () => {
    const calm = { amount: 1, patch: 5, crown: [1, 0.6], foot: [1, 0.6], fade: 0.2 } as const;
    const relief = { seed: 5, depth: 0.7, spacing: 1.5, height: 5, turn: 1, firm: 0.4 };
    const meanAt = (field: FractureField, below: number): number => {
      let sum = 0;
      for (let step = 0; step < 400; step += 1) {
        field.moveTo(step * 0.7, 4, step * 0.31);
        sum += field.brokenness(1, below, 9);
      }
      return sum / 400;
    };
    const field = new FractureField({ ...relief, calm }, undefined);
    expect(meanAt(field, 0)).toBeGreaterThan(meanAt(field, 5) + 0.3);
    expect(meanAt(new FractureField(relief, undefined), 5)).toBe(1);
  });

  it.each(FORMATION_IDS)('gives %s a leading piece of its own', (id) => {
    const mesh = generateFormationPiece(id, SEED);
    expect(mesh.indices.length).toBeGreaterThan(0);
    expect(mesh.positions.every(Number.isFinite)).toBe(true);
  });

  it('keeps far scenery out of the size of a scene', () => {
    const { masses = [] } = FORMATION_CONFIG.kinds['red-basin'];
    const farthest = Math.max(...masses.map(({ at }) => Math.hypot(...at)));
    expect(build('red-basin').radius).toBeLessThan(farthest * 0.7);
  });

  it('reads smooth distances from a lattice', () => {
    const plane = (x: number, y: number, z: number): number => x * 0.6 + y * 0.8 - z * 0.1;
    const read = latticeOf(plane, 0.4);
    expect(read(-3.13, 2.71, 5.09)).toBeCloseTo(plane(-3.13, 2.71, 5.09), 6);
  });

  it('leaves rock whole unless fractures are asked for', () => {
    for (const id of Object.keys(ESTABLISHED) as FormationId[]) {
      expect(FORMATION_CONFIG.kinds[id].defaults.fracture).toBe(0);
    }
    const whole = planFormation('red-basin', SEED, { ...FORMATION_CONFIG.kinds['red-basin'].defaults, fracture: 0 });
    expect(whole.bodies.every(({ relief }) => relief.fracture === undefined)).toBe(true);
  });

  it('keeps roofs that hang on other rock', () => {
    const { defaults, masses = [] } = FORMATION_CONFIG.kinds['wind-arches'];
    const roof = Math.max(...masses.map(({ rise }) => rise[1]));
    expect(generateFormation('wind-arches', SEED, { ...defaults, detail: FAR }).height).toBeGreaterThan(roof * 0.9);
  });

  it('reaches zero wherever the surface of broken blocks passes', () => {
    const relief = { seed: 5, depth: 0.7, spacing: 1.5, height: 5, turn: 1, firm: 0.4 };
    const field = new FractureField(relief, undefined);
    const step = 0.002;
    let crossings = 0;
    for (let line = 0; line < 40; line += 1) {
      let before = 0;
      for (let x = 0; x < 12; x += step) {
        field.moveTo(x, 1.3 + line * 0.21, line * 0.37);
        field.settle();
        const own = field.facets[0].joint - 0.3;
        const distance = foldFacets(field, ({ joint }) => joint - 0.3);
        expect(distance * own).toBeGreaterThanOrEqual(0);
        if (x > 0 && before < 0 !== distance < 0) {
          expect(Math.max(Math.abs(before), Math.abs(distance))).toBeLessThan(FLUSH + step * 2);
          crossings += 1;
        }
        before = distance;
      }
    }
    expect(crossings).toBeGreaterThan(100);
  });

  it('never carves deeper than it says', () => {
    const wind: WindRelief = { seed: 5, bedding: 0.4, bedThickness: 0.9, dipX: 0.04, dipZ: 0, pockets: 0.3, pocketSize: 0.6 };
    for (let step = 0; step < 4000; step += 1) {
      const depth = windDepth(((step * 0.618) % 1) * 20, ((step * 0.414) % 1) * 12, ((step * 0.732) % 1) * 20, wind);
      expect(depth).toBeGreaterThanOrEqual(0);
      expect(depth).toBeLessThanOrEqual(windReach(wind));
    }
  });
});
