import { describe, expect, it } from 'vitest';
import { createRockRecipe, decodePiece, generateRockScene, piecesNeeded, type PieceGeometry, type PieceSet, type RockScene } from '../src/library';
import { isFormationId } from '../src/config/formationConfig';
import { PIECE_CONFIG } from '../src/config/pieceConfig';
import { runJob } from '../src/preview/previewJobs';
import { applyPresetToDraft } from '../src/app/PresetDraft';
import { createDefaultProject, normalizeProject } from '../src/app/ProjectState';
import { composeRocks } from '../src/stones/RockComposition';
import { STONE_PRESETS } from '../src/stones/presets';
import { levelsWithin } from '../src/world/stones/pieces/Cladding';
import { prepareFormation, type PreparedFormation } from '../src/world/stones/pieces/PieceFormation';
import { SmoothSurface } from '../src/world/stones/pieces/SurfaceWrap';
import { holeDistance } from '../src/world/stones/formation/WindRelief';
import { planFormation } from '../src/world/stones/formation/FormationLayout';

const KIT = ['layeredFace', 'crackedCliff', 'squareBlock', 'rustBoulder', 'flatStone'];

/** Triangles of a grid of points, coarser with a larger step. */
function gridLevel(columns: number, rows: number, step: number, closed: boolean): Uint16Array {
  const indices: number[] = [];
  for (let row = 0; row + step < rows; row += step) {
    for (let column = 0; column < (closed ? columns : columns - step); column += step) {
      const next = (column + step) % columns;
      const [a, b, c, d] = [row * columns + column, row * columns + next, (row + step) * columns + next, (row + step) * columns + column];
      indices.push(a, b, c, a, c, d);
    }
  }
  return Uint16Array.from(indices);
}

/** A bumpy open panel that looks towards +z, or a bumpy closed drum. */
function madePiece(face: boolean, wide: number): PieceGeometry {
  const [columns, rows] = face ? [49, 25] : [32, 17];
  const positions: number[] = [];
  const colors: number[] = [];
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const [u, v] = [column / (face ? columns - 1 : columns), row / (rows - 1)];
      const bump = Math.sin(u * 23) * Math.sin(v * 17) * 0.08;
      if (face) {
        positions.push((u - 0.5) * wide, v, bump);
      } else {
        const [angle, reach] = [u * Math.PI * 2, (0.5 + bump) * Math.sqrt(1 - (v * 2 - 1) ** 2 * 0.98)];
        positions.push(Math.sin(angle) * reach * wide, v, Math.cos(angle) * reach);
      }
      colors.push(120 + Math.round(bump * 400), 100, 80);
    }
  }
  return {
    positions: Float32Array.from(positions),
    colors: Uint8Array.from(colors),
    levels: [1, 2, 4, 8].map((step) => gridLevel(columns, rows, step, !face))
  };
}

const pieces: PieceSet = Object.fromEntries(
  Object.entries(PIECE_CONFIG.pieces).map(([key, { role }], index) => [key, madePiece(role === 'face', 1.2 + (index % 4) * 0.4)])
);

function build(preset: string, source: object = {}, detail = 1): RockScene {
  return generateRockScene(createRockRecipe(preset, { source: { kind: 'pieces', pieces: KIT, ...source } }), { pieces, detail });
}

const prints = ({ parts }: RockScene, place?: number): number[] =>
  parts.filter((part) => place === undefined || part.place === place).map(({ mesh }) => mesh.metrics.fingerprint);

const triangles = ({ parts }: RockScene): number => parts.reduce((sum, { mesh }) => sum + mesh.metrics.triangleCount, 0);

