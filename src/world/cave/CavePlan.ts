import { CAVE_PLAN } from '../../config/caveConfig';
import { StoneRandom } from '../stones/StoneRandom';

/** What the plan of a cave is drawn on. */
export interface CaveGroundPlan {
  readonly seed: number;
  readonly half: number;
  readonly arches: number;
  readonly pillars: number;
  /** Width of the way through, in metres. */
  readonly route: number;
  middle(z: number): number;
  section(z: number): readonly [number, number];
}

export interface Arch {
  readonly x: number;
  readonly z: number;
  readonly half: number;
  readonly tall: number;
  readonly thick: number;
}

/** A stretch between two archways, with the side on which its great crystal stands. */
export interface Hall {
  readonly from: number;
  readonly to: number;
  readonly side: 1 | -1;
}

export interface CavePlan {
  readonly halls: readonly Hall[];
  readonly arches: readonly Arch[];
  /** Middles of pillars and their radii. */
  readonly pillars: readonly { readonly x: number; readonly z: number; readonly radius: number }[];
  /** Ends of the way, and half its width. */
  readonly from: number;
  readonly to: number;
  readonly wide: number;
  /** Middle of the way at a distance along the cave. */
  way(z: number): number;
}

const smooth = (t: number): number => t * t * (3 - 2 * t);

/**
 * Lay a cave out along a way that can be walked. Halls of uneven length follow each other between
 * archways; the way swings from side to side, so that each hall opens up late and its great crystal
 * stands across from whoever comes in. Everything else keeps off the way.
 */
export function planCave(ground: CaveGroundPlan): CavePlan {
  const { ends, swing, uneven, arch, pillar } = CAVE_PLAN;
  const { half, seed, route } = ground;
  const random = StoneRandom.fromSeed(seed).fork('cave-plan');
  const wide = route / 2;
  const [from, to] = [-half + ends, half - ends];
  const count = Math.round(ground.arches) + 1;
  const first: 1 | -1 = random.chance(0.5) ? 1 : -1;
  // Narrow and wide, short and long take turns.
  const lengths = Array.from({ length: count }, (_, index) => 1 + (index % 2 === 0 ? uneven : -uneven) * random.range(0.5, 1));
  const total = lengths.reduce((sum, length) => sum + length, 0);
  let at = from;
  const halls = lengths.map((length, index): Hall => {
    const start = at;
    at += (length / total) * (to - from);
    return { from: start, to: at, side: index % 2 === 0 ? first : first === 1 ? -1 : 1 };
  });
  const arches = halls.slice(1).map(({ from: z }): Arch => {
    const [across, tall] = ground.section(z);
    return {
      z,
      x: ground.middle(z) + random.signed(0.12) * across,
      half: Math.min(across * 0.9, Math.max(route * arch.room, across * random.range(...arch.half))),
      tall: Math.max(arch.least, tall * random.range(...arch.tall)),
      thick: random.range(...arch.thick)
    };
  });
  const stops = [
    { z: from, x: ground.middle(from) },
    ...halls.flatMap(({ from: start, to: end, side }, index) => {
      const z = (start + end) / 2;
      const [across] = ground.section(z);
      const bend = { z, x: ground.middle(z) - side * across * swing };
      return index < arches.length ? [bend, { z: arches[index].z, x: arches[index].x }] : [bend];
    }),
    { z: to, x: ground.middle(to) }
  ];
  const way = (z: number): number => {
    const next = stops.findIndex((stop) => stop.z > z);
    if (next <= 0) {
      return next === 0 ? stops[0].x : stops[stops.length - 1].x;
    }
    const [a, b] = [stops[next - 1], stops[next]];
    return a.x + (b.x - a.x) * smooth((z - a.z) / (b.z - a.z));
  };
  // Pillars flank the way just before an archway, now on one side and now on the other.
  const pillars = Array.from({ length: Math.round(ground.pillars) }, (_, index) => {
    const hall = halls[index % count];
    const z = hall.from + (hall.to - hall.from) * random.range(...pillar.along);
    const radius = random.range(...pillar.radius);
    const side = index % 2 === 0 ? -hall.side : hall.side;
    return { z, radius, x: way(z) + side * (wide + radius * pillar.foot + random.range(...pillar.aside)) };
  });
  return { halls, arches, pillars, from, to, wide, way };
}

/** Metres from the way at a height over the ground: negative where a walker needs the room. */
export function offWay(plan: CavePlan, x: number, over: number, z: number): number {
  const along = Math.max(plan.from - z, z - plan.to, 0);
  return Math.max(Math.hypot(x - plan.way(z), along) - plan.wide, over - CAVE_PLAN.headroom);
}
