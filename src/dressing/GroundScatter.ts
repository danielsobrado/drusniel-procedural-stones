import * as THREE from 'three';
import { DRESSING_CONFIG, type CoverLayer, type SprigShape } from '../config/dressingConfig';
import { StoneRandom } from '../world/stones/StoneRandom';
import { stoneNoise } from '../world/stones/StoneMossField';
import { SprigList } from './SprigMesh';

const SEED = 9127;
const FOOT_REACH = 0.3;
const CLUMP_SIZE = 0.6;
const SLOPE_STEP = 0.05;
/** Attempts per plant; spots under stones and far from them are passed over. */
const TRIES = 4;
/** The same for what lies only at the foot of the stones, a small part of the stage. */
const FOOT_TRIES = 40;
/** Upward tilt below which nothing is planted; steep banks are backdrop. */
const STEEPEST = 0.78;
const THINNING = 5;
/** Noise below which the ground between groups stays open. */
const GROUPED = 0.58;
/** Scene radius in metres that holds a full set of grouped plants. */
const FULL_STAGE = 9;
const FLAT_SHAPES: ReadonlySet<SprigShape> = new Set(['pebble', 'leaf', 'twig', 'slab', 'block']);
/** Width of the planted bank in radians, and how far up it plants go. */
const BANK_ARC = 2.3;
const BANK_REACH = 1.5;

export interface CoverGround {
  /** Direction of ground that faces the viewer as a slope, if any; it gets more plants. */
  readonly bank?: { readonly bearing: number; readonly share: number };
  /** Radius of the stones on stage. */
  readonly reach: number;
  /** Height below which water keeps the ground bare. */
  readonly shoreAt?: number;
  heightAt(x: number, z: number): number;
  /** Daylight reaching a spot, 1 on stage and less in shaded surroundings. */
  lightAt(x: number, z: number): number;
  /** Metres to the nearest stone, 0 beneath one. */
  clearanceAt(x: number, z: number): number;
  /** How firmly feet and wheels have pressed a spot, 0 where nobody went; absent on ground that takes no marks. */
  pressedAt?(x: number, z: number): number;
}

/** Whether a plant of a size would stand in a track. */
export function inTrack(ground: CoverGround, x: number, z: number, size: number): boolean {
  const reach = size * DRESSING_CONFIG.trackRoom;
  return ground.pressedAt !== undefined && [[0, 0], [reach, 0], [-reach, 0], [0, reach], [0, -reach]].some(([dx, dz]) => ground.pressedAt!(x + dx, z + dz) > DRESSING_CONFIG.trackPress);
}

export interface CoverSettings {
  /** Share of the configured amount. */
  readonly amount: number;
  readonly size: number;
}

/** Scatter one kind of plant or litter, thickest where the stones stand. */
export function* scatterCover(
  layer: CoverLayer,
  ground: CoverGround,
  settings: CoverSettings,
  salt: number
): Generator<void, SprigList> {
  const list = new SprigList();
  const random = StoneRandom.fromSeed(SEED + salt);
  const colors = layer.colors.map((color) => new THREE.Color(color));
  const stage = Math.max(ground.reach, 1);
  const radius =
    Math.min(stage * layer.spread, stage + DRESSING_CONFIG.coverReach);
  const { groups, foot: band, sink = 0 } = layer;
  const tries = band === undefined ? TRIES : FOOT_TRIES;
  // Plants in groups keep their real size, so a small scene gets fewer and younger ones.
  const room = groups === undefined ? 1 : Math.min(1, stage / FULL_STAGE);
  const count = Math.round(layer.amount * settings.amount * room);
  // A wide scene keeps its cover by growing the plants, within reason.
  const crowding = Math.sqrt((Math.PI * radius * radius * DRESSING_CONFIG.coverDensity) / Math.max(count, 1));
  const growth = layer.shape === 'pebble' || groups !== undefined || band !== undefined ? 1 : Math.min(2.4, Math.max(1, crowding / 2.2));
  const position = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const direction = new THREE.Vector3();
  const color = new THREE.Color();
  const flat = FLAT_SHAPES.has(layer.shape);

  for (let index = 0; index < count * tries && list.count < count; index += 1) {
    if (index % 1000 === 999) {
      yield;
    }
    const banked = ground.bank !== undefined && random.chance(ground.bank.share);
    const angle = banked
      ? Math.PI / 2 - (ground.bank?.bearing ?? 0) + (random.next() - 0.5) * BANK_ARC
      : random.next() * Math.PI * 2;
    const distance = radius * (banked ? BANK_REACH : 1) * random.next() ** (0.5 + layer.crowd * 0.35);
    const x = Math.cos(angle) * distance;
    const z = Math.sin(angle) * distance;
    const roll = random.next();
    const tone = random.next();
    const clearance = ground.clearanceAt(x, z);
    const clump = stoneNoise(x / CLUMP_SIZE + 50, 3.5, z / CLUMP_SIZE + 50);
    if (clearance <= 0.02 || clump + roll * 0.5 < 0.36 + layer.crowd * 0.18) {
      continue;
    }
    if (groups !== undefined && stoneNoise(x / groups + 9, 7.5 + salt * 0.2, z / groups) + roll * 0.16 < GROUPED) {
      continue;
    }
    if (random.next() > (band === undefined ? Math.exp(-clearance / THINNING) + 0.15 : Math.exp(-clearance / band))) {
      continue;
    }
    const foot = Math.exp(-clearance / FOOT_REACH);
    const rim = 1 - Math.min(1, distance / radius) ** 4 * (1 - DRESSING_CONFIG.coverEdge);
    const size =
      THREE.MathUtils.lerp(layer.size[0], layer.size[1], roll * roll) *
      growth *
      room *
      settings.size *
      rim *
      (band === undefined ? 1 : 0.35 + 0.65 * Math.exp(-clearance / band)) *
      (flat ? 1 : 0.75 + foot * 0.55);
    const height = ground.heightAt(x, z);
    if (ground.shoreAt !== undefined && height < ground.shoreAt) {
      continue;
    }
    normal
      .set(
        ground.heightAt(x - SLOPE_STEP, z) - ground.heightAt(x + SLOPE_STEP, z),
        SLOPE_STEP * 2,
        ground.heightAt(x, z - SLOPE_STEP) - ground.heightAt(x, z + SLOPE_STEP)
      )
      .normalize();
    if (normal.y < STEEPEST) {
      continue;
    }
    const turn = random.next() * Math.PI * 2;
    direction.set(Math.cos(turn), flat ? (roll - 0.4) * 0.3 : 0, Math.sin(turn));
    direction.addScaledVector(normal, -direction.dot(normal)).normalize();
    position.set(x, height - size * ((flat ? 0.05 : 0.04) + sink * tone * 0.6), z);
    const at = tone * (colors.length - 1);
    color
      .copy(colors[Math.floor(at)])
      .lerp(colors[Math.min(colors.length - 1, Math.floor(at) + 1)], at % 1)
      .multiplyScalar((0.7 + clump * 0.6) * ground.lightAt(x, z));
    if (inTrack(ground, x, z, size)) {
      continue;
    }
    list.plant(position, size, normal, 1 - foot * 0.45, direction, roll, color);
  }
  return list;
}