describe('rocks from detail pieces', () => {
  it('are the same for the same recipe and change with its seed', () => {
    const first = prints(build('red-basin'));
    expect(prints(build('red-basin'))).toEqual(first);
    expect(prints(build('red-basin', { seed: 9 }))).not.toEqual(first);
  });

  it('carry the place of their rock into the preview', () => {
    const state = createDefaultProject();
    applyPresetToDraft(state, STONE_PRESETS.find(({ id }) => id === 'cracked-collection')!);
    state.source = { ...state.source, kind: 'pieces', pieces: KIT };
    const { meshes } = runJob('preview', { state: normalizeProject(state), draft: false, detail: 1, turn: 0, pieces });
    expect(meshes.map(({ place }) => place)).toEqual(meshes.map((_, index) => index));
    expect(build('red-basin').parts.every(({ place }) => place !== undefined)).toBe(true);
  });

  it.each(['red-basin', 'cracked-collection'])('change one rock of %s and leave the others', (preset) => {
    const before = build(preset);
    const after = build(preset, { scope: 'rock', rocks: { 1: { pieces: ['blockWall', 'saddleRock'], seed: 5 } } });
    const places = [...new Set(before.parts.map(({ place }) => place))];
    expect(places.length).toBeGreaterThan(2);
    for (const place of places) {
      if (place === 1) {
        expect(prints(after, place)).not.toEqual(prints(before, place));
      } else {
        expect(prints(after, place)).toEqual(prints(before, place));
        expect(after.parts.filter((part) => part.place === place).map(({ position }) => position))
          .toEqual(before.parts.filter((part) => part.place === place).map(({ position }) => position));
      }
    }
  });

  it('keep arches open', () => {
    const recipe = createRockRecipe('wind-arches');
    const { bodies } = planFormation('wind-arches', recipe.seed, recipe.formation);
    const holes = bodies.flatMap((body, place) => (body.holes ?? []).map((hole) => ({ hole, place, seed: body.relief.seed })));
    expect(holes.length).toBeGreaterThan(0);
    let deepest = 0;
    for (const { mesh, role, place } of build('wind-arches').parts) {
      if (role === 'rubble') {
        continue;
      }
      for (let at = 0; at < mesh.positions.length; at += 3) {
        const [x, y, z] = [mesh.positions[at], mesh.positions[at + 1], mesh.positions[at + 2]];
        for (const { hole, seed, place: owner } of holes) {
          // Boulders may lie at the feet of an arch, and other rock before and behind it.
          if (owner === place && y > hole.y && Math.abs(z - hole.z) < 2) {
            deepest = Math.max(deepest, -holeDistance(x, y, z, hole, seed) / Math.min(hole.halfWidth, hole.halfHeight));
          }
        }
      }
    }
    expect(deepest).toBeLessThan(0.8);
  });

  it('stay within their triangles and need fewer at a lower detail', () => {
    const high = triangles(build('red-basin'));
    expect(high).toBeLessThan(500000);
    expect(triangles(build('red-basin', {}, 0.4))).toBeLessThan(high);
  });

  it('weigh about half and a fifth at the usual coarser levels, with the same rocks in the same places', () => {
    const levels = [1, 0.5, 0.25].map((detail) => build('red-basin', {}, detail));
    const [near, middle, far] = levels.map(triangles);
    expect(middle / near).toBeGreaterThan(0.3);
    expect(middle / near).toBeLessThan(0.6);
    expect(far / near).toBeGreaterThan(0.1);
    expect(far / near).toBeLessThan(0.32);
    const boxes = levels.map(({ parts }) => {
      const tops = new Map<number, number>();
      for (const { place = -1, role, mesh: { positions } } of parts.filter((part) => part.role !== 'rubble')) {
        expect(role).toBeDefined();
        for (let at = 1; at < positions.length; at += 3) {
          tops.set(place, Math.max(tops.get(place) ?? 0, positions[at]));
        }
      }
      return tops;
    });
    for (const coarse of boxes.slice(1)) {
      expect([...coarse.keys()].sort()).toEqual([...boxes[0].keys()].sort());
      // Relief may go from the top of a rock, never a part of the rock itself.
      coarse.forEach((top, place) => expect(Math.abs(top / boxes[0].get(place)! - 1), `rock ${place}`).toBeLessThan(0.12));
    }
    levels.slice(1).forEach(({ radius }) => expect(Math.abs(radius / levels[0].radius - 1)).toBeLessThan(0.05));
  });

  it('are the same at a coarser level whether or not a nearer one was built first', () => {
    const recipe = createRockRecipe('red-basin', { source: { kind: 'pieces', pieces: KIT } });
    const at = (detail: number, prepared: PreparedFormation): number[] =>
      composeRocks(recipe, { pieces, prepared, detail }).rocks.map(({ mesh }) => mesh.metrics.fingerprint);
    const fresh = (): PreparedFormation => prepareFormation('red-basin', recipe.seed, recipe.formation);
    const shared = fresh();
    at(1, shared);
    expect(at(0.5, shared)).toEqual(at(0.5, fresh()));
  });

  it('keep far levels as a last resort', () => {
    const rock = { counts: [1000, 300, 100, 30], area: 1 };
    expect(levelsWithin([rock], 1000)).toEqual([0]);
    expect(levelsWithin([rock, { ...rock, area: 9 }], 400)).toEqual([2, 1]);
    expect(levelsWithin([rock, rock], 200)).toEqual([2, 2]);
    expect(levelsWithin([rock, rock], 60)).toEqual([3, 3]);
  });

  it('lay the same rock over joints that are bridged as over closed ones', () => {
    // Two blocks, half a metre deep and a hand apart.
    const distance = (x: number, y: number, z: number): number =>
      Math.max(0.1 - Math.abs(x), Math.abs(x) - 3, y - 3, Math.abs(z) - 1);
    const bounds = { min: [-3, 0, -1], max: [3, 3, 1] } as const;
    const inJoint = (bridge: number): number => new SmoothSurface(distance, bounds, 0.1, 0, 3, bridge).distance(0, 1.5, 0);
    expect(inJoint(0)).toBeGreaterThan(0);
    expect(inJoint(0.8)).toBeLessThan(-0.05);
    expect(Math.abs(new SmoothSurface(distance, bounds, 0.1, 0, 3, 0.8).distance(1.5, 1.5, 1))).toBeLessThan(0.05);
  });

  it('keep clear of reserved space', () => {
    const recipe = createRockRecipe('red-basin', { source: { kind: 'pieces', pieces: KIT } });
    // A corridor along the front, two metres to each side of z = 5.
    const reserved = (_x: number, _y: number, z: number): number => Math.abs(z - 5) - 2;
    const intruders = (options: object): number =>
      composeRocks(recipe, { pieces, prepared, ...options }).rocks
        .filter(({ mesh }) => mesh.scanGains !== undefined)
        .reduce((sum, { mesh: { positions } }) => {
          let count = sum;
          for (let at = 0; at < positions.length; at += 3) {
            const away = reserved(positions[at], positions[at + 1], positions[at + 2]);
            const under = prepared.bodies.some(({ surface }) => surface.distance(positions[at], positions[at + 1], positions[at + 2]) < 0.08);
            count += away < -0.05 && !under ? 1 : 0;
          }
          return count;
        }, 0);
    const prepared = prepareFormation('red-basin', recipe.seed, recipe.formation);
    expect(intruders({})).toBeGreaterThan(0);
    expect(intruders({ reserved })).toBe(0);
  });

  it('name the pieces that a host has not supplied', () => {
    const recipe = createRockRecipe('meadow-boulder', { source: { kind: 'pieces', pieces: ['squareBlock', 'flatStone'] } });
    expect(piecesNeeded(recipe.source)).toEqual(['squareBlock', 'flatStone']);
    expect(() => generateRockScene(recipe)).toThrow(/"squareBlock", "flatStone".*"pieces" option/u);
    expect(() => generateRockScene(recipe, { pieces: { squareBlock: pieces.squareBlock } })).toThrow(/of "flatStone" in/u);
  });

  it('build single rocks from any kit, even one of faces alone', () => {
    for (const kit of [['rustBoulder'], ['layeredFace']]) {
      const [part] = build('meadow-boulder', { pieces: kit }).parts;
      expect(part.place).toBe(0);
      expect(part.mesh.metrics.triangleCount).toBeGreaterThan(100);
      expect(part.mesh.normals.every(Number.isFinite)).toBe(true);
    }
  });

  it('take the palette at colour 0 and the scan at colour 1', () => {
    const colorsAt = (colour: number): Float32Array => build('meadow-boulder', { colour }).parts[0].surface.colors;
    const { mesh } = build('meadow-boulder', { colour: 1 }).parts[0];
    expect(build('meadow-boulder', { colour: 0 }).parts[0].mesh.scanGains!.every((gain) => gain === 1)).toBe(true);
    colorsAt(1).forEach((value, at) => expect(Math.abs(value - mesh.scanColors![at])).toBeLessThan(1e-5));
  });
});

