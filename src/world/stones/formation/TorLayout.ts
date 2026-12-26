import {
  FORMATION_CONFIG,
  type FormationControls,
  type TorLayoutConfig,
  type TorMassSpec
} from '../../../config/formationConfig';
import type { StoneSheeting } from '../StoneSheeting';
import { StoneRandom } from '../StoneRandom';
import type { FormationStand } from './FormationLayout';
import type { BenchShape } from './BenchRelief';
import { TorField, type TorMass, type TorPlane, type TorRelief } from './TorField';
import { raise } from '../../raise';

const RADIANS = Math.PI / 180;
const SEED_LIMIT = 0x7fffffff;
/** Control values at which the authored depths apply unchanged. */
const NEUTRAL = 0.5;
/** Farthest that questions about nearby rock look. */
const QUERY_REACH = 3;

export interface TorPlan {
  /** Each large mass by itself, then the loose rock as one. */
  readonly bodies: readonly { readonly field: TorField; readonly loose: boolean }[];
  readonly stand: FormationStand;
}

/** Joints of the outcrop, shared by its mesh and its surface shader. */
export function torSheeting(
  controls: FormationControls,
  { sheeting }: TorLayoutConfig = FORMATION_CONFIG.layout.tor
): StoneSheeting {
  return { ...sheeting, thickness: controls.ledgeHeight, open: controls.cracks };
}

/** Broken beds as deep as the controls ask for. */
function benchesOf({ benches: amount }: FormationControls, { benches }: TorLayoutConfig['relief'], seed: number): BenchShape {
  return { ...benches, depth: benches.depth * amount, fine: { ...benches.fine, depth: benches.fine.depth * amount }, fault: { ...benches.fault, step: benches.fault.step * amount }, seed };
}

function resolveMass(
  spec: TorMassSpec,
  seed: number,
  random: StoneRandom,
  wide: number,
  high: number,
  jitter: number
): TorMass {
  const vary = (): number => 1 + random.signed(jitter);
  const [x, y, z] = spec.at;
  const plane = ([nx, ny, nz, reach]: readonly [number, number, number, number]): TorPlane => {
    // Planes keep touching the same spot of the mass while it is stretched.
    const [sx, sy, sz] = [nx / wide, ny / high, nz / wide];
    const length = Math.hypot(sx, sy, sz);
    return {
      nx: sx / length,
      ny: sy / length,
      nz: sz / length,
      reach: (reach * vary() * Math.hypot(nx, ny, nz)) / length
    };
  };
  return {
    seed,
    x: x * wide + random.signed(jitter),
    y: y * high,
    z: z * wide + random.signed(jitter),
    yaw: spec.yaw * RADIANS + random.signed(jitter),
    radii: [spec.radii[0] * wide * vary(), spec.radii[1] * high, spec.radii[2] * wide * vary()],
    squareness: spec.squareness,
    planes: spec.planes.map(plane),
    splits: (spec.splits ?? []).map(([nx, nz, offset, shift]) => {
      const length = Math.hypot(nx, nz);
      return { nx: nx / length, nz: nz / length, offset: offset * wide, shift };
    }),
    coarse: spec.coarse
  };
}

