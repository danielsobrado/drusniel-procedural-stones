import { IcosahedronGeometry } from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { describe, expect, it } from 'vitest';
import { nearestVertex } from '../src/sculpt/SculptBrush';
import { decodeSculpt, encodeSculpt } from '../src/sculpt/SculptCodec';
import { applyPull, centreOfGravity, findLumps, type Grip, type Pull } from '../src/sculpt/SculptPull';

/** A long rock that stands on the ground. */
function rock(): { positions: Float32Array; indices: Uint16Array } {
  const geometry = new IcosahedronGeometry(1, 12);
  geometry.deleteAttribute('normal');
  geometry.deleteAttribute('uv');
  const whole = mergeVertices(geometry.scale(2, 1, 1).translate(0, 1, 0));
  return { positions: Float32Array.from(whole.getAttribute('position').array), indices: Uint16Array.from(whole.index!.array) };
}

const { positions, indices } = rock();
const pulled = (grip: Grip, travel: Pull['travel'], reach = 0.5, symmetry = false): Float32Array => {
  const target = positions.slice();
  applyPull(target, positions, { grip, travel, reach, symmetry });
  return target;
};
const moved = (after: Float32Array): number =>
  Array.from({ length: positions.length / 3 }, (_, vertex) => vertex * 3).filter((at) => Math.hypot(after[at] - positions[at], after[at + 1] - positions[at + 1], after[at + 2] - positions[at + 2]) > 0.05).length;
const volume = (at: Float32Array): number => {
  let sum = 0;
  for (let face = 0; face < indices.length; face += 3) {
    const [a, b, c] = [0, 1, 2].map((corner) => [0, 1, 2].map((axis) => at[indices[face + corner] * 3 + axis]));
    sum += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
  }
  return sum;
};

describe('masses of a rock', () => {
  it('lie apart, and are the same every time', () => {
    const lumps = findLumps({ positions, indices }, 6);
    expect(lumps).toHaveLength(6);
    expect(findLumps({ positions, indices }, 6)).toEqual(lumps);
    for (const { centre, size } of lumps) {
      expect(size).toBeGreaterThan(0.2);
      expect(Math.min(...lumps.filter((other) => other.centre !== centre).map((other) => Math.hypot(...other.centre.map((value, axis) => value - centre[axis]))))).toBeGreaterThan(0.6);
    }
  });

  it('move as a whole, and leave the far side alone', () => {
    const lumps = findLumps({ positions, indices }, 6);
    const index = lumps.reduce((best, { centre }, at) => (centre[0] > lumps[best].centre[0] ? at : best), 0);
    const after = pulled({ kind: 'lump', lumps, index }, [1, 0, 0]);
    const [tip, back] = [nearestVertex(positions, [2, 1, 0]) * 3, nearestVertex(positions, [-2, 1, 0]) * 3];
    expect(after[tip] - positions[tip]).toBeGreaterThan(0.9);
    expect(after[back] - positions[back]).toBeLessThan(0.02);
  });

  it('take more of the rock along with a longer reach', () => {
    const lumps = findLumps({ positions, indices }, 6);
    const near = moved(pulled({ kind: 'lump', lumps, index: 0 }, [0, 0.5, 0], 0.1));
    expect(moved(pulled({ kind: 'lump', lumps, index: 0 }, [0, 0.5, 0], 1.5))).toBeGreaterThan(near * 1.3);
  });
});

describe('the centre of gravity', () => {
  const centre = centreOfGravity({ positions, indices });
  const grip: Grip = { kind: 'gravity', centre, foot: 0 };

  it('is found', () => {
    [0, 1, 0].forEach((value, axis) => expect(centre[axis]).toBeCloseTo(value, 3));
  });

  it('goes where it is pulled while the foot stays', () => {
    const after = pulled(grip, [0.4, 0, 0]);
    expect(centreOfGravity({ positions: after, indices })[0]).toBeCloseTo(0.4, 2);
    const foot = nearestVertex(positions, [0, 0, 0]) * 3;
    expect(after[foot]).toBeCloseTo(positions[foot], 2);
  });

  it('keeps the volume when it is raised or pressed', () => {
    for (const rise of [-0.4, 0.8]) {
      const after = pulled(grip, [0, rise, 0]);
      expect(centreOfGravity({ positions: after, indices })[1]).toBeCloseTo(1 + rise, 2);
      expect(volume(after)).toBeCloseTo(volume(positions), 2);
    }
  });
});

describe('a grabbed area', () => {
  it('grows with the reach, from the same start', () => {
    const grip: Grip = { kind: 'area', centre: [2, 1, 0] };
    expect(moved(pulled(grip, [0.5, 0, 0], 2))).toBeGreaterThan(moved(pulled(grip, [0.5, 0, 0], 0.5)) * 2);
  });

  it('is mirrored, and the middle goes no farther than it is pulled', () => {
    const after = pulled({ kind: 'area', centre: [0, 2, 0] }, [0, 0.5, 0], 0.8, true);
    const top = nearestVertex(positions, [0, 2, 0]) * 3;
    expect(after[top + 1] - positions[top + 1]).toBeLessThanOrEqual(0.5 + 1e-6);
    const sides = pulled({ kind: 'area', centre: [2, 1, 0] }, [0.5, 0, 0], 0.8, true);
    const [right, left] = [nearestVertex(positions, [2, 1, 0]) * 3, nearestVertex(positions, [-2, 1, 0]) * 3];
    expect(sides[right] - positions[right]).toBeCloseTo(positions[left] - sides[left], 3);
  });
});

describe('stored edits', () => {
  it('hold pulls of any length', () => {
    const offsets = Float32Array.from([0, 12.5, -8, 0.001, 0, 3]);
    const layer = encodeSculpt('key', offsets);
    decodeSculpt(layer, 'key', 2)!.forEach((value, at) => expect(value).toBeCloseTo(offsets[at], 3));
    expect(encodeSculpt('key', Float32Array.from([0, 1, 2]))).not.toHaveProperty('step');
  });
});