describe('the procedural source', () => {
  it('does not change with a kit, and never asks for pieces', () => {
    for (const { id, archetype, mode } of STONE_PRESETS.filter(({ archetype }) => !isFormationId(archetype)).slice(0, 4)) {
      const plain = createRockRecipe(id);
      expect(plain.source.kind, `${archetype} ${mode}`).toBe('procedural');
      expect(prints(generateRockScene(createRockRecipe(id, { source: { pieces: ['blockWall'], seed: 77 } })))).toEqual(prints(generateRockScene(plain)));
    }
  });
});

describe('decodePiece', () => {
  it('reads quantised positions, colours and shared levels', () => {
    const json = JSON.stringify({
      nodes: [{ mesh: 0, scale: [2, 2, 2] }, { mesh: 1, scale: [2, 2, 2] }],
      meshes: [2, 3].map((indices) => ({ primitives: [{ attributes: { POSITION: 0, COLOR_0: 1 }, indices }] })),
      accessors: [
        { bufferView: 0, componentType: 5122, normalized: true, count: 4, type: 'VEC3' },
        { bufferView: 1, componentType: 5121, normalized: true, count: 4, type: 'VEC4' },
        { bufferView: 2, componentType: 5123, count: 6, type: 'SCALAR' },
        { bufferView: 2, componentType: 5123, count: 3, type: 'SCALAR' }
      ],
      bufferViews: [{ byteOffset: 0, byteStride: 8 }, { byteOffset: 32 }, { byteOffset: 48 }]
    });
    const text = new TextEncoder().encode(json.padEnd(Math.ceil(json.length / 4) * 4));
    const file = new ArrayBuffer(12 + 8 + text.length + 8 + 60);
    const view = new DataView(file);
    view.setUint32(0, 0x46546c67, true);
    view.setUint32(12, text.length, true);
    new Uint8Array(file, 20, text.length).set(text);
    const body = 28 + text.length;
    [[0, 0, 0], [32767, 0, 0], [32767, 32767, 0], [0, 32767, 0]].forEach((point, vertex) =>
      point.forEach((value, axis) => view.setInt16(body + vertex * 8 + axis * 2, value, true))
    );
    [10, 20, 30, 255].forEach((value, at) => view.setUint8(body + 32 + at, value));
    [0, 1, 2, 0, 2, 3].forEach((value, at) => view.setUint16(body + 48 + at * 2, value, true));
    const { positions, colors, levels } = decodePiece(file);
    expect([...positions.slice(3, 9)]).toEqual([2, 0, 0, 2, 2, 0]);
    expect([...colors!.slice(0, 3)]).toEqual([10, 20, 30]);
    expect(levels.map((level) => [...level])).toEqual([[0, 1, 2, 0, 2, 3], [0, 1, 2]]);
    expect(() => decodePiece(new ArrayBuffer(8))).toThrow(/binary glTF/u);
  });
});
