import { CRYSTAL_CONFIG } from '../../config/crystalConfig';
import { fieldNoise } from '../stones/formation/FieldNoise';
import { StoneRandom } from '../stones/StoneRandom';
import { LIGHT_SPAN, type CaveLight } from './CaveLight';
import type { CaveStone } from './CaveFloor';
import type { CaveShape } from './CaveShape';
import { raise } from '../raise';
import type { FormationView } from '../../config/formationConfig';
import { bestView, trimmed } from './CaveSight';
import { CAVE_PLAN } from '../../config/caveConfig';
import { offWay, type CavePlan } from './CavePlan';

type Point = readonly [number, number, number];

/** One crystal: where its root is, the way it grows, and its measures in metres. */
export interface Crystal {
  readonly at: Point;
  readonly along: Point;
  readonly length: number;
  /** Width against that of its form. */
  readonly girth: number;
  readonly spin: number;
  /** Picks one of the forms of its habit, and its flaws; 0 to 1. */
  readonly own: number;
  /** 0 for the first species of a cave, 1 for the second. */
  readonly species: 0 | 1;
  /** Light it gives off beyond the usual, as a multiple; only lamps do. */
  readonly lamp?: number;
}

/** A bright spot that a host can light with a lamp of its own. */
export interface CrystalLamp {
  readonly at: Point;
  readonly species: 0 | 1;
  readonly power: number;
}

/** Where a cluster is rooted: the place, the way out of the rock, and the length of its great crystal. */
export interface CrystalRoot {
  readonly at: Point;
  readonly out: Point;
  readonly main: number;
}

/** Light of both species on the grid of the cave's own light: two bytes per point, as square roots. */
export type CrystalLight = Uint8Array;

