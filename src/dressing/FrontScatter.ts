import * as THREE from 'three';
import { DRESSING_CONFIG } from '../config/dressingConfig';
import type { SprigShape } from '../config/dressingConfig';
import type { FormationView } from '../config/formationConfig';
import { StoneRandom } from '../world/stones/StoneRandom';
import { inTrack, type CoverGround } from './GroundScatter';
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
export function scatterFront(ground: CoverGround, { amount, view, aspect: picture = DRESSING_CONFIG.front.aspect }: FrontSettings): { readonly trees: SprigList; readonly brush: ReadonlyMap<SprigShape, SprigList> } {
  const { trees: rules, scrub, clear } = DRESSING_CONFIG.front;
  const aspect = Math.min(picture, DRESSING_CONFIG.front.aspect);
  const place = placer(view, aspect);
  // Upright pictures are narrow for a tree, so that it stands farther out and shows one side.
  const narrow = (1 - aspect / DRESSING_CONFIG.front.aspect) * DRESSING_CONFIG.front.narrow;
  const random = StoneRandom.fromSeed(SEED);
  const trees = new SprigList();
  const brush = new Map(scrub.shapes.map((shape) => [shape, new SprigList()]));
  const [position, up, direction, color] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Color()];
  const plant = (list: SprigList, [x, z]: readonly [number, number], size: number, colors: readonly string[], room: number): boolean => {
    const height = ground.heightAt(x, z);
    if (ground.clearanceAt(x, z) < room || inTrack(ground, x, z, size) || height < (ground.shoreAt ?? -Infinity)) {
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
  const share = amount * Math.max(0.5, aspect / DRESSING_CONFIG.front.aspect);
  const clumps = Math.max(1, Math.round(scrub.clumps * share));
  const hearts = Array.from({ length: clumps }, () => ({
    at: place(random.range(...scrub.depth), (random.chance(0.5) ? 1 : -1) * random.range(...scrub.out)), kind: random.integer(0, scrub.shapes.length - 1), rank: random.range(0.45, 1)
  }));
  for (let index = 0; index < Math.round(scrub.count * share); index += 1) {
    // Each clump is mostly of one kind, tallest in its middle and ragged at its rim.
    const { at: [x, z], kind, rank } = hearts[index % clumps];
    const [turn, out] = [random.range(0, Math.PI * 2), random.next()];
    const far = out * scrub.around * rank;
    const shape = scrub.shapes[random.chance(0.75) ? kind : random.integer(0, scrub.shapes.length - 1)];
    const size = scrub.size[0] + (scrub.size[1] - scrub.size[0]) * rank * (1 - out * 0.75) * random.range(0.6, 1);
    plant(brush.get(shape)!, [x + Math.cos(turn) * far, z + Math.sin(turn) * far], size, scrub.colors, 0.2);
  }
  return { trees, brush };
}
