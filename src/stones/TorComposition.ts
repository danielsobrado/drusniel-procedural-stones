import {
  FRACTURED_ROCK_CONFIG,
  fracturedRocksInFamily,
  type FracturedRockId
} from '../config/fracturedRockConfig';
import { StoneRandom } from '../world/stones/StoneRandom';

const TWO_PI = Math.PI * 2;
const SEED_LIMIT = 999999;

export interface TorSettings {
  readonly seed: number;
  readonly budget: number;
  readonly radius: number;
  readonly aspect: number;
}

export interface TorStone {
  readonly rock: FracturedRockId;
  readonly seed: number;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly scale: number;
  readonly debris: boolean;
  /** Share of its height below ground, instead of the usual embed. */
  readonly sink?: number;
}

function lerp([start, end]: readonly [number, number], amount: number): number {
  return start + (end - start) * amount;
}

/** An authored outcrop: one ruling mass, its shoulders and stacks, and rubble at the foot. */
function composeOutcrop(settings: TorSettings): readonly TorStone[] {
  const { size, jitter, masses, rubble } = FRACTURED_ROCK_CONFIG.outcrop;
  const random = StoneRandom.fromSeed(settings.seed).fork('outcrop');
  const unit = size * settings.radius;
  const radians = Math.PI / 180;
  const placed = masses.map((mass, index): TorStone => {
    const stream = random.fork(`mass:${index}`);
    return {
      rock: mass.rock,
      seed: stream.integer(1, SEED_LIMIT),
      x: (mass.x + stream.signed(jitter)) * unit,
      z: (mass.z + stream.signed(jitter)) * unit * (settings.aspect / 0.75),
      yaw: (mass.yaw + stream.signed(jitter * 90)) * radians,
      scale: mass.scale * unit * (1 + stream.signed(jitter)),
      debris: false,
      sink: mass.sink
    };
  });
  const [middle, spread] = rubble.arc;
  const loose = Array.from({ length: Math.round(settings.budget) }, (_, index): TorStone => {
    const stream = random.fork(`rubble:${index}`);
    const angle = (middle + stream.signed(spread)) * radians;
    const reach = lerp(rubble.reach, stream.next()) * unit;
    return {
      rock: rubble.rocks[stream.integer(0, rubble.rocks.length - 1)],
      seed: stream.integer(1, SEED_LIMIT),
      x: Math.sin(angle) * reach,
      z: Math.cos(angle) * reach,
      yaw: stream.range(0, TWO_PI),
      scale: lerp(rubble.scale, stream.next() ** 2.2) * unit,
      debris: true,
      sink: lerp(rubble.sink, stream.next())
    };
  });
  return [...placed, ...loose];
}

/** Lay out a tor of the selected rock's family: keystones, crowding stones and scree. */
export function composeTor(rock: FracturedRockId, settings: TorSettings): readonly TorStone[] {
  const { rocks, tor, outcrop } = FRACTURED_ROCK_CONFIG;
  if (rocks[rock].family === outcrop.family) {
    return composeOutcrop(settings);
  }
  const family = fracturedRocksInFamily(rocks[rock].family);
  const random = StoneRandom.fromSeed(settings.seed).fork('tor');
  const keystones = random.integer(1, tor.maxKeystones);
  const screeCount = random.integer(...tor.screeCount);

  const place = (stream: StoneRandom, reach: number, scale: number, debris: boolean): TorStone => {
    const angle = stream.range(0, TWO_PI);
    return {
      rock: family[stream.integer(0, family.length - 1)],
      seed: stream.integer(0, SEED_LIMIT),
      x: Math.cos(angle) * reach * settings.radius,
      z: Math.sin(angle) * reach * settings.radius * settings.aspect,
      yaw: stream.range(0, TWO_PI),
      scale,
      debris
    };
  };

  const stones = Array.from({ length: Math.round(settings.budget) }, (_, index) => {
    const stream = random.fork(`stone:${index}`);
    if (index < keystones) {
      const reach = tor.keystoneReach * stream.next();
      return place(stream, reach, lerp(tor.keystoneScale, stream.next()), false);
    }
    const reach = lerp(tor.stoneReach, Math.sqrt(stream.next()));
    const scale =
      lerp([tor.stoneScale[1], tor.stoneScale[0]], reach) *
      lerp(tor.stoneScaleJitter, stream.next());
    return place(stream, reach, scale, false);
  });
  const scree = Array.from({ length: screeCount }, (_, index) => {
    const stream = random.fork(`scree:${index}`);
    const reach = lerp(tor.screeReach, Math.sqrt(stream.next()));
    return place(stream, reach, lerp(tor.screeScale, stream.next()), true);
  });
  return [...stones, ...scree];
}