const add = (a: Point, b: Point, share = 1): Point => [a[0] + b[0] * share, a[1] + b[1] * share, a[2] + b[2] * share];
const unit = (a: Point): Point => {
  const length = Math.hypot(...a) || 1;
  return [a[0] / length, a[1] / length, a[2] / length];
};
const cross = (a: Point, b: Point): Point => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** Two directions across a third. */
function besides(way: Point): readonly [Point, Point] {
  const one = unit(cross(way, Math.abs(way[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
  return [one, cross(way, one)];
}

/** Shares of a great crystal's length by which searches for the rock round its foot stand off. */
const SEAT = { across: 0.16, upright: 0.5 } as const;

/** Finds rock and open space in one cave. */
class CaveProbe {
  public constructor(private readonly cave: CaveShape, private readonly ground: (x: number, z: number) => number) {}

  /** Free space round a point: to the wall or down to the ground. */
  public room([x, y, z]: Point): number {
    return Math.min(this.cave.ice(x, y, z), y - this.ground(x, z));
  }

  /** Way to open space from a point near a surface; a wide step looks past small ledges. */
  public outward([x, y, z]: Point, step = 0.09): Point {
    return unit([
      this.room([x + step, y, z]) - this.room([x - step, y, z]),
      this.room([x, y + step, z]) - this.room([x, y - step, z]),
      this.room([x, y, z + step]) - this.room([x, y, z - step])
    ]);
  }

  /** Whether there is a metre of rock behind a point, enough for a great crystal to root in. */
  public deep(place: Point, out: Point): boolean {
    return this.room(add(place, out, -1)) < -0.45;
  }

  /** The surface under a point beside a root, seen from `lift` above it. */
  public seat(from: Point, out: Point, lift: number, reach: number): Point | undefined {
    const above = add(from, out, lift);
    return this.room(above) < 0.05 ? undefined : this.strike(above, [-out[0], -out[1], -out[2]], reach);
  }

  /** A place beside the foot of a crystal, by turns on the wall that it grows from and on what lies level round it. */
  public foot(root: Point, out: Point, main: number, index: number, far: number, turn: number): Point | undefined {
    const high = root[1] - this.ground(root[0], root[2]) > main * 0.4 && Math.abs(out[1]) < 0.6;
    const wall = high || index % 3 === 0;
    const facing: Point = wall ? out : [0, out[1] < -0.3 ? -1 : 1, 0];
    const [one, two] = besides(facing);
    const beside = add(add(root, one, Math.cos(turn) * far), two, Math.sin(turn) * far);
    const lift = Math.max(0.5, main * (wall ? SEAT.across : SEAT.upright));
    return this.seat(beside, facing, lift, lift * 2.4);
  }

  /** Where a ray leaves the hollow; undefined when it meets nothing. */
  public strike(from: Point, way: Point, reach: number): Point | undefined {
    let far = 0;
    while (far < reach) {
      const place = add(from, way, far);
      const room = this.room(place);
      if (room < 0.015) {
        return place;
      }
      far += Math.max(0.03, room * 0.7);
    }
    return undefined;
  }

  /** A place on wall, roof or ground, seen from the middle of the tunnel; angle 0 is right, a quarter turn is up. */
  public surface(z: number, angle: number): Point | undefined {
    const [, tall] = this.cave.section(z);
    return this.strike([this.cave.middle(z), this.cave.lift(z) + tall * 0.38, z], [Math.cos(angle), Math.sin(angle), 0], 12);
  }
}

const { growth, light } = CRYSTAL_CONFIG;
/** Height of a loose rock beside its radius. */
const BANK_TALL = 0.75;
/** Shares of its length that a crystal tries before it gives way to a walker. */
const YIELDS = [1, 0.8, 0.64, 0.5] as const;

/** Crystals on the walls, the roof and the ground of a cave, and beams across it; `roots` are great clusters, `feet` all that stand on broken rock. */
export function growCrystals(cave: CaveShape, ground: (x: number, z: number) => number): { readonly all: readonly Crystal[]; readonly roots: readonly CrystalRoot[]; readonly feet: readonly CrystalRoot[]; readonly stones: readonly CaveStone[]; readonly view?: FormationView } {
  const { crystals, crystalSize, crystalRoof, crystalMix, crystalGirth, coat, beams, length } = cave.controls;
  const probe = new CaveProbe(cave, ground);
  const found: Crystal[] = [];
  const roots: CrystalRoot[] = [];
  const species = (at: Point, random: StoneRandom): 0 | 1 =>
    fieldNoise(at[0] * 0.35 + 4, at[1] * 0.35, at[2] * 0.35, cave.seed + 311) * 0.7 + random.range(0, 0.3) < crystalMix * 0.98 ? 1 : 0;
  const grow = (at: Point, along: Point, long: number, girth: number, kind: 0 | 1, random: StoneRandom): void => {
    // A crystal ends short of whatever it grows towards.
    const free = probe.strike(add(at, along, Math.min(0.3, long * 0.3)), along, long * 1.4);
    const room = free === undefined ? long : Math.min(long, Math.hypot(free[0] - at[0], free[1] - at[1], free[2] - at[2]) * 0.72);
    const fits = room * (YIELDS.find((share) => !blocks(at, along, room * share)) ?? 0);
    if (fits > long * 0.35) {
      found.push({ at, along, length: fits, girth, spin: random.range(0, Math.PI * 2), own: random.next(), species: kind });
    }
  };
  const seat = (from: Point, out: Point): Point | undefined => probe.seat(from, out, 0.6, 1.3);

  /** Small crystals round the foot of a great one. */
  const skirt = (root: Point, out: Point, main: number, kind: 0 | 1, random: StoneRandom): void => {
    const [one, two] = besides(out);
    for (let small = 0; small < growth.skirt * Math.min(1.5, 0.4 + coat); small += 1) {
      const turn = random.range(0, Math.PI * 2);
      const place = seat(add(root, add(add([0, 0, 0], one, Math.cos(turn)), two, Math.sin(turn)), main * random.range(0.06, 0.42)), out);
      if (place !== undefined) {
        const way = unit(add(probe.outward(place), [random.signed(0.6), random.signed(0.6), random.signed(0.6)]));
        grow(place, way, main * (0.05 + 0.17 * random.next() ** 2), random.range(0.9, 1.5), kind, random);
      }
    }
  };

  /** Crystals that crowd round the foot of a great one and grow smaller outwards, down to a crust. */
  const crowd = (root: Point, out: Point, axis: Point, main: number, kind: 0 | 1, random: StoneRandom, amount = 1): void => {
    const { count: whole, away, length: [least, most], fall } = CAVE_PLAN.crowd;
    const count = Math.round(whole * amount);
    for (let small = 0; small < count; small += 1) {
      const wished = (small + random.next()) / count;
      const place = probe.foot(root, out, main, small, main * (away[0] + (away[1] - away[0]) * wished), small * 2.4 + random.signed(0.5));
      // The rock may lie farther off than wished; what has no part in the cluster is left out.
      const share = place === undefined ? 2 : Math.max(wished, (Math.hypot(place[0] - root[0], place[1] - root[1], place[2] - root[2]) / main - away[0]) / (away[1] - away[0]));
      if (place !== undefined && share < 1.1) {
        const aside = unit([place[0] - root[0], place[1] - root[1], place[2] - root[2]]);
        const way = unit(add(add(add(probe.outward(place), axis, 1.7), aside, 0.35 + 0.75 * share), [random.signed(0.3), random.signed(0.3), random.signed(0.3)]));
        const long = main * (least + (most - least) * raise(Math.max(0, 1 - share), fall)) * random.range(0.6, 1.2);
        grow(add(place, way, -long * growth.sunk), way, long, random.range(0.9, 1.5), kind, random);
      }
    }
  };

  const { plan } = cave;
  /** Whether a crystal would reach into the way of a walker. */
  const blocks = (at: Point, along: Point, long: number): boolean =>
    plan !== undefined && [0, 0.5, 1].some((share) => {
      const [x, y, z] = add(at, along, long * share);
      return offWay(plan, x, y - ground(x, z), z) < long * 0.12;
    });
  const heroes = crystals > 0 && plan !== undefined ? CAVE_PLAN.heroes.flatMap((rule) => plan.halls.map((hall) => ({ hall, rule }))) : [];
  const count = Math.max(heroes.length, Math.round(growth.clusters * crystals));
  for (let index = 0; index < count; index += 1) {
    const random = StoneRandom.fromSeed(cave.seed).fork(`crystals:${index}`);
    const hero = heroes[index];
    const z = hero === undefined
      ? cave.half * 0.92 - ((index + random.range(0.1, 0.9)) / count) * length * 0.95
      : hero.hall.from + (hero.hall.to - hero.hall.from) * random.range(...hero.rule.along);
    const side = hero !== undefined ? hero.hall.side * hero.rule.side : ((index + (cave.seed % 2)) % 2 === 0 ? 1 : -1);
    const hangs = hero !== undefined ? hero.rule.rise < 0 : random.next() < crystalRoof;
    const angle = hero !== undefined ? Math.PI / 2 - side * (hangs ? random.range(...hero.rule.angle) : Math.PI / 2 - random.range(...hero.rule.angle)) : hangs ? Math.PI / 2 - side * random.range(0.15, 0.95) : Math.PI / 2 - side * (Math.PI / 2 + random.range(-0.1, 0.62));
    const root = probe.surface(z, angle);
    if (root === undefined) {
      continue;
    }
    const kind = species(root, random);
    const out = probe.outward(root, 0.35);
    if (!probe.deep(root, out)) {
      continue;
    }
    // They stand up from the ground and hang from the roof rather than stick out straight.
    const axis = unit([out[0] * 0.7, out[1] * 0.7 + (hero?.rule.rise ?? (hangs ? -1.3 : 1.35)), out[2] * 0.7 + random.signed(0.3)]);
    const rank = plan === undefined ? (index % 3 === 0 ? growth.leading : 1) : hero === undefined ? CAVE_PLAN.others : growth.leading * hero.rule.size;
    const main = random.range(...growth.length) * crystalSize * rank;
    grow(add(root, axis, -main * growth.sunk), axis, main * (1 + growth.sunk), random.range(0.9, 1.25) * crystalGirth, kind, random);
    const [one, two] = besides(axis);
    const others = Math.round(random.range(...growth.others));
    for (let other = 0; other < others; other += 1) {
      const rank = (other + 1) / (others + 1);
      const turn = other * 2.4 + random.signed(0.5);
      const aside = add(add([0, 0, 0], one, Math.cos(turn)), two, Math.sin(turn));
      const lean = growth.lean[0] + (growth.lean[1] - growth.lean[0]) * rank * random.range(0.7, 1.15);
      const span = main * (0.86 - 0.6 * rank) * random.range(0.75, 1.15);
      const way = unit(add([axis[0] * Math.cos(lean), axis[1] * Math.cos(lean), axis[2] * Math.cos(lean)], aside, Math.sin(lean)));
      // All of a cluster fan out from one root.
      grow(add(add(root, aside, main * (0.05 + (hero === undefined ? 0.1 : CAVE_PLAN.crowd.base) * rank)), way, -span * growth.sunk), way, span * (1 + growth.sunk), random.range(0.8, 1.3) * crystalGirth, kind, random);
    }
    if (plan === undefined) {
      skirt(root, out, main, kind, random);
    } else {
      crowd(root, out, axis, main, kind, random, hero === undefined ? CAVE_PLAN.crowd.lesser : 1);
    }
    roots.push({ at: root, out, main });
  }

  const patches = Math.round(growth.patches * coat);
  for (let index = 0; index < patches; index += 1) {
    const random = StoneRandom.fromSeed(cave.seed).fork(`crystal-patch:${index}`);
    const z = cave.half * 0.92 - ((index + random.next()) / patches) * length * 0.95;
    const angle = random.range(-0.2, Math.PI + 0.2);
    const heart = probe.surface(z, angle);
    if (heart === undefined) {
      continue;
    }
    const kind = species(heart, random);
    const wide = random.range(...growth.patch);
    const [half, tall] = cave.section(z);
    const [least, most] = growth.coatLength;
    for (let small = 0; small < growth.crowd * wide * wide; small += 1) {
      const [turn, share] = [random.range(0, Math.PI * 2), Math.sqrt(random.next())];
      const place = probe.surface(z + Math.cos(turn) * share * wide, angle + (Math.sin(turn) * share * wide * 2) / (half + tall));
      if (place === undefined || Math.hypot(place[0] - heart[0], place[1] - heart[1], place[2] - heart[2]) >= wide * 1.7) {
        continue;
      }
      // A patch runs out in tongues rather than in a round edge.
      const tongue = fieldNoise(place[0] * 1.3, place[1] * 1.3, place[2] * 1.3, cave.seed + 305) * 0.75 + fieldNoise(place[0] * 3.7, place[1] * 3.7, place[2] * 3.7, cave.seed + 306) * 0.35;
      if (share > 0.15 + tongue * 1.15) {
        continue;
      }
      // The largest stand in the middle of a patch, which runs out in small points.
      const long = (least + (most - least) * raise(random.next(), 2.2)) * (1.25 - 0.95 * raise(share, 1.5)) * Math.sqrt(crystalSize);
      const tilt: Point = [random.signed(0.5), random.signed(0.5), random.signed(0.5)];
      const along = unit(add(probe.outward(place), tilt));
      found.push({ at: add(place, along, -long * 0.2), along, length: long * 1.2, girth: random.range(1.1, 1.8), spin: random.range(0, Math.PI * 2), own: random.next(), species: kind });
    }
  }

  const { girth, sunk, reach } = growth.beam;
  for (let index = 0; index < beams; index += 1) {
    const random = StoneRandom.fromSeed(cave.seed).fork(`beam:${index}`);
    const z = cave.half * 0.8 - ((index + random.next()) / beams) * length * 0.8;
    const side = index % 2 === 0 ? 1 : -1;
    const from = probe.surface(z, Math.PI / 2 - side * (Math.PI / 2 + random.range(-0.3, 0.55)));
    const to = probe.surface(z + random.signed(3.4), Math.PI / 2 + side * random.range(-0.3, 1.25));
    if (from === undefined || to === undefined) {
      continue;
    }
    const way: Point = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
    const far = Math.hypot(...way);
    if (far > 1.5 && far < reach) {
      const along = unit(way);
      // Some reach the other wall, others have not grown that far.
      const long = random.chance(0.55) ? far + sunk * 2 : far * random.range(0.55, 0.85) + sunk;
      const kind = species(from, random);
      found.push({ at: add(from, along, -sunk), along, length: long, girth: random.range(...girth) * Math.min(1.6, crystalSize), spin: random.range(0, Math.PI * 2), own: random.next(), species: kind });
      for (const end of [from, to]) {
        skirt(end, probe.outward(end, 0.35), Math.min(2.4, far * 0.4), kind, random);
      }
    }
  }
  if (plan === undefined || cave.controls.lamps === 0) {
    return { all: found, roots, feet: roots, stones: [], view: bestView(cave, ground, found, roots, crystalLamps(found)) };
  }
  const lamps = placeLamps(cave, plan, probe, ground, found);
  found.push(...lamps.crystals);
  lamps.feet.forEach(({ at, out, main }, index) => {
    crowd(at, out, out, main, lamps.crystals[index * CAVE_PLAN.lamps.shoots].species, StoneRandom.fromSeed(cave.seed).fork(`lamp-foot:${index}`), CAVE_PLAN.crowd.lesser);
  });
  const feet = [...roots, ...lamps.feet];
  const view = bestView(cave, ground, found, roots, crystalLamps(found));
  const end = view && farEnd(plan, probe, ground, view, lamps.feet);
  if (end !== undefined) {
    // Light at the far end of the view shows how deep the cave is.
    const random = StoneRandom.fromSeed(cave.seed).fork('beacon');
    const long = CAVE_PLAN.beacon.length;
    const shining = lampAt(cave, end.at, end.out, long, random, CAVE_PLAN.beacon.strength, CAVE_PLAN.beacon.species);
    found.push(...shining);
    crowd(end.at, end.out, end.out, long * CAVE_PLAN.lamps.foot, shining[0].species, random, CAVE_PLAN.crowd.lesser);
    feet.push({ ...end, main: long * CAVE_PLAN.lamps.foot });
  }
  const bank = view && nearBank(cave, plan, ground, view);
  found.push(...(bank?.crystals ?? []));
  return { all: view === undefined ? found : trimmed(found, view), roots, feet, stones: bank?.stones ?? [], view };
}

/**
 * Clusters that shine as lamps. One after the other goes where the way is darkest, to the wall that
 * lights most of it. A place just past an archway counts for more: light beyond a dark frame draws
 * people on. Lamps keep their distance, so that shade is left between them.
 */
function lampAt(cave: CaveShape, at: Point, out: Point, long: number, random: StoneRandom, strength = CAVE_PLAN.lamps.strength, kind?: 0 | 1): Crystal[] {
  const { shoots } = CAVE_PLAN.lamps;
  const axis = unit([out[0], out[1] + (out[1] < -0.3 ? -0.5 : 0.7), out[2]]);
  const [one, two] = besides(axis);
  const species = kind ?? (fieldNoise(at[0], at[1], at[2], cave.seed + 317) < cave.controls.lampMix ? 1 : 0);
  return Array.from({ length: shoots }, (_, shoot): Crystal => {
    const turn = shoot * 2.4 + random.signed(0.4);
    const outer = shoot / shoots;
    const lean = shoot === 0 ? 0 : random.range(0.2, 0.35) + 0.5 * outer;
    const aside = add(add([0, 0, 0], one, Math.cos(turn)), two, Math.sin(turn));
    const along = unit(add([axis[0] * Math.cos(lean), axis[1] * Math.cos(lean), axis[2] * Math.cos(lean)], aside, Math.sin(lean)));
    const span = long * (shoot === 0 ? 1 : (0.9 - 0.65 * outer) * random.range(0.8, 1.1));
    return {
      at: add(add(at, aside, shoot === 0 ? 0 : long * 0.08), along, -span * growth.sunk), along, length: span * (1 + growth.sunk), girth: random.range(0.8, 1.1),
      spin: random.range(0, Math.PI * 2), own: random.next(), species, lamp: strength
    };
  });
}

/** A low rock with crystals on it at the lower edge of a view, beside the way: what lies there gives the picture a near end. */
function nearBank(cave: CaveShape, plan: CavePlan, ground: (x: number, z: number) => number, view: FormationView): { readonly crystals: readonly Crystal[]; readonly stones: readonly CaveStone[] } | undefined {
  const { away, aside, room, radius, proud, rocks, count, spread, length: [least, most], species } = CAVE_PLAN.bank;
  const turn = view.azimuth * (Math.PI / 180);
  const [eyeX, eyeZ] = [view.target[0] + Math.sin(turn) * view.distance, view.target[2] + Math.cos(turn) * view.distance];
  const spot = aside.flatMap((off) => away.map((far) => {
    const heading = turn + Math.PI + off;
    return [eyeX + Math.sin(heading) * far, eyeZ + Math.cos(heading) * far] as const;
  })).find(([x, z]) => offWay(plan, x, 0.2, z) > room + radius * 0.5 && -cave.hollow(x, 0.6, z) > radius * 0.5);
  if (spot === undefined) {
    return undefined;
  }
  const random = StoneRandom.fromSeed(cave.seed).fork('bank');
  const [x, z] = spot;
  const y = Math.max(0, ground(x, z)) + proud - radius * BANK_TALL;
  const rock = (px: number, py: number, pz: number, size: number): CaveStone =>
    ({ x: px, y: py, z: pz, radius: size, yaw: random.range(0, Math.PI * 2), tilt: random.signed(0.25), form: random.integer(0, 5), ice: 0 });
  const stones = [rock(x, y, z, radius), ...Array.from({ length: rocks }, (_, index) => {
    const round = index * 2.4 + random.signed(0.4);
    const size = radius * random.range(0.22, 0.55);
    const far = radius * random.range(0.75, 1.25);
    return rock(x + Math.cos(round) * far, Math.max(0, ground(x, z)) - size * 0.25, z + Math.sin(round) * far, size);
  }).filter((stone) => offWay(plan, stone.x, 0.2, stone.z) > stone.radius * 0.5)];
  const crystals = Array.from({ length: count }, (_, index): Crystal => {
    // The longest stand in the middle and lean outwards round it.
    const out = Math.sqrt((index + 0.3) / count);
    const round = index * 2.4 + random.signed(0.3);
    const [dx, dz] = [Math.cos(round) * out * spread, Math.sin(round) * out * spread];
    const long = (least + (most - least) * raise(1 - out, 1.5)) * random.range(0.75, 1.2);
    const along = unit([dx * 1.7 + random.signed(0.2), 1, dz * 1.7 + random.signed(0.2)]);
    const foot: Point = [x + dx * radius, y + radius * BANK_TALL * Math.sqrt(Math.max(0.05, 1 - dx * dx - dz * dz)), z + dz * radius];
    return { at: add(foot, along, -long * 0.35), along, length: long * 1.35, girth: random.range(0.9, 1.4), spin: random.range(0, Math.PI * 2), own: random.next(), species };
  });
  return { crystals, stones };
}

/** The farthest place low on the wall where a view ends, a little beside its middle; undefined where the way or another lamp is too close. */
function farEnd(plan: CavePlan, probe: CaveProbe, ground: (x: number, z: number) => number, view: FormationView, lamps: readonly CrystalRoot[]): { readonly at: Point; readonly out: Point } | undefined {
  const { aside, reach, high } = CAVE_PLAN.beacon;
  const turn = view.azimuth * (Math.PI / 180);
  const eye: Point = [view.target[0] + Math.sin(turn) * view.distance, view.target[1], view.target[2] + Math.cos(turn) * view.distance];
  let best: { readonly at: Point; readonly out: Point; readonly far: number } | undefined;
  for (const off of aside) {
    const heading = turn + Math.PI + off;
    const hit = probe.strike(eye, [Math.sin(heading), 0, Math.cos(heading)], reach);
    if (hit === undefined) {
      continue;
    }
    const at = probe.strike([hit[0] - Math.sin(heading) * 0.4, ground(hit[0], hit[2]) + high, hit[2] - Math.cos(heading) * 0.4], [Math.sin(heading), 0, Math.cos(heading)], 4) ?? hit;
    const alone = lamps.every((lamp) => Math.hypot(...lamp.at.map((value, axis) => value - at[axis])) > CAVE_PLAN.lamps.spacing);
    const far = Math.hypot(at[0] - eye[0], at[2] - eye[2]);
    if (alone && offWay(plan, at[0], at[1] - ground(at[0], at[2]), at[2]) > 0.3 && far > Math.max(view.distance, best?.far ?? 0)) {
      best = { at, out: probe.outward(at, 0.35), far };
    }
  }
  return best;
}

function placeLamps(cave: CaveShape, plan: CavePlan, probe: CaveProbe, ground: (x: number, z: number) => number, crystals: readonly Crystal[]): { readonly crystals: readonly Crystal[]; readonly feet: readonly CrystalRoot[] } {
  const { tries, spacing, beckon, past, need, length, strength, most } = CAVE_PLAN.lamps;
  const random = StoneRandom.fromSeed(cave.seed).fork('crystal-lamps');
  const stops = Array.from({ length: Math.max(1, Math.floor(plan.to - plan.from)) }, (_, index): Point => {
    const z = plan.from + index + 0.5;
    const x = plan.way(z);
    return [x, ground(x, z) + 1.6, z];
  });
  const reaches = ([x, y, z]: Point, to: Point): boolean => {
    const way: Point = [to[0] - x, to[1] - y, to[2] - z];
    const far = Math.hypot(...way);
    return probe.strike([x, y, z], unit(way), far - 0.2) === undefined;
  };
  const gain = (from: Point, power: number, to: Point): number => {
    const away = Math.hypot(from[0] - to[0], from[1] - to[1], from[2] - to[2]);
    return away > light.reach || !reaches(from, to) ? 0 : (power * light.strength * (1 - away / light.reach) ** 2) / (0.3 + away * away);
  };
  const shine = stops.map((stop) => gather(crystals).reduce((sum, { place, weight }) => sum + gain(place, weight, stop), 0));
  const places = Array.from({ length: tries }, () => {
    const z = random.range(plan.from, plan.to);
    const at = probe.surface(z, random.range(-0.1, Math.PI + 0.1));
    if (at === undefined || offWay(plan, at[0], at[1] - ground(at[0], z), z) < 0.4) {
      return undefined;
    }
    const out = probe.outward(at, 0.35);
    // People come from either end, so light past an archway counts from both.
    const beckons = plan.arches.some((arch) => Math.abs(arch.z - z) > past[0] + arch.thick && Math.abs(arch.z - z) < past[1] + arch.thick);
    const heart = add(at, out, 0.8);
    return { at, out, beckons, lights: stops.map((stop) => gain(heart, strength, stop)) };
  }).filter((place) => place !== undefined);
  const lamps: Crystal[] = [];
  const feet: CrystalRoot[] = [];
  const taken: Point[] = [];
  const wanted = Math.min(most, Math.round(((plan.to - plan.from) / spacing) * cave.controls.lamps));
  while (taken.length < wanted) {
    let best: (typeof places)[number] | undefined;
    let most_ = 0;
    for (const place of places) {
      if (taken.some((other) => Math.hypot(other[0] - place.at[0], other[1] - place.at[1], other[2] - place.at[2]) < spacing)) {
        continue;
      }
      const worth = place.lights.reduce((sum, value, stop) => sum + Math.min(value, Math.max(0, need - shine[stop])), 0) * (1 + (place.beckons ? beckon : 0));
      if (worth > most_) {
        most_ = worth;
        best = place;
      }
    }
    if (best === undefined) {
      break;
    }
    const { at, out, lights } = best;
    taken.push(at);
    lights.forEach((value, stop) => { shine[stop] += value; });
    const long = random.range(...length);
    feet.push({ at, out, main: long * CAVE_PLAN.lamps.foot });
    lamps.push(...lampAt(cave, at, out, long, random));
  }
  return { crystals: lamps, feet };
}

/** The brightest spots of a cave, for hosts that light with lamps: strongest first. */
export function crystalLamps(crystals: readonly Crystal[], most: number = CAVE_PLAN.lamps.most): CrystalLamp[] {
  return gather(crystals).sort((a, b) => b.weight - a.weight).slice(0, most).map(({ place, weight, species }) => ({ at: place, species, power: weight * light.strength }));
}

/** Lumps of broken rock that a cluster has grown out of, half sunk in the wall round its root. */
export function socketStones(cave: CaveShape, ground: (x: number, z: number) => number, roots: readonly CrystalRoot[]): CaveStone[] {
  const { count, away, size, sunk } = CRYSTAL_CONFIG.growth.socket;
  const probe = new CaveProbe(cave, ground);
  return roots.flatMap(({ at, out, main }, index) => {
    const random = StoneRandom.fromSeed(cave.seed).fork(`crystal-socket:${index}`);
    return Array.from({ length: Math.round(count * cave.controls.sockets) }, (_, lump): CaveStone | undefined => {
      const turn = lump * 2.4 + random.signed(0.6);
      const far = main * random.range(...away);
      const wished = main * random.range(...size) * (1.25 - 0.5 * (far / (main * away[1])));
      const place = probe.foot(at, out, main, lump, far, turn);
      if (place === undefined) {
        return undefined;
      }
      // Beside the way of a walker only small ones find room.
      const aside = cave.plan === undefined ? Infinity : offWay(cave.plan, place[0], place[1] - ground(place[0], place[2]), place[2]);
      const radius = Math.min(wished, aside);
      if (radius < wished * 0.3) {
        return undefined;
      }
      const [x, y, z] = add(place, probe.outward(place), -radius * sunk);
      return { x, y, z, radius, yaw: random.range(0, Math.PI * 2), tilt: random.signed(0.9), form: random.integer(0, 5), ice: 0 };
    }).filter((stone) => stone !== undefined);
  });
}

/** How far the wall at each of many points is crusted with small crystals: 0 to 1, below 0 for the second species. */
export function crustOn(positions: ArrayLike<number>, crystals: readonly Crystal[]): Float32Array {
  const { reach, small, full } = CRYSTAL_CONFIG.growth.crust;
  const cells = new Map<string, Crystal[]>();
  const cellOf = (value: number): number => Math.floor(value / reach);
  for (const crystal of crystals.filter(({ length }) => length < small)) {
    const key = crystal.at.map(cellOf).join(':');
    cells.set(key, [...(cells.get(key) ?? []), crystal]);
  }
  return Float32Array.from({ length: positions.length / 3 }, (_, vertex) => {
    const [x, y, z] = [positions[vertex * 3], positions[vertex * 3 + 1], positions[vertex * 3 + 2]];
    const sums = [0, 0];
    for (let near = 0; near < 27; near += 1) {
      const key = `${cellOf(x) + (near % 3) - 1}:${cellOf(y) + (Math.floor(near / 3) % 3) - 1}:${cellOf(z) + Math.floor(near / 9) - 1}`;
      for (const { at, species } of cells.get(key) ?? []) {
        sums[species] += Math.max(0, 1 - Math.hypot(at[0] - x, at[1] - y, at[2] - z) / reach);
      }
    }
    return sums[1] > sums[0] ? -Math.min(1, sums[1] / full) : Math.min(1, sums[0] / full);
  });
}

interface Lamp {
  place: [number, number, number];
  weight: number;
  species: 0 | 1;
}

/** Crystals that stand close together shine as one lamp. */
function gather(crystals: readonly Crystal[]): Lamp[] {
  const bins = new Map<string, Lamp>();
  for (const { at, along, length, girth, species, lamp: extra = 0 } of crystals) {
    const place = add(at, along, length * 0.6);
    const weight = Math.min(2.2, length) ** 2 * girth * (1 + extra);
    const key = `${species}:${place.map((value) => Math.floor(value / light.bin)).join(':')}`;
    const lamp = bins.get(key) ?? { place: [0, 0, 0], weight: 0, species };
    place.forEach((value, axis) => { lamp.place[axis] += value * weight; });
    lamp.weight += weight;
    bins.set(key, lamp);
  }
  return [...bins.values()].map(({ place, weight, species }) => ({ place: place.map((value) => value / weight) as [number, number, number], weight, species }));
}

/** How brightly crystals light every point of a cave, walls in the way counted. */
export function bakeCrystalLight(crystals: readonly Crystal[], { min, size, count, data }: CaveLight): CrystalLight {
  const [nx, ny, nz] = count;
  const pitch = size[0] / (nx - 1);
  const lamps = gather(crystals);
  const room = (x: number, y: number, z: number): number => {
    const [cx, cy, cz] = [Math.round((x - min[0]) / pitch), Math.round((y - min[1]) / pitch), Math.round((z - min[2]) / pitch)];
    return cx < 0 || cy < 0 || cz < 0 || cx >= nx || cy >= ny || cz >= nz ? -1 : (data[(cx + (cy + cz * ny) * nx) * 4] / 255 - 0.5) * 2 * LIGHT_SPAN;
  };
  const lit = new Float32Array(nx * ny * nz * 2).fill(-1);
  for (let z = 0; z < nz; z += 1) {
    for (let y = 0; y < ny; y += 1) {
      for (let x = 0; x < nx; x += 1) {
        const [px, py, pz] = [min[0] + x * pitch, min[1] + y * pitch, min[2] + z * pitch];
        const here = (x + (y + z * ny) * nx) * 2;
        if (room(px, py, pz) < -pitch * 0.4) {
          continue;
        }
        const sum = [0, 0];
        for (const { place, weight, species } of lamps) {
          const [dx, dy, dz] = [place[0] - px, place[1] - py, place[2] - pz];
          const far = Math.hypot(dx, dy, dz);
          if (far > light.reach) {
            continue;
          }
          let clear = 1;
          for (let step = pitch; step < far - 0.7 && clear > 0; step += pitch) {
            const share = step / far;
            clear = Math.min(clear, 1 + room(px + dx * share, py + dy * share, pz + dz * share) * 3);
          }
          sum[species] += (Math.max(0, clear) * weight * light.strength * (1 - far / light.reach) ** 2) / (0.3 + far * far);
        }
        lit[here] = sum[0];
        lit[here + 1] = sum[1];
      }
    }
  }
  // Points inside the rock take the light of their neighbours, so that it reaches the face of a wall.
  let from = lit;
  for (let round = 0; round < 3; round += 1) {
    const to = from.slice();
    for (let z = 0; z < nz; z += 1) {
      for (let y = 0; y < ny; y += 1) {
        for (let x = 0; x < nx; x += 1) {
          const here = (x + (y + z * ny) * nx) * 2;
          if (from[here] >= 0) {
            continue;
          }
          let [first, second, seen] = [0, 0, 0];
          for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
            const [ox, oy, oz] = [x + dx, y + dy, z + dz];
            const other = (ox + (oy + oz * ny) * nx) * 2;
            if (ox >= 0 && oy >= 0 && oz >= 0 && ox < nx && oy < ny && oz < nz && from[other] >= 0) {
              first += from[other];
              second += from[other + 1];
              seen += 1;
            }
          }
          if (seen > 0) {
            to[here] = first / seen;
            to[here + 1] = second / seen;
          }
        }
      }
    }
    from = to;
  }
  return Uint8Array.from(from, (value) => Math.round(Math.sqrt(Math.min(1, Math.max(0, value) / light.span)) * 255));
}
