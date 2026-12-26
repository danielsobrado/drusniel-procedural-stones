import * as THREE from 'three';
import { DRESSING_CONFIG } from '../config/dressingConfig';
import type { FormationView } from '../config/formationConfig';
import { StoneRandom } from '../world/stones/StoneRandom';
import type { CoverGround } from './GroundScatter';
import { SprigList } from './SprigMesh';

const SEED = 7219;
const DEGREE = Math.PI / 180;
const TRIES = 10;
const LEAN = 0.08;

export interface FrontSettings {
  /** Share of the configured amount. */
  readonly amount: number;
  /** The view that they frame. */
  readonly view: FormationView;
  /** Width of the picture beside its height; as wide as the rules are for when absent. */
  readonly aspect?: number;
}

/** Places on the ground by depth before the eye and by how far out they stand, 1 at the edge of a wide picture. */
function placer({ azimuth, elevation, distance, target, fov }: FormationView, aspect: number): (depth: number, out: number) => readonly [number, number] {
  const [sin, cos] = [Math.sin(azimuth * DEGREE), Math.cos(azimuth * DEGREE)];
  const back = distance * Math.cos(elevation * DEGREE);
  const [eyeX, eyeZ] = [target[0] + sin * back, target[2] + cos * back];
  const wide = Math.tan((fov / 2) * DEGREE) * aspect;
  return (depth, out) => {
    const ahead = depth * distance;
    const aside = out * wide * ahead;
    return [eyeX - sin * ahead + cos * aside, eyeZ - cos * ahead - sin * aside];
  };
}

/** Tall trees at the edges of a view and brushwood along its foot, so that a scene has a near, a middle and a far. */
export function scatterFront(ground: CoverGround, { amount, view, aspect: picture = DRESSING_CONFIG.front.aspect }: FrontSettings): { readonly trees: SprigList; readonly brush: SprigList } {
  const { trees: rules, scrub, clear } = DRESSING_CONFIG.front;
  const aspect = Math.min(picture, DRESSING_CONFIG.front.aspect);
  const place = placer(view, aspect);
  // Upright pictures are narrow for a tree, so that it stands farther out and shows one side.
  const narrow = (1 - aspect / DRESSING_CONFIG.front.aspect) * DRESSING_CONFIG.front.narrow;
  const random = StoneRandom.fromSeed(SEED);
  const [trees, brush] = [new SprigList(), new SprigList()];
  const [position, up, direction, color] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Color()];
  const plant = (list: SprigList, [x, z]: readonly [number, number], size: number, colors: readonly string[], room: number): boolean => {
    const height = ground.heightAt(x, z);
    if (ground.clearanceAt(x, z) < room || height < (ground.shoreAt ?? -Infinity)) {
      return false;
    }
    const turn = random.range(0, Math.PI * 2);
    up.set(random.signed(LEAN), 1, random.signed(LEAN)).normalize();
    direction.set(Math.cos(turn), 0, Math.sin(turn)).addScaledVector(up, -Math.cos(turn) * up.x - Math.sin(turn) * up.z).normalize();
    color.set(colors[random.integer(0, colors.length - 1)]);
    list.plant(position.set(x, height - size * 0.03, z), size, up, 1, direction, random.next(), color);
    return true;
  };
  for (const { side, depth, out, size } of rules.slice(0, Math.round(rules.length * amount))) {
    for (let attempt = 0; attempt < TRIES; attempt += 1) {
      // A spot that is taken moves outwards and on.
      const slack = attempt / TRIES;
      if (plant(trees, place(depth + slack * 0.12, side * (out + narrow + slack * 0.15)), size * random.range(0.9, 1.1), DRESSING_CONFIG.trees.colors, clear)) {
        break;
      }
    }
  }
  for (let index = 0; index < Math.round(scrub.count * amount * Math.max(0.5, aspect / DRESSING_CONFIG.front.aspect)); index += 1) {
    const side = random.chance(0.5) ? 1 : -1;
    const depth = random.range(...scrub.depth);
    plant(brush, place(depth, side * random.range(...scrub.out)), random.range(...scrub.size), scrub.colors, 0.2);
  }
  return { trees, brush };
}
