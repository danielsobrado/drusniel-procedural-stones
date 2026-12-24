import { describe, expect, it } from 'vitest';
import {
  bakeSplats, cloudBounds, ColourGather, colourSeen, createCloud, pickSplats, readPly, readSplatGlb, readSpz, sampleSurface, solidFromSplats, splitSurface,
  SPLAT_EXTENSION, thinnedCloud, turnedOver, writePly, writeSplatGlb, writeSpz, type CapturedView, type SplatCloud, type SplatSurface
} from '../src/splats';
import { numbersFrom } from '../src/splats/innerSplats';
import { PointGrid } from '../src/splats/surfaceSampler';

function someSplats(count: number, shiny: boolean): SplatCloud {
  const random = numbersFrom(7);
  const cloud = createCloud(count, shiny);
  for (let index = 0; index < count; index += 1) {
    cloud.position.set([random() * 20 - 10, random() * 6, random() * 20 - 10], index * 3);
    cloud.scale.set([0.02 + random() * 0.1, 0.02 + random() * 0.1, 0.002], index * 3);
    const turn = [random() - 0.5, random() - 0.5, random() - 0.5, random() - 0.5];
    const length = Math.hypot(...turn);
    cloud.rotation.set(turn.map((value) => value / length), index * 4);
    cloud.opacity[index] = 0.05 + 0.9 * random();
    cloud.color.set([random(), random(), random()], index * 3);
    cloud.sh1?.set(Array.from({ length: 9 }, () => random() * 0.6 - 0.3), index * 9);
  }
  return cloud;
}

function most(a: Float32Array, b: Float32Array): number {
  expect(b.length).toBe(a.length);
  return a.reduce((worst, value, index) => Math.max(worst, Math.abs(value - b[index])), 0);
}

/** Largest turn between two sets of rotations, blind to their signs. */
function mostTurned(a: Float32Array, b: Float32Array): number {
  let worst = 0;
  for (let at = 0; at < a.length; at += 4) {
    const dot = Math.abs(a[at] * b[at] + a[at + 1] * b[at + 1] + a[at + 2] * b[at + 2] + a[at + 3] * b[at + 3]);
    const length = Math.hypot(...a.subarray(at, at + 4)) * Math.hypot(...b.subarray(at, at + 4));
    worst = Math.max(worst, 2 * Math.acos(Math.min(1, dot / length)));
  }
  return worst;
}

/** A ball of the given radius round a point one radius up. */
function ball(radius: number, rows = 48): SplatSurface {
  const position: number[] = [];
  const normal: number[] = [];
  const index: number[] = [];
  for (let row = 0; row <= rows; row += 1) {
    for (let column = 0; column <= rows * 2; column += 1) {
      const [down, round] = [(row / rows) * Math.PI, (column / rows) * Math.PI];
      const way = [Math.sin(down) * Math.cos(round), Math.cos(down), -Math.sin(down) * Math.sin(round)];
      normal.push(...way);
      position.push(way[0] * radius, way[1] * radius + radius, way[2] * radius);
      if (row < rows && column < rows * 2) {
        const at = row * (rows * 2 + 1) + column;
        const below = at + rows * 2 + 1;
        index.push(at, below, at + 1, at + 1, below, below + 1);
      }
    }
  }
  return { position: Float32Array.from(position), normal: Float32Array.from(normal), index: Uint32Array.from(index) };
}

