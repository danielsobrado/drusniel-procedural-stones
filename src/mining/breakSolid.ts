import { MATERIAL_CONFIG } from '../config/materialConfig';
import type { StoneMeshData } from '../world/stones/StoneGeometry';
import { StoneRandom } from '../world/stones/StoneRandom';
import { columnWalls, dot, minus, planBreak, planSnap, rockGrain, unit, type BreakSettings } from './BreakPlan';
import type { Point, RockDamage, RockShard, Solid, Strike } from './MiningTypes';
import { Rubble, type Break, type Lump, type Vector } from './Rubble';
import { finishShard } from './ShardMesh';

export interface BreakOptions {
  readonly strike?: Strike;
  readonly damage?: RockDamage;
}

/** A broken solid before its pieces get meshes of their own. */
export interface Fracture {
  readonly rubble: Rubble;
  readonly lumps: readonly Lump[];
  readonly breaks: ReadonlyMap<number, Break>;
}

/** Smallest share that a break may leave on one side. */
const LEAST_SHARE = 0.07;
const ATTEMPTS = 6;
/** Volume over surface to the power 1.5 below which a piece is a thin sliver; a cube has 0.068. */
const SLENDER = 0.034;
/** Attempts that hold out for sturdy pieces. */
const CHOOSY = 4;
const SPREAD = 0.45;
/** Thin tips snap off: where along a piece they start, and the most of its surface they hold. */
const TIP = { from: 0.72, surface: 0.085, most: 0.5 } as const;
const TIP_DIRECTIONS: readonly Vector[] = [-1, 0, 1].flatMap((x) =>
  [-1, 0, 1].flatMap((y) => [-1, 0, 1].flatMap((z) => (x === 0 && y === 0 && z === 0 ? [] : [unit([x, y, z])])))
);
const DEFAULT_DIRECTION: Vector = [0, -1, 0];

/** Bearing of the main joints: the generator's, or that of the largest upright faces. */
function jointAzimuth({ positions, indices, metrics }: StoneMeshData): number {
  if (metrics.fractureAzimuth !== 0) {
    return metrics.fractureAzimuth;
  }
  let [x, z] = [0, 0];
  for (let at = 0; at < indices.length; at += 3) {
    const [a, b, c] = [indices[at] * 3, indices[at + 1] * 3, indices[at + 2] * 3];
    const [ux, uy, uz] = [0, 1, 2].map((axis) => positions[b + axis] - positions[a + axis]);
    const [vx, vy, vz] = [0, 1, 2].map((axis) => positions[c + axis] - positions[a + axis]);
    const [nx, nz] = [uy * vz - uz * vy, ux * vy - uy * vx];
    const level = nx * nx + nz * nz;
    if (level > 0) {
      // Doubled angle, weighted by area: opposite faces agree.
      x += (nx * nx - nz * nz) / Math.sqrt(level);
      z += (2 * nx * nz) / Math.sqrt(level);
    }
  }
  return x * x + z * z > 0 ? 0.5 * Math.atan2(z, x) : 0;
}

/** The blow that sets the pattern: the first one that left a mark, so that later ones only drive its cracks on. */
function firstBlow({ strike, damage }: BreakOptions): { readonly point: Point; readonly direction: Point } | undefined {
  return damage?.marks[0] ?? strike;
}