/** Loose blocks and half-buried slabs, crowding the foot and thinning outwards. */
function scatterRubble(
  random: StoneRandom,
  amount: number,
  wide: number,
  rubble: TorLayoutConfig['rubble'],
  covered: (x: number, z: number) => number
): TorMass[] {
  const masses: TorMass[] = [];
  const count = Math.round(rubble.count * amount);
  // Blocks lie where a face broke away, not evenly round the rock.
  const falls = Array.from({ length: rubble.falls }, (_, index) => rubble.arc[0] + random.fork(`fall:${index}`).signed(rubble.arc[1]));
  for (let index = 0; index < count; index += 1) {
    const stream = random.fork(`rubble:${index}`);
    const fall = falls[stream.integer(0, falls.length - 1)];
    const angle = (fall + stream.signed(1) * stream.next() * rubble.scatter) * RADIANS;
    const outwards = raise(stream.next(), 2.4) * rubble.spread;
    // Walk in from outside to the foot of the rock, then step back out.
    let distance = rubble.start * wide;
    while (distance > 0.5 && covered(Math.sin(angle) * distance, Math.cos(angle) * distance) > 0.1) {
      distance -= 0.25;
    }
    distance += outwards;
    const size = rubble.size[0] + (rubble.size[1] - rubble.size[0]) * raise(stream.next(), 3);
    const flat = stream.chance(rubble.slabs);
    const height = size * (flat ? stream.range(0.28, 0.42) : stream.range(0.6, 0.95));
    const planes = Array.from({ length: 5 }, (): TorPlane => {
      const turn = stream.range(0, Math.PI * 2);
      const ny = stream.range(-0.1, 1);
      const level = Math.hypot(1, ny);
      const [nx, nz] = [Math.cos(turn) / level, Math.sin(turn) / level];
      const support = Math.hypot(nx * size, (ny / level) * height, nz * size * 0.75);
      return { nx, ny: ny / level, nz, reach: support * stream.range(0.66, 0.92) };
    });
    masses.push({
      seed: stream.integer(1, SEED_LIMIT),
      x: Math.sin(angle) * distance,
      y: height * stream.range(-0.6, flat ? -0.05 : 0.1),
      z: Math.cos(angle) * distance,
      yaw: stream.range(0, Math.PI * 2),
      radii: [size, height, size * 0.75],
      squareness: stream.range(2.8, 5),
      planes,
      splits: []
    });
  }
  return masses;
}

/** Place the masses and rubble of a tor. */
export function planTor(
  seed: number,
  controls: FormationControls,
  layout: TorLayoutConfig = FORMATION_CONFIG.layout.tor
): TorPlan {
  const { size, masses: authored, relief } = layout;
  const random = StoneRandom.fromSeed(seed).fork('tor');
  const wide = controls.columnWidth / size[0];
  const high = controls.height / size[1];
  const worn = controls.erosion / NEUTRAL;
  const form: TorRelief = {
    ...relief,
    sheeting: torSheeting(controls, layout),
    step: relief.step * worn,
    breaks: relief.breaks * worn,
    terraces: controls.terraces,
    terraceHeight: controls.ledgeHeight * relief.terraceLedges,
    gullies: controls.gullies * relief.gullyDepth,
    benches: controls.benches > 0 ? benchesOf(controls, relief, seed) : undefined,
    splitDepth: (relief.splitDepth * controls.cleft) / NEUTRAL
  };
  const masses = authored
    .slice(0, Math.max(1, Math.round(controls.columns)))
    .map((spec, index) =>
      resolveMass(spec, random.fork(`seed:${index}`).integer(1, SEED_LIMIT), random.fork(`mass:${index}`), wide, high, layout.jitter)
    );
  const solid = new TorField(masses, form);
  const loose = scatterRubble(random, controls.rubble, wide, layout.rubble, (x, z) => solid.shape(x, 0.1, z));
  const flowing = layout.blend === undefined ? [] : masses.filter(({ coarse }) => coarse === undefined);
  return {
    bodies: [
      ...(flowing.length > 0 ? [{ field: new TorField(flowing, { ...form, blend: layout.blend }), loose: false }] : []),
      ...masses.filter((mass) => !flowing.includes(mass)).map((mass) => ({ field: new TorField([mass], form), loose: false })),
      ...(loose.length > 0 ? [{ field: new TorField(loose, { ...form, step: 0, terraces: 0, gullies: 0, benches: undefined }), loose: true }] : [])
    ],
    stand: { x: 0, y: 0, z: rubbleEdge(solid) }
  };
}

/** A clear spot in front of the rock. */
function rubbleEdge(solid: TorField): number {
  let z = solid.bounds.max[2];
  while (z > 0 && solid.shape(0, 0.1, z) > 2) {
    z -= 0.25;
  }
  return z;
}

/** Distance to rock, optionally leaving out one body of the plan. */
export function torDistance({ bodies }: TorPlan): (x: number, y: number, z: number, except?: number) => number {
  const boxed = bodies.flatMap(({ field }, body) =>
    field.parts.map((part) => ({ field, body, part: [part], box: field.boxOf(part, QUERY_REACH) }))
  );
  return (x, y, z, except = -1) => {
    let nearest = QUERY_REACH;
    for (const { field, body, part, box } of boxed) {
      const [low, high] = box;
      if (
        body !== except &&
        x > low[0] && x < high[0] && y > low[1] && y < high[1] && z > low[2] && z < high[2]
      ) {
        nearest = Math.min(nearest, field.shape(x, y, z, part));
      }
    }
    return nearest;
  };
}
