import { fieldNoise } from '../stones/formation/FieldNoise';
import { StoneRandom } from '../stones/StoneRandom';
import type { CaveShape } from './CaveShape';
import { raise } from '../raise';

/** Triangles with smooth normals. */
export interface PlainMesh {
  readonly positions: number[];
  readonly normals: number[];
  readonly indices: number[];
}

function smoothNormals(positions: readonly number[], indices: readonly number[]): number[] {
  const normals = new Array<number>(positions.length).fill(0);
  for (let at = 0; at < indices.length; at += 3) {
    const [a, b, c] = [indices[at] * 3, indices[at + 1] * 3, indices[at + 2] * 3];
    const [ux, uy, uz] = [positions[b] - positions[a], positions[b + 1] - positions[a + 1], positions[b + 2] - positions[a + 2]];
    const [vx, vy, vz] = [positions[c] - positions[a], positions[c + 1] - positions[a + 1], positions[c + 2] - positions[a + 2]];
    const normal = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    for (const corner of [a, b, c]) {
      for (let axis = 0; axis < 3; axis += 1) {
        normals[corner + axis] += normal[axis];
      }
    }
  }
  for (let at = 0; at < normals.length; at += 3) {
    const length = Math.hypot(normals[at], normals[at + 1], normals[at + 2]) || 1;
    for (let axis = 0; axis < 3; axis += 1) {
      normals[at + axis] /= length;
    }
  }
  return normals;
}

/** A ball of triangles: every side of an octahedron divided evenly. */
function ball(parts: number): Pick<PlainMesh, 'positions' | 'indices'> {
  const positions: number[] = [];
  const indices: number[] = [];
  const known = new Map<string, number>();
  const vertex = (x: number, y: number, z: number): number => {
    const key = `${x},${y},${z}`;
    let at = known.get(key);
    if (at === undefined) {
      at = positions.length / 3;
      known.set(key, at);
      // Even out the corners.
      const [u, v, w] = [x, y, z].map((value) => Math.sin(((value / parts) * Math.PI) / 2));
      const length = Math.hypot(u, v, w);
      positions.push(u / length, v / length, w / length);
    }
    return at;
  };
  for (const [sx, sy, sz] of [[1, 1, 1], [-1, 1, 1], [1, -1, 1], [1, 1, -1], [-1, -1, 1], [-1, 1, -1], [1, -1, -1], [-1, -1, -1]]) {
    const corner = (i: number, j: number): number => vertex(sx * i || 0, sy * j || 0, sz * (parts - i - j) || 0);
    const outward = sx * sy * sz > 0;
    const push = (a: number, b: number, c: number): void => {
      indices.push(...(outward ? [a, b, c] : [a, c, b]));
    };
    for (let i = 0; i < parts; i += 1) {
      for (let j = 0; j < parts - i; j += 1) {
        push(corner(i, j), corner(i + 1, j), corner(i, j + 1));
        if (i + j < parts - 1) {
          push(corner(i + 1, j), corner(i + 1, j + 1), corner(i, j + 1));
        }
      }
    }
  }
  return { positions, indices };
}

/** A stone of radius 1: worn by water, or a sharp block of broken ice. */
export function stoneBody(form: number, sharp: boolean, parts = 9, slab = false, rugged = false): PlainMesh {
  // Among rugged stones every other one is still blocky.
  const blocky = rugged && !sharp && form % 2 === 1;
  const { positions, indices } = ball(parts);
  const seed = (sharp ? 900 : 400) + form * 13;
  const random = StoneRandom.fromSeed(seed).fork('cave-stone');
  const cuts = Array.from({ length: rugged && sharp ? 14 : sharp ? 8 : 9 }, () => {
    const up = random.signed(slab ? 0.12 : 0.95);
    const turn = random.range(0, Math.PI * 2);
    const ring = Math.sqrt(1 - up * up);
    return [Math.cos(turn) * ring, up, Math.sin(turn) * ring, random.range(0.52, sharp ? 0.8 : blocky ? 0.78 : 0.88)] as const;
  });
  if (slab) {
    cuts.push([0, 1, 0, 0.27], [0, -1, 0, 0.27]);
  }
  const soft = slab ? 0.045 : sharp ? 0.035 : blocky ? 0.07 : 0.2;
  const [flat, slim] = slab ? [1, 0.85] : [0.62 + 0.16 * (form % 3), 0.78 + 0.08 * (form % 4)];
  for (let at = 0; at < positions.length; at += 3) {
    const [x, y, z] = [positions[at], positions[at + 1], positions[at + 2]];
    let reach = 1;
    for (const [nx, ny, nz, far] of cuts) {
      const toward = x * nx + y * ny + z * nz;
      if (toward > 0) {
        const plane = far / toward;
        const blend = Math.max(soft - Math.abs(reach - plane), 0) / soft;
        reach = Math.min(reach, plane) - blend * blend * soft * 0.25;
      }
    }
    if (!sharp) {
      reach *= 1 + (fieldNoise(x * 2.2 + 5, y * 2.2, z * 2.2, seed) - 0.5) * 0.2 + (fieldNoise(x * 7, y * 7, z * 7, seed + 3) - 0.5) * 0.05;
    }
    positions[at] = x * reach;
    positions[at + 1] = y * reach * flat;
    positions[at + 2] = z * reach * slim;
  }
  return { positions, normals: smoothNormals(positions, indices), indices };
}