function crack(solid: Solid, blow: { readonly point: Point; readonly direction: Point } | undefined): Fracture {
  const { breaking, materials, styles } = MATERIAL_CONFIG;
  const material = materials[solid.material];
  if (material === undefined) {
    throw new RangeError(`Unknown rock material "${solid.material}".`);
  }
  const style = styles[material.breaks];
  const rubble = new Rubble(solid.mesh, solid.fresh, solid.occlusion);
  let lumps = rubble.whole();
  const volume = lumps.reduce((sum, lump) => sum + lump.volume, 0);
  const breaks = new Map<number, Break>();
  if (!(volume > 1e-9)) {
    return { rubble, lumps, breaks };
  }
  const random = StoneRandom.fromSeed(solid.seed).fork('pieces');
  const [fewest, most] = material.pieces;
  // Bodies that only lean on each other come apart by themselves.
  const pieces = Math.round(random.range(fewest, most) * volume ** breaking.growth) + lumps.length - 1;
  const wanted = Math.min(breaking.most + lumps.length, Math.max(2, pieces));
  const size = Math.cbrt(volume);
  const top: Vector = [lumps[0].center[0], rubble.extent(lumps[0], [0, 1, 0])[1], lumps[0].center[2]];
  const settings: BreakSettings = {
    material,
    style,
    grain: rockGrain(jointAzimuth(solid.mesh), style, StoneRandom.fromSeed(solid.seed).fork('grain')),
    impact: blow?.point ?? top,
    direction: blow?.direction ?? DEFAULT_DIRECTION,
    spacing: Math.cbrt(volume / wanted) / breaking.resolution,
    seed: solid.seed | 0
  };

  let tag = 0;
  const part = (lump: Lump, surface: Break, least: number, sturdy = 0): Lump[] | undefined => {
    const parting = rubble.part(lump, surface);
    if (parting === undefined) {
      return undefined;
    }
    const [below, above] = [parting.below, parting.above].map((side) => side.reduce((sum, piece) => sum + piece.volume, 0));
    // A face that folds over itself would show as lost or gained rock.
    if (Math.abs(below + above - lump.volume) > lump.volume * 0.004 || Math.min(below, above) < lump.volume * least) {
      return undefined;
    }
    if (sturdy > 0 && [...parting.below, ...parting.above].some(({ volume: own, area }) => own / area ** 1.5 < sturdy)) {
      return undefined;
    }
    breaks.set(surface.tag, surface);
    return [...parting.below, ...parting.above];
  };

  // A pile of bodies is in columns already, or too broken up for them.
  if (style.along === 'axis' && solid.generation === 0 && lumps[0].volume > volume * 0.6) {
    const { grain } = settings;
    const [least, greatest] = rubble.extent(lumps[0], grain.up);
    const height = greatest - least;
    // Columns as wide as leaves pieces of the wanted number, each a little taller than wide.
    const radius = Math.cbrt(volume / wanted / (2.6 * style.stretch[1]));
    const reach = Math.max(...[grain.along, grain.across].map((axis) => {
      const [from, to] = rubble.extent(lumps[0], axis);
      return Math.max(to - dot(lumps[0].center, axis), dot(lumps[0].center, axis) - from);
    }));
    if (height > radius) {
      const { rows, links } = columnWalls(settings, radius, reach, lumps[0].center);
      const middle = (rows.length - 1) / 2;
      let rest = [...lumps];
      const strips: { row: number; lump: Lump }[] = [];
      rows.forEach((wall, index) => {
        const higher: Lump[] = [];
        for (const lump of rest) {
          tag += 1;
          const parting = part(lump, { ...wall, tag }, 0.02);
          for (const piece of parting ?? [lump]) {
            // Lumps not reached yet lie on the far side of the wall.
            const spot = dot(piece.center, wall.normal) - wall.relief(dot(piece.center, wall.u), dot(piece.center, wall.v));
            if (spot * Math.sign(dot(wall.normal, grain.across)) > 0) {
              higher.push(piece);
            } else {
              strips.push({ row: index - middle, lump: piece });
            }
          }
        }
        rest = higher;
      });
      strips.push(...rest.map((lump) => ({ row: middle + 1, lump })));
      lumps = strips.flatMap(({ row, lump }) =>
        links(row).reduce<Lump[]>((pieces, wall) => pieces.flatMap((piece) => {
          tag += 1;
          return part(piece, { ...wall, tag }, 0.02) ?? [piece];
        }), [lump])
      );
    }
  }

  /** Lumps with how much they ask to be broken: large ones first, sooner near the blow. */
  const grade = (lump: Lump, depth: number) => {
    const away = minus(lump.center, settings.impact);
    const near = Math.exp(-dot(away, away) / (size * SPREAD) ** 2);
    const whim = Math.exp(random.signed(1.3) * material.vary);
    return { lump, depth, wish: lump.volume * whim * (1 + breaking.shatter * near) };
  };
  const open = lumps.map((lump) => grade(lump, 0));
  const done: Lump[] = [];
  const smallest = (volume / wanted) * 0.12;
  const [thin, wide] = [Math.min(...style.stretch), Math.max(...style.stretch)];
  const sturdy = SLENDER * Math.sqrt(thin / wide);
  while (open.length > 0 && open.length + done.length < wanted) {
    open.sort((a, b) => b.wish - a.wish);
    const { lump, depth } = open.shift()!;
    let pieces: Lump[] | undefined;
    if (lump.volume > smallest * 2) {
      tag += 1;
      for (let attempt = 0; attempt < ATTEMPTS && pieces === undefined; attempt += 1) {
        pieces = part(lump, planBreak(rubble, lump, settings, depth, tag, attempt), LEAST_SHARE, attempt < CHOOSY ? sturdy * (1 - attempt * 0.12) : 0);
      }
    }
    if (pieces === undefined) {
      done.push(lump);
    } else {
      open.push(...pieces.map((piece) => grade(piece, depth + 1)));
    }
  }
  lumps = [...done, ...open.map(({ lump }) => lump)];

  const tips = lumps
    .map((lump, index) => {
      const ends = TIP_DIRECTIONS.map((direction) => {
        const [least, greatest] = rubble.extent(lump, direction);
        const reach = least + (greatest - least) * TIP.from;
        return { direction, reach, share: rubble.surfaceBeyond(lump, direction, reach) };
      });
      return { index, ...ends.reduce((a, b) => (b.share < a.share ? b : a)) };
    })
    .filter(({ share }) => share < TIP.surface)
    .sort((a, b) => a.share - b.share)
    .slice(0, Math.ceil(wanted * TIP.most));
  const snapped = new Map(
    tips.map(({ index, direction, reach }) => {
      tag += 1;
      return [index, part(lumps[index], planSnap(lumps[index], settings, direction, reach, tag), 0)] as const;
    })
  );
  return { rubble, lumps: lumps.flatMap((lump, index) => snapped.get(index) ?? [lump]), breaks };
}

