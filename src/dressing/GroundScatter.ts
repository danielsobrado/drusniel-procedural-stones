import * as THREE from 'three';
import { DRESSING_CONFIG, type CoverLayer } from '../config/dressingConfig';
import { StoneRandom } from '../world/stones/StoneRandom';
import { stoneNoise } from '../world/stones/StoneMossField';
import { SprigList } from './SprigMesh';

const SEED = 9127;
const FOOT_REACH = 0.3;
const CLUMP_SIZE = 0.6;
const SLOPE_STEP = 0.05;

export interface CoverGround {
  /** Radius of the stones on stage. */
  readonly reach: number;
  heightAt(x: number, z: number): number;
  /** Ground height including the distant land. */
  landAt(x: number, z: number): number;
  /** Metres to the nearest stone, 0 beneath one. */
  clearanceAt(x: number, z: number): number;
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
    layer.inner === undefined
      ? Math.min(stage * layer.spread, stage + DRESSING_CONFIG.coverReach)
      : stage * layer.spread + layer.inner;
  const count = Math.round(layer.amount * settings.amount);
  // A wide scene keeps its cover by growing the plants, within reason.
  const crowding = Math.sqrt((Math.PI * radius * radius * DRESSING_CONFIG.coverDensity) / Math.max(count, 1));
  const growth = layer.shape === 'pebble' || layer.inner !== undefined ? 1 : Math.min(2.4, Math.max(1, crowding / 2.2));
  const position = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const direction = new THREE.Vector3();
  const color = new THREE.Color();
  const near = layer.inner ?? 0;
  const flat = layer.shape === 'pebble' || layer.shape === 'leaf' || layer.shape === 'twig';

  for (let index = 0; index < count; index += 1) {
    if (index % 1000 === 999) {
      yield;
    }
    const angle = random.next() * Math.PI * 2;
    const distance = near + (radius - near) * random.next() ** (0.5 + layer.crowd * 0.35);
    const x = Math.cos(angle) * distance;
    const z = Math.sin(angle) * distance;
    const roll = random.next();
    const tone = random.next();
    const clearance = ground.clearanceAt(x, z);
    const clump = stoneNoise(x / CLUMP_SIZE + 50, 3.5, z / CLUMP_SIZE + 50);
    if (clearance <= 0.02 || clump + roll * 0.5 < 0.36 + layer.crowd * 0.18) {
      continue;
    }
    const foot = Math.exp(-clearance / FOOT_REACH);
    const rim = 1 - (distance / radius) ** 4 * (1 - DRESSING_CONFIG.coverEdge);
    const size =
      THREE.MathUtils.lerp(layer.size[0], layer.size[1], roll * roll) *
      growth *
      settings.size *
      rim *
      (flat ? 1 : 0.75 + foot * 0.55);
    const height = near > 0 ? ground.landAt(x, z) : ground.heightAt(x, z);
    normal
      .set(
        ground.heightAt(x - SLOPE_STEP, z) - ground.heightAt(x + SLOPE_STEP, z),
        SLOPE_STEP * 2,
        ground.heightAt(x, z - SLOPE_STEP) - ground.heightAt(x, z + SLOPE_STEP)
      )
      .normalize();
    if (near > 0) {
      normal.set(0, 1, 0);
    }
    const turn = random.next() * Math.PI * 2;
    direction.set(Math.cos(turn), flat ? (roll - 0.4) * 0.3 : 0, Math.sin(turn));
    direction.addScaledVector(normal, -direction.dot(normal)).normalize();
    position.set(x, height - (flat ? size * 0.05 : size * 0.04), z);
    const at = tone * (colors.length - 1);
    color
      .copy(colors[Math.floor(at)])
      .lerp(colors[Math.min(colors.length - 1, Math.floor(at) + 1)], at % 1)
      .multiplyScalar(0.8 + clump * 0.4);
    list.plant(position, size, normal, 1 - foot * 0.45, direction, roll, color);
  }
  return list;
}