/** A picture of the ball from a side, painted by a rule and worked out ray by ray. */
function viewOfBall(eye: readonly [number, number, number], radius: number, paint: (point: readonly number[], way: readonly number[]) => readonly number[], size = 256): CapturedView {
  const center = [0, radius, 0];
  const forward = center.map((value, axis) => value - eye[axis]);
  const distance = Math.hypot(...forward);
  const f = forward.map((value) => value / distance);
  const flat = Math.hypot(f[0], f[2]);
  const right = [-f[2] / flat, 0, f[0] / flat];
  const up = [right[1] * f[2] - right[2] * f[1], right[2] * f[0] - right[0] * f[2], right[0] * f[1] - right[1] * f[0]];
  const zoom = 1.8;
  const [near, far] = [0.1, 100];
  const rows = [right.map((value) => value * zoom), up.map((value) => value * zoom), f.map((value) => (value * (far + near)) / (far - near)), f];
  const offset = [0, 0, (-2 * far * near) / (far - near), 0];
  const matrix = new Float32Array(16);
  rows.forEach((row, at) => {
    row.forEach((value, column) => {
      matrix[column * 4 + at] = value;
    });
    matrix[12 + at] = offset[at] - row.reduce((sum, value, axis) => sum + value * eye[axis], 0);
  });
  const color = new Uint8Array(size * size * 4);
  const depth = new Float32Array(size * size).fill(far);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const [u, v] = [(((x + 0.5) / size) * 2 - 1) / zoom, (((y + 0.5) / size) * 2 - 1) / zoom];
      const ray = f.map((value, axis) => value + right[axis] * u + up[axis] * v);
      const length = Math.hypot(...ray);
      const way = ray.map((value) => value / length);
      const b = way.reduce((sum, value, axis) => sum + value * (center[axis] - eye[axis]), 0);
      const root = b * b - distance * distance + radius * radius;
      if (root > 0) {
        const t = b - Math.sqrt(root);
        const point = way.map((value, axis) => eye[axis] + value * t);
        depth[y * size + x] = t / length;
        color.set(paint(point, way).map((value) => Math.round(Math.min(1, Math.max(0, value)) * 255)), (y * size + x) * 4);
      }
    }
  }
  return { width: size, height: size, eye, matrix, focal: (zoom * size) / 2, color, depth };
}

const SIDES: readonly (readonly [number, number, number])[] = [[5, 1, 0.1], [-5, 1.5, 0.1], [0.1, 1.2, 5], [0.1, 1, -5], [2, 5.4, 1], [3, -2.5, 2], [-3, -2.5, -2], [3.5, 3, 3.5], [-3.5, 3, -3.5]];

describe('splat files', () => {
  for (const shiny of [false, true]) {
    const cloud = someSplats(300, shiny);

    it(`keeps every number in PLY ${shiny ? 'with' : 'without'} shine`, () => {
      const file = writePly(cloud);
      const read = readPly(file);
      expect(read.sh1 === null).toBe(!shiny);
      for (const name of ['position', 'scale', 'opacity', 'color'] as const) {
        expect(most(cloud[name], read[name])).toBeLessThan(1e-4);
      }
      expect(mostTurned(cloud.rotation, read.rotation)).toBeLessThan(2e-3);
      if (cloud.sh1 !== null && read.sh1 !== null) {
        expect(most(cloud.sh1, read.sh1)).toBeLessThan(1e-6);
      }
      expect(most(readPly(writePly(cloud, 'y-up')).position, cloud.position)).toBe(0);
      expect(writePly(cloud)).toEqual(file);
    });

    it(`keeps SPZ within its steps ${shiny ? 'with' : 'without'} shine`, async () => {
      const file = await writeSpz(cloud);
      const read = await readSpz(file);
      expect(most(cloud.position, read.position)).toBeLessThan(2 ** -12);
      expect(most(cloud.scale.map(Math.log), read.scale.map(Math.log))).toBeLessThan(1 / 16);
      expect(most(cloud.opacity, read.opacity)).toBeLessThan(1 / 250);
      expect(most(cloud.color, read.color)).toBeLessThan(0.005);
      expect(mostTurned(cloud.rotation, read.rotation)).toBeLessThan(0.006);
      if (cloud.sh1 !== null && read.sh1 !== null) {
        expect(most(cloud.sh1, read.sh1)).toBeLessThan(0.05);
      }
      expect(await writeSpz(cloud)).toEqual(file);
    });

    it(`keeps glTF ${shiny ? 'with' : 'without'} shine`, () => {
      const file = writeSplatGlb(cloud);
      const read = readSplatGlb(file);
      for (const name of ['position', 'scale', 'opacity', 'color'] as const) {
        expect(most(cloud[name], read[name])).toBeLessThan(1e-5);
      }
      expect(mostTurned(cloud.rotation, read.rotation)).toBeLessThan(2e-3);
      expect(writeSplatGlb(cloud)).toEqual(file);
    });
  }

  it('writes what KHR_gaussian_splatting asks for', () => {
    const file = writeSplatGlb(someSplats(10, true));
    const room = new DataView(file.buffer).getUint32(12, true);
    const json = JSON.parse(new TextDecoder().decode(file.subarray(20, 20 + room)));
    const [primitive] = json.meshes[0].primitives;
    expect(json.extensionsUsed).toEqual([SPLAT_EXTENSION]);
    expect(primitive.mode).toBe(0);
    expect(primitive.extensions[SPLAT_EXTENSION]).toMatchObject({ kernel: 'ellipse', colorSpace: 'srgb_rec709_display' });
    const wanted = { POSITION: 'VEC3', 'KHR_gaussian_splatting:ROTATION': 'VEC4', 'KHR_gaussian_splatting:SCALE': 'VEC3', 'KHR_gaussian_splatting:OPACITY': 'SCALAR', 'KHR_gaussian_splatting:SH_DEGREE_0_COEF_0': 'VEC3', 'KHR_gaussian_splatting:SH_DEGREE_1_COEF_2': 'VEC3' };
    for (const [semantic, type] of Object.entries(wanted)) {
      expect(json.accessors[primitive.attributes[semantic]].type).toBe(type);
    }
    for (const view of json.bufferViews) {
      expect(view.byteOffset % 4).toBe(0);
    }
  });

  it('refuses what is no splat file', async () => {
    expect(() => readPly(new Uint8Array(40))).toThrow();
    expect(() => readSplatGlb(new Uint8Array(40))).toThrow();
    await expect(readSpz(new Uint8Array(40))).rejects.toThrow();
    expect(() => readPly(writePly(someSplats(20, false)).slice(0, 900))).toThrow(/short/);
  });

  it('turns over and back, colours with it', () => {
    const cloud = someSplats(40, true);
    const over = turnedOver(cloud);
    const back = turnedOver(over);
    expect(most(cloud.position, back.position)).toBe(0);
    expect(mostTurned(cloud.rotation, back.rotation)).toBeLessThan(1e-3);
    const seen = colourSeen(cloud.color, cloud.sh1!, [0.6, 0.64, 0.48]);
    const turned = colourSeen(over.color, over.sh1!, [0.6, -0.64, -0.48]);
    seen.forEach((value, channel) => expect(turned[channel]).toBeCloseTo(value, 6));
  });
});