const recent = new WeakMap<StoneMeshData, { readonly key: string; readonly fracture: Fracture }>();

/** How a solid comes apart. The last answer for a mesh is kept, as cracks and pieces share it. */
export function fractureOf(solid: Solid, options: BreakOptions = {}): Fracture {
  const blow = firstBlow(options);
  const key = JSON.stringify([solid.material, solid.seed, solid.generation, blow?.point, blow?.direction]);
  const known = recent.get(solid.mesh);
  if (known?.key === key) {
    return known.fracture;
  }
  const fracture = crack(solid, blow);
  recent.set(solid.mesh, { key, fracture });
  return fracture;
}

/** Pairs of lumps that lie on either side of a common face. */
function neighbours({ rubble, lumps, breaks }: Fracture): number[][] {
  const cells = new Map<string, Map<number, number>>();
  const touching = lumps.map(() => new Set<number>());
  lumps.forEach(({ corners, tags }, index) => {
    tags.forEach((tag, triangle) => {
      const surface = breaks.get(tag);
      if (surface === undefined) {
        return;
      }
      const cell = surface.spacing * 2;
      let [x, y] = [0, 0];
      for (let corner = 0; corner < 3; corner += 1) {
        const at = rubble.pointOf[corners[triangle * 3 + corner]] * 3;
        const point: Vector = [rubble.points[at], rubble.points[at + 1], rubble.points[at + 2]];
        x += dot(point, surface.u) / 3;
        y += dot(point, surface.v) / 3;
      }
      const key = `${tag},${Math.floor(x / cell)},${Math.floor(y / cell)}`;
      const found = cells.get(key) ?? new Map<number, number>();
      cells.set(key, found);
      found.set(index, (found.get(index) ?? 0) + 1);
    });
  });
  const shared = new Map<number, number>();
  for (const found of cells.values()) {
    const here = [...found.keys()].sort((a, b) => a - b);
    here.forEach((a, index) =>
      here.slice(index + 1).forEach((b) => {
        const key = a * lumps.length + b;
        shared.set(key, (shared.get(key) ?? 0) + 1);
      })
    );
  }
  for (const [key, count] of shared) {
    if (count > 1) {
      const [a, b] = [Math.floor(key / lumps.length), key % lumps.length];
      touching[a].add(b);
      touching[b].add(a);
    }
  }
  return touching.map((set) => [...set].sort((a, b) => a - b));
}

/** Break a solid into pieces that fill it. The same solid and first blow always give the same pieces. */
export function breakSolid(solid: Solid, options: BreakOptions = {}): RockShard[] {
  const fracture = fractureOf(solid, options);
  const touching = neighbours(fracture);
  return fracture.lumps.map((lump, index) => finishShard(solid, fracture.rubble, lump, solid.id === undefined ? `${index}` : `${solid.id}.${index}`, index, touching[index]));
}

