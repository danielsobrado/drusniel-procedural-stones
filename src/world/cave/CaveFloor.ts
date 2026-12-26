import { fieldNoise } from '../stones/formation/FieldNoise';
import { StoneRandom } from '../stones/StoneRandom';
import type { CaveShape } from './CaveShape';
import { raise } from '../raise';
import { offWay } from './CavePlan';

/** Largest stone that a walker steps over. */
const UNDERFOOT = 0.2;
const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));
const smooth = (t: number): number => t * t * (3 - 2 * t);

export interface CaveStone {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radius: number;
  readonly yaw: number;
  readonly tilt: number;
  readonly form: number;
  /** 0 for dark rock, 1 for clear ice, 2 for a flat slab of it. */
  readonly ice: number;
}

/** Gravel, stream and stones on the ground; the water stands at height 0. */
export class CaveFloor {
  public constructor(private readonly cave: CaveShape) {}

  /** Middle and half width of the stream. */
  public stream(z: number): readonly [number, number] {
    const { width, stream } = this.cave.controls;
    const [half] = this.cave.section(z);
    const sway = Math.sin(z * 0.37 + 0.9) * 0.5 + Math.sin(z * 0.83) * 0.16;
    const wide = stream * width * 0.24 * (1 + 0.22 * Math.sin(z * 0.52 + 2));
    return [this.cave.middle(z) + half * 0.03 + sway, wide];
  }

  public height(x: number, z: number): number {
    const { seed, controls: { stream, snow, steps } } = this.cave;
    const [middle, half] = this.stream(z);
    // The shore runs in and out, with small bars of gravel.
    const shore = (fieldNoise(x * 0.5, 8, z * 0.75, seed + 204) - 0.5) * 1.5 + (fieldNoise(x * 1.6, 8, z * 1.9, seed + 205) - 0.5) * 0.7;
    const away = Math.abs(x - middle) - half + shore;
    const rough = (fieldNoise(x * 0.7, 3, z * 0.7, seed + 201) - 0.5) * 0.16 + (fieldNoise(x * 2.3, 3, z * 2.3, seed + 202) - 0.5) * 0.07;
    const outside = clamp01((-z - this.cave.half - 1) / 8);
    const bank = stream > 0 ? smooth(clamp01((away + 0.5) / 2.6)) * 0.42 * (1 - outside * 0.75) : 0.12;
    const bed = stream > 0 ? -0.2 * (1 - smooth(clamp01((away + 0.9) / 1.2))) : 0;
    // Snow lies deeper towards the walls, in soft drifts.
    const drift = snow * smooth(clamp01((away + 0.2) / 1.6)) * (0.1 + 0.34 * fieldNoise(x * 0.42, 6, z * 0.42, seed + 203) + 0.13 * fieldNoise(x * 1.15, 6, z * 0.8, seed + 206));
    // The ground stays under the steps.
    const lift = this.cave.lift(z);
    const under = lift === 0 ? 0 : 0.62 * (1 - smooth(clamp01((Math.abs(x - this.cave.middle(z)) - 1.15) / 0.8))) * smooth(clamp01((z - this.cave.stairs + 0.72 * steps + 0.6) / 0.8));
    // Snow has banked up round the spires.
    let banked = 0;
    for (const spire of snow > 0 ? this.cave.spires : []) {
      const near = Math.hypot(x - spire.x, (z - spire.z) * 0.8) / (spire.radius * 2.4 + 0.25);
      banked = Math.max(banked, near > 2.4 ? 0 : Math.exp(-near * near) * (0.16 + spire.radius * 0.75) * snow);
    }
    return lift - under + bank + bed + drift + banked + rough * (0.6 + 0.4 * clamp01(away + 0.5)) * (1 - 0.7 * snow);
  }

  /** How much light the ground gets beside walls and blocks, 0 to 1. */
  public openness(x: number, z: number, blocks: readonly CaveStone[]): number {
    const y = this.height(x, z);
    let open = 0.25 + 0.75 * smooth(clamp01(this.cave.ice(x, y + 0.25, z) / 0.75));
    for (const stone of blocks) {
      open = Math.min(open, 0.3 + 0.7 * smooth(clamp01((Math.hypot(x - stone.x, z - stone.z) / stone.radius - 0.55) / 0.75)));
    }
    return open;
  }