describe('splats of a surface', () => {
  const surface = ball(1);

  it('spreads samples evenly, without clumps or holes, the same every time', () => {
    const samples = sampleSurface(surface, { count: 4000, detail: 0 });
    expect(samples.count).toBe(4000);
    const grid = new PointGrid(samples.position, 0.08).addAll();
    const pitch = Math.sqrt((4 * Math.PI) / 4000);
    let closest = Infinity;
    for (let index = 0; index < samples.count; index += 1) {
      let nearest = Infinity;
      const at = index * 3;
      grid.near(samples.position[at], samples.position[at + 1], samples.position[at + 2], 0.3, (other, squared) => {
        nearest = other === index ? nearest : Math.min(nearest, Math.sqrt(squared));
      });
      closest = Math.min(closest, nearest);
    }
    expect(closest).toBeGreaterThan(pitch * 0.35);
    const random = numbersFrom(3);
    for (let probe = 0; probe < 2000; probe += 1) {
      const [down, round] = [Math.acos(2 * random() - 1), random() * Math.PI * 2];
      const place = [Math.sin(down) * Math.cos(round), Math.cos(down) + 1, Math.sin(down) * Math.sin(round)] as const;
      expect(grid.near(...place, pitch * 1.25, () => true)).toBe(true);
    }
    expect(sampleSurface(surface, { count: 4000, detail: 0 })).toEqual(samples);
  });

  it('gathers colour and shine from views', () => {
    const paint = ([x, y]: readonly number[], way: readonly number[]): number[] => [0.5 + 0.3 * x, 0.2 + 0.3 * y, 0.5 + 0.2 * way[0]];
    const views = SIDES.map((eye) => viewOfBall(eye, 1, paint));
    const points = sampleSurface(surface, { count: 1500, detail: 0 });
    const gather = new ColourGather(points, true);
    views.forEach((view) => gather.add(view));
    const { color, sh1, seen } = gather.finish();
    expect(seen.reduce((sum, value) => sum + value, 0) / points.count).toBeGreaterThan(0.95);
    let error = 0;
    for (let index = 0; index < points.count; index += 1) {
      const at = index * 3;
      if (seen[index] === 1) {
        const way = [-points.normal[at], -points.normal[at + 1], -points.normal[at + 2]];
        const shown = colourSeen(color.subarray(at, at + 3), sh1!.subarray(index * 9, index * 9 + 9), way);
        const wanted = paint([...points.position.subarray(at, at + 3)], way);
        error += Math.hypot(...shown.map((value, channel) => value - wanted[channel])) / points.count;
      }
    }
    expect(error).toBeLessThan(0.04);
  });

  it('bakes flat splats on the surface, and clear rock with depth', () => {
    const views = SIDES.map((eye) => viewOfBall(eye, 1, () => [0.4, 0.6, 0.8]));
    const first = sampleSurface(surface, { count: 600, detail: 0 });
    const probes = { ...first, seen: new Uint8Array(first.count).fill(1), room: new Float32Array(first.count).fill(2) };
    const options = { count: 5000, detail: 2, shine: false, inner: 0, innerDepth: 0.2, seed: 1 };
    const baked = bakeSplats(surface, probes, views, options);
    const plain = baked.cloud;
    expect(baked.owner.length).toBe(plain.count);
    expect(baked.owner.every((triangle) => triangle < surface.index.length / 3)).toBe(true);
    expect(plain.count).toBeGreaterThan(4800);
    for (let index = 0; index < plain.count; index += 1) {
      const [x, y, z] = plain.position.subarray(index * 3, index * 3 + 3);
      expect(Math.hypot(x, y - 1, z)).toBeCloseTo(1, 2);
      expect(plain.scale[index * 3 + 2]).toBeLessThan(plain.scale[index * 3]);
      const turn = plain.rotation.subarray(index * 4, index * 4 + 4);
      const up = [2 * (turn[0] * turn[2] + turn[3] * turn[1]), 2 * (turn[1] * turn[2] - turn[3] * turn[0]), 1 - 2 * (turn[0] ** 2 + turn[1] ** 2)];
      expect(up[0] * x + up[1] * (y - 1) + up[2] * z).toBeGreaterThan(0.98);
    }
    expect(bakeSplats(surface, probes, views, options)).toEqual(baked);
    const { cloud: clear } = bakeSplats(surface, probes, views, { ...options, inner: 0.6 });
    expect(clear.count).toBeGreaterThan(100);
    expect(clear.count).toBeLessThanOrEqual(300);
    for (let index = 0; index < clear.count; index += 1) {
      const [x, y, z] = clear.position.subarray(index * 3, index * 3 + 3);
      expect(Math.hypot(x, y - 1, z)).toBeLessThan(1.02);
    }
  });

  it('leaves no large facet bare whose middle is out of sight', () => {
    const facet = { position: Float32Array.of(0, 0, 0, 4, 0, 0, 0, 4, 0), normal: Float32Array.of(0, 0, 1, 0, 0, 1, 0, 0, 1), index: Uint32Array.of(0, 1, 2) };
    const split = splitSurface(facet, 0.5);
    const samples = sampleSurface(split, { count: 500, detail: 0, density: (x) => (x > 1 ? 0 : 1) });
    expect(samples.count).toBe(500);
    expect(Math.max(...samples.position.filter((_, at) => at % 3 === 0))).toBeLessThan(1.5);
    let area = 0;
    for (let at = 0; at < split.index.length; at += 3) {
      const [a, b, c] = [0, 1, 2].map((corner) => split.position.subarray(split.index[at + corner] * 3, split.index[at + corner] * 3 + 2));
      area += ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;
    }
    expect(area).toBeCloseTo(8, 4);
  });

  it('thins without leaving gaps in one place', () => {
    const cloud = someSplats(1000, false);
    const thin = thinnedCloud(cloud, 250);
    expect(thin.count).toBe(250);
    expect(thin.scale[0]).toBeCloseTo(cloud.scale[0] * 2);
    expect(thinnedCloud(cloud, 2000)).toBe(cloud);
  });

  it('finds something to stand on in a cloud', () => {
    const points = sampleSurface(surface, { count: 9000, detail: 0 });
    const cloud = createCloud(points.count);
    cloud.position.set(points.position);
    cloud.scale.fill(0.025);
    cloud.opacity.fill(0.9);
    const { position, index, cell } = solidFromSplats(cloud, { cells: 48, solidity: 0.5 });
    expect(index.length).toBeGreaterThan(300);
    let top = -Infinity;
    for (let at = 1; at < position.length; at += 3) {
      top = Math.max(top, position[at]);
    }
    expect(Math.abs(top - 2)).toBeLessThan(cell * 2);
    const edges = new Map<string, number>();
    for (let at = 0; at < index.length; at += 3) {
      for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) {
        const [from, to] = [index[at + a], index[at + b]];
        edges.set(`${from}>${to}`, (edges.get(`${from}>${to}`) ?? 0) + 1);
      }
    }
    // Closed: every side of a triangle has its counterpart.
    for (const [edge, uses] of edges) {
      expect(edges.get(edge.split('>').reverse().join('>'))).toBe(uses);
    }
    expect(cloudBounds(pickSplats(cloud, [0])).min[0]).toBe(cloud.position[0]);
  });
});