export function join(meshes: readonly PlainMesh[]): PlainMesh {
  const all: PlainMesh = { positions: [], normals: [], indices: [] };
  for (const { positions, normals, indices } of meshes) {
    const first = all.positions.length / 3;
    for (const value of positions) all.positions.push(value);
    for (const value of normals) all.normals.push(value);
    for (const value of indices) all.indices.push(value + first);
  }
  return all;
}

const SIDES = 9;

/** A hanging spike of ice, ringed where the drip froze in turns. */
function icicle(x: number, y: number, z: number, length: number, radius: number, seed: number, root = 0.55): PlainMesh {
  const rings = Math.max(6, Math.round(length / 0.06));
  const positions: number[] = [];
  const indices: number[] = [];
  const [bendX, bendZ] = [(fieldNoise(x * 9, 1, z * 9, seed) - 0.5) * 0.12, (fieldNoise(x * 9, 5, z * 9, seed) - 0.5) * 0.12];
  for (let ring = 0; ring <= rings; ring += 1) {
    const share = ring / rings;
    const wide = radius * raise(1 - share, 0.75) * (1 + root * Math.exp(-share * (root > 1 ? 7 : 14))) * (1 + 0.1 * Math.sin(share * length * 75) * (1 - share)) + 0.0025;
    for (let side = 0; side < SIDES; side += 1) {
      const turn = (side / SIDES) * Math.PI * 2;
      const rough = 1 + (fieldNoise(Math.cos(turn) * 2 + x * 7, share * length * 5, Math.sin(turn) * 2 + z * 7, seed) - 0.5) * 0.4;
      positions.push(x + Math.cos(turn) * wide * rough + bendX * share * length, y - share * length, z + Math.sin(turn) * wide * rough + bendZ * share * length);
      if (ring < rings) {
        const [a, b] = [ring * SIDES + side, ring * SIDES + ((side + 1) % SIDES)];
        indices.push(a, a + SIDES, b, b, a + SIDES, b + SIDES);
      }
    }
  }
  const [top, tip] = [positions.length / 3, positions.length / 3 + 1];
  positions.push(x, y, z, x + bendX * length, y - length - 0.012, z + bendZ * length);
  for (let side = 0; side < SIDES; side += 1) {
    const next = (side + 1) % SIDES;
    indices.push(top, side, next, tip, rings * SIDES + next, rings * SIDES + side);
  }
  // Sides run clockwise seen from below.
  for (let at = 0; at < indices.length; at += 3) {
    [indices[at + 1], indices[at + 2]] = [indices[at + 2], indices[at + 1]];
  }
  return { positions, normals: smoothNormals(positions, indices), indices };
}