  public stones(): readonly CaveStone[] {
    const { controls: { stones, blocks, length, frozen, sculpt }, half } = this.cave;
    const random = StoneRandom.fromSeed(this.cave.seed).fork('cave-stones');
    const all: CaveStone[] = [];
    const add = (x: number, z: number, radius: number, sink: number, ice = 0): void => {
      const { plan } = this.cave;
      if (plan !== undefined && radius > UNDERFOOT && offWay(plan, x, 0, z) < radius) {
        return;
      }
      if (this.cave.hollow(x, Math.max(0.15, radius * 0.4), z) < -radius * 0.55 || z < -half) {
        all.push({
          x, z, radius, ice,
          y: this.height(x, z) + radius * sink,
          yaw: random.range(0, Math.PI * 2), tilt: random.signed(0.3), form: Math.floor(random.range(0, 6))
        });
      }
    };
    // Broken rock lies in a row along the near bank, half buried, with rubble gathered round it.
    for (let index = 0; sculpt > 0 && index < 7 * stones; index += 1) {
      const z = half * (0.36 - index * 0.085) + random.signed(0.12);
      const [middle, wide] = this.stream(z);
      const [x, radius] = [middle - wide + 0.25 + random.signed(0.22), random.range(0.2, 0.46)];
      add(x, z, radius, 0.02);
      if (all.length === 0) {
        continue;
      }
      all[all.length - 1] = { ...all[all.length - 1], form: 1 + 2 * Math.floor(random.range(0, 3)) };
      for (let near = 0; near < 9; near += 1) {
        const [turn, away] = [random.range(0, Math.PI * 2), radius * random.range(0.9, 1.9)];
        add(x + Math.cos(turn) * away, z + Math.sin(turn) * away, 0.03 + random.range(0, 1) ** 2 * 0.11, 0.05);
      }
    }
    // A string of larger stones along the near bank, thinning out into the water.
    for (let index = 0; index < 15 * stones; index += 1) {
      const z = -half * 0.75 + random.range(0, 1) * length * 0.62;
      const [middle, wide] = this.stream(z);
      add(middle - wide + random.signed(0.42), z, 0.13 + raise(random.range(0, 1), 2.2) * 0.36, 0.12);
    }
    for (let index = 0; index < 26 * stones; index += 1) {
      const z = -half * 1.1 + random.range(0, 1) * length * 0.85;
      const [middle, wide] = this.stream(z);
      add(middle + random.signed(wide * 1.05), z, 0.06 + raise(random.range(0, 1), 2.6) * 0.22, 0.42);
    }
    for (let index = 0; index < 320 * stones; index += 1) {
      const z = -half * 1.5 + random.range(0, 1) * length * 1.15;
      const [middle, wide] = this.stream(z);
      const side = random.range(0, 1) < 0.72 ? -1 : 1;
      add(middle + side * (wide * 0.9 + raise(random.range(0, 1), 1.6) * 3.4), z, 0.025 + raise(random.range(0, 1), 3) * 0.14, 0.15);
    }
    // Slabs of the broken cover lie on a frozen stream.
    for (let index = 0; index < 5 * frozen; index += 1) {
      const z = half * (0.36 - index * 0.17);
      const [middle, wide] = this.stream(z);
      const x = middle + (index % 2 === 0 ? -0.35 : 0.3) * wide + random.signed(0.2);
      all.push({ x, z, radius: random.range(0.42, 0.72), ice: 2, y: 0.09, yaw: random.range(0, Math.PI * 2), tilt: random.signed(0.03), form: index });
    }
    for (let index = 0; index < 14 * blocks; index += 1) {
      const z = -half * 0.95 + random.range(0, 1) * length * 0.75;
      const [wide] = this.cave.section(z);
      const side = random.range(0, 1) < 0.5 ? -1 : 1;
      add(this.cave.middle(z) + side * wide * random.range(0.62, 0.9), z, 0.14 + random.range(0, 1) ** 2 * 0.42, sculpt > 0 ? 0.08 : 0.3, 1);
    }
    // Bare pebbles would float on the snow like chips.
    return this.cave.controls.snow > 0.5 ? all.filter(({ ice }) => ice > 0) : all;
  }
}
