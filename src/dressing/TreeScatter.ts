import * as THREE from 'three';
import { DRESSING_CONFIG } from '../config/dressingConfig';
import { StoneRandom } from '../world/stones/StoneRandom';
import { stoneNoise } from '../world/stones/StoneMossField';
import type { CoverGround } from './GroundScatter';
import { SprigList } from './SprigMesh';

const SEED = 5311;
const TRIES = 12;
/** Metres round which trees gather, and the noise below which the ground between stays open. */
const STANDS = { size: 11, open: 0.4 } as const;
/** Least distance from rock, in metres. */
const CLEAR = 1.2;
const LEAN = 0.05;

export interface TreeSettings {
  /** Share of the configured amount. */
  readonly amount: number;
  readonly size: number;
  /** Nearest trees, in scene radii. */
  readonly start: number;
  /** Middle and width of the arc they fill, in radians. */
  readonly bearing: number;
  readonly arc: number;
  /** Snow lying on the boughs, 0 to 1. */
  readonly snow: number;
}

/** Conifers in loose stands round the stage; `far` ones are drawn with fewer boughs. */
export function* scatterTrees(
  ground: CoverGround,
  settings: TreeSettings
): Generator<void, { readonly near: SprigList; readonly far: SprigList }> {
  const { count, size, span, spacing, nearby, colors } = DRESSING_CONFIG.trees;
  const near = new SprigList();
  const far = new SprigList();
  const random = StoneRandom.fromSeed(SEED);
  const tones = colors.map((color) => new THREE.Color(color));
  const stage = Math.max(ground.reach, 3);
  const [inner, outer] = [stage * settings.start, stage * settings.start + span];
  const wanted = Math.round(count * settings.amount);
  const placed: (readonly [number, number, number])[] = [];
  const position = new THREE.Vector3();
  const up = new THREE.Vector3();
  const direction = new THREE.Vector3();
  const color = new THREE.Color();

  for (let index = 0; index < wanted * TRIES && placed.length < wanted; index += 1) {
    if (index % 200 === 199) {
      yield;
    }
    const angle = settings.bearing + (random.next() - 0.5) * settings.arc;
    const distance = inner + (outer - inner) * random.next() ** 1.25;
    const [x, z] = [Math.sin(angle) * distance, Math.cos(angle) * distance];
    const [roll, tone, turn] = [random.next(), random.next(), random.next() * Math.PI * 2];
    const height = ground.heightAt(x, z);
    const tall = THREE.MathUtils.lerp(size[0], size[1], roll ** 1.4) * settings.size;
    const gap = tall * spacing;
    if (
      stoneNoise(x / STANDS.size + 70, 2.5, z / STANDS.size) < STANDS.open ||
      ground.clearanceAt(x, z) < CLEAR + gap ||
      height < (ground.shoreAt ?? -Infinity) ||
      placed.some(([px, pz, room]) => Math.hypot(px - x, pz - z) < (room + gap) / 2)
    ) {
      continue;
    }
    placed.push([x, z, gap]);
    up.set((random.next() - 0.5) * LEAN, 1, (random.next() - 0.5) * LEAN).normalize();
    direction.set(Math.cos(turn), 0, Math.sin(turn)).addScaledVector(up, -Math.cos(turn) * up.x - Math.sin(turn) * up.z).normalize();
    position.set(x, height - tall * 0.03, z);
    color.copy(tones[0]).lerp(tones[1], tone);
    (distance - stage < nearby ? near : far).plant(position, tall, up, 1, direction, roll, color);
  }
  return { near, far };
}