/** A spire that drips have built up from the ground, wide at the foot and ringed in uneven bulges. */
export function raiseSpires(cave: CaveShape, ground: (x: number, z: number) => number): PlainMesh[] {
  const sides = 30;
  return cave.spires.map(({ x, z, foot, tip, radius }, index) => {
    const from = Math.min(foot, ground(x, z) - 0.25);
    const tall = tip - from;
    const rings = Math.round(tall / 0.05);
    const positions: number[] = [];
    const indices: number[] = [];
    const seed = cave.seed + 60 + index;
    for (let ring = 0; ring <= rings; ring += 1) {
      const share = ring / rings;
      const y = from + share * tall;
      // Drip has frozen on drip: lumps of uneven length and girth, parted by rings, under a blunt head.
      const lump = y / 0.27 + fieldNoise(index * 5.3, y * 1.6, 1.5, seed) * 1.6;
      const part = lump - Math.floor(lump);
      const girth = (at: number): number => 0.78 + 0.44 * fieldNoise(at * 3.7, index * 5.3, 9.5, seed);
      const own = girth(Math.floor(lump)) + (girth(Math.floor(lump) + 1) - girth(Math.floor(lump))) * part * part * (3 - 2 * part);
      const bulge = own * (0.86 + 0.2 * raise(Math.sin(Math.PI * part), 0.6)) + 0.035 * Math.sin(y * 62 + fieldNoise(index, y * 5, 2.5, seed) * 5);
      const head = Math.sqrt(Math.max(0, 1 - Math.max(0, (share - 0.96) / 0.04) ** 2));
      const wide = radius * ((1 - 0.8 * raise(share, 0.85)) * bulge + 1.15 * Math.exp(-share * tall * 2.4)) * head + 0.004;
      const [leanX, leanZ] = [(fieldNoise(index, y * 0.8, 7.5, seed) - 0.5) * 0.3 * share, (fieldNoise(index, y * 0.8, 2.5, seed) - 0.5) * 0.3 * share];
      for (let side = 0; side < sides; side += 1) {
        const turn = (side / sides) * Math.PI * 2;
        const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
        const rough = 1 + (fieldNoise(cos * 1.5 + index * 9, y * 1.9, sin * 1.5, seed + 1) - 0.5) * 0.5 + (fieldNoise(cos * 3 + index, y * 5, sin * 3, seed + 2) - 0.5) * 0.2;
        positions.push(x + leanX + cos * wide * rough, y, z + leanZ + sin * wide * rough);
        if (ring < rings) {
          const [a, b] = [ring * sides + side, ring * sides + ((side + 1) % sides)];
          indices.push(a, a + sides, b, b, a + sides, b + sides);
        }
      }
    }
    const last = positions.length / 3;
    positions.push(x, from, z, positions[rings * sides * 3], tip + 0.02, positions[rings * sides * 3 + 2]);
    for (let side = 0; side < sides; side += 1) {
      const next = (side + 1) % sides;
      indices.push(last, side, next, last + 1, rings * sides + next, rings * sides + side);
    }
    return { positions, normals: smoothNormals(positions, indices), indices };
  });
}

/** Icicles along the mouth, under a hole in the roof, and here and there from the ridges of the vault. */
export function hangIcicles(cave: CaveShape): PlainMesh[] {
  const { icicles, height, length, sculpt } = cave.controls;
  const random = StoneRandom.fromSeed(cave.seed).fork('cave-icicles');
  const found: PlainMesh[] = [];
  const hang = (x: number, z: number, long: number, root?: number): void => {
    let y = 0.6;
    while (y < height + 4 && cave.ice(x, y, z) > 0) {
      y += 0.05;
    }
    const open = y - Math.max(0.3, long * 0.2);
    if (y > 1 && y < height + 3 && cave.ice(x, y + 0.12, z) < 0) {
      const reach = Math.min(long, open * 0.6);
      found.push(icicle(x, y + 0.07, z, reach + 0.07, 0.018 + reach * random.range(0.035, 0.06), cave.seed + found.length, root));
    }
  };
  if (sculpt > 0) {
    // Drips gather where the roof hangs lowest: tufts with one long spike and shorter ones, grown together at the root.
    for (let tuft = 0; tuft < 13 * icicles; tuft += 1) {
      const outer = tuft < 8 * icicles;
      const z = -cave.half + (outer ? 0.5 + random.range(0, 1) ** 2 * 1.1 : length * (0.385 + random.range(0, 1) * 0.05));
      const [half] = cave.section(z);
      const x = cave.middle(z) + random.signed(half * 0.85);
      const longest = (outer ? 0.35 : 0.22) + random.range(0, 1) ** 2 * (outer ? 0.75 : 0.45);
      for (let spike = 0; spike < 5 + Math.floor(random.range(0, 5)); spike += 1) {
        const away = spike === 0 ? 0 : random.signed(0.34);
        hang(x + away, z + random.signed(0.06), Math.max(0.05, longest * (1 - Math.abs(away) * 2.2) * random.range(0.35, 1)), 2.4);
      }
    }
    return found;
  }
  for (let index = 0; index < 46 * icicles; index += 1) {
    const z = -cave.half + 0.45 + random.range(0, 1) ** 2 * 1.3;
    const [half] = cave.section(z);
    hang(cave.middle(z) + random.signed(half * 0.95), z, 0.1 + raise(random.range(0, 1), 2.4) * 1);
  }
  for (let index = 0; index < 22 * icicles; index += 1) {
    const z = -cave.half + length * (0.39 + random.range(0, 1) * 0.06);
    const [half] = cave.section(z);
    hang(cave.middle(z) + random.signed(half * 0.92), z, 0.06 + raise(random.range(0, 1), 3) * 0.55);
  }
  const { shaft } = cave;
  for (let index = 0; shaft.radius > 0 && index < 30 * icicles; index += 1) {
    const turn = random.range(0, Math.PI * 2);
    const far = shaft.radius * random.range(1.05, 1.5) + 0.2;
    hang(shaft.x + Math.cos(turn) * far, shaft.z + Math.sin(turn) * far, 0.12 + random.range(0, 1) ** 2 * 0.9);
  }
  return found;
}
