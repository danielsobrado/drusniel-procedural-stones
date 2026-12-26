import type { FormationView } from '../../config/formationConfig';
import { CAVE_PLAN } from '../../config/caveConfig';
import type { Crystal, CrystalLamp, CrystalRoot } from './CaveCrystals';
import type { CaveShape } from './CaveShape';

const DEGREE = Math.PI / 180;
/** Rays that look for walls close by, as shares of half the field of view. */
const FEELERS = [-0.95, -0.7, -0.45, -0.22, 0, 0.22, 0.45, 0.7, 0.95] as const;
const RAY_STEP = 0.3;
/** Share of a wide view that an upright picture shows. */
const UPRIGHT = 0.52;
/** Width of a usual screen beside its height. */
const WIDE = 1.78;
/** Width of an upright phone picture beside its height, and what a crystal cut off there counts beside one cut off in a wide picture. */
const TALL = 0.75;
const TALL_COUNTS = 0.6;
/** Length from which a crystal can hide a hall, in metres. */
const GREAT = 1.2;

type Place = readonly [number, number, number];
interface Eye { readonly at: Place; readonly turn: number; readonly half: number }

/** Whether a picture of this width, beside its height, shows a place. */
function shows({ at, turn, half }: Eye, aspect: number, place: Place): boolean {
  const [dx, dy, dz] = [place[0] - at[0], place[1] - at[1], place[2] - at[2]];
  const ahead = dx * Math.sin(turn) + dz * Math.cos(turn);
  const aside = dx * Math.cos(turn) - dz * Math.sin(turn);
  return ahead > 0.2 && Math.abs(aside) < half * aspect * ahead && Math.abs(dy) < half * ahead;
}

const partOf = ({ at, along, length }: Crystal, share: number): Place => [at[0] + along[0] * length * share, at[1] + along[1] * length * share, at[2] + along[2] * length * share];

/** Whether a crystal reaches into a picture that its foot lies outside of. */
const rootless = (eye: Eye, aspect: number, crystal: Crystal): boolean =>
  !shows(eye, aspect, partOf(crystal, 0.15)) && [0.5, 0.75, 1].some((share) => shows(eye, aspect, partOf(crystal, share)));

/** Crystals without those near the eye that reach into the first view from outside, as they would seem to float. */
export function trimmed(crystals: readonly Crystal[], { azimuth, distance, target, fov }: FormationView): Crystal[] {
  const { least, near } = CAVE_PLAN.trim;
  const turn = (azimuth - 180) * DEGREE;
  const at: Place = [target[0] - Math.sin(turn) * distance, target[1], target[2] - Math.cos(turn) * distance];
  const eye = { at, turn, half: Math.tan((fov / 2) * DEGREE) };
  return crystals.filter((crystal) => crystal.lamp !== undefined || crystal.length < least
    || Math.hypot(...crystal.at.map((value, axis) => value - at[axis])) > near || !rootless(eye, WIDE, crystal));
}

/**
 * The view that shows a cave best. From every step along the way it looks on in both directions and
 * counts what makes a picture: depth in the middle, great crystals on both sides of it, an archway
 * for a frame, lamps that light the halls ahead, and no wall right before the eye.
 */
export function bestView(cave: CaveShape, ground: (x: number, z: number) => number, crystals: readonly Crystal[], roots: readonly CrystalRoot[], lamps: readonly CrystalLamp[]): FormationView | undefined {
  const { plan } = cave;
  if (plan === undefined) {
    return undefined;
  }
  const { eye, step, ahead, clear, depth, fov, lit, flank, middle, arched, deep, trimmed: whole, nested, hides } = CAVE_PLAN.view;
  const strike = (x: number, y: number, z: number, dx: number, dy: number, dz: number, reach: number): number => {
    let far = 0;
    while (far < reach) {
      const room = cave.plain(x + dx * far, y + dy * far, z + dz * far);
      if (room < 0.05) {
        return far;
      }
      far += Math.max(RAY_STEP * 0.5, room * 0.8);
    }
    return reach;
  };
  const wide = fov * DEGREE * 0.75;
  const great = crystals.filter(({ length }) => length > GREAT);
  const half = Math.tan((fov / 2) * DEGREE);
  const light = lamps.reduce((sum, { power }) => sum + power, 0) || 1;
  let best: { readonly worth: number; readonly view: FormationView } | undefined;
  for (let z = plan.from + 1; z < plan.to - 1; z += step) {
    const x = plan.way(z);
    // It looks along the way, or straight through an archway to what lies behind.
    const aims = [
      ...[-1, 1].map((way) => ({ z: z + way * ahead, x: plan.way(z + way * ahead) })),
      ...plan.arches.map((arch) => ({ z: arch.z, x: arch.x }))
    ].filter((aim) => aim.z >= plan.from && aim.z <= plan.to && Math.abs(aim.z - z) > 3 && Math.abs(aim.z - z) < depth);
    for (const { z: aim, x: toward } of aims) {
      const y = ground(x, z) + eye;
      const turn = Math.atan2(toward - x, aim - z);
      const seen = FEELERS.map((share) => {
        const angle = turn + share * wide * 0.8;
        return strike(x, y, z, Math.sin(angle), 0.04, Math.cos(angle), depth);
      });
      const bearing = (at: readonly [number, number, number]): { readonly far: number; readonly angle: number } => {
        const off = Math.atan2(at[0] - x, at[2] - z) - turn;
        return { far: Math.hypot(at[0] - x, at[1] - y, at[2] - z), angle: off - Math.round(off / (2 * Math.PI)) * 2 * Math.PI };
      };
      /** Distance and angle of a place that the eye sees, 0 far where it does not. */
      const sight = (at: readonly [number, number, number]): { readonly far: number; readonly angle: number } => {
        const [dx, dy, dz] = [at[0] - x, at[1] - y, at[2] - z];
        const { far, angle } = bearing(at);
        const open = far > 1.5 && Math.abs(angle) < wide && Math.abs(dy / far) < 0.55 && strike(x, y, z, dx / far, dy / far, dz / far, far) > far - 1;
        return { far: open ? far : 0, angle };
      };
      const beside = [0, 0];
      for (const { at, main } of roots) {
        const { far, angle } = sight(at);
        if (far > 0) {
          beside[angle > 0 ? 1 : 0] += Math.min(0.7, main / far) * (Math.abs(angle) < wide * 0.2 ? 0.4 : Math.abs(angle) < wide * UPRIGHT ? 1.4 : 0.6);
        }
      }
      const shown = lamps.reduce((sum, { at, power }) => sum + (sight(at).far > 0 ? power : 0), 0) / light;
      // A great crystal right before the eye hides what lies behind it.
      const hidden = great.reduce((most, { at, along, length }) => Math.max(most, ...[0.4, 0.7, 1].map((share) => {
        const [dx, dy, dz] = [at[0] + along[0] * length * share - x, at[1] + along[1] * length * share - y, at[2] + along[2] * length * share - z];
        const ahead = dx * Math.sin(turn) + dz * Math.cos(turn);
        return ahead > 0 ? 1 - Math.hypot(dx, dy, dz) / clear : 0;
      })), 0);
      // One that the edge of the picture cuts through has no root to be seen.
      const looker: Eye = { at: [x, y, z], turn, half };
      const cut = great.reduce((most, crystal) => {
        const size = Math.min(1, crystal.length / bearing(partOf(crystal, 0.5)).far);
        return Math.max(most, rootless(looker, WIDE, crystal) ? size : rootless(looker, TALL, crystal) ? size * TALL_COUNTS : 0);
      }, 0);
      // Nor should a pillar stand in the middle of the picture.
      const parted = plan.pillars.reduce((most, pillar) => {
        const { far, angle } = bearing([pillar.x, y, pillar.z]);
        return far > depth ? most : Math.max(most, 1 - Math.abs(angle) / (wide * 0.2));
      }, 0);
      // Archways count where the eye sees through them, and more so one behind the other.
      const seenThrough = plan.arches.filter((arch) => {
        const { far, angle } = sight([arch.x, y, arch.z]);
        return far > 2.5 && far < depth && Math.abs(angle) < wide * UPRIGHT;
      }).length;
      const framed = seenThrough + Math.max(0, seenThrough - 1) * nested;
      // A pillar before a great crystal takes the best of it away.
      const veiled = roots.reduce((sum, { at, main }) => {
        const root = bearing(at);
        return Math.abs(root.angle) > wide || plan.pillars.every((pillar) => {
          const { far, angle } = bearing([pillar.x, y, pillar.z]);
          return far > root.far || Math.abs(angle - root.angle) > (pillar.radius * 2 + main * 0.4) / far;
        }) ? sum : sum + Math.min(0.7, main / root.far);
      }, 0);
      const crowded = seen.reduce((sum, far) => sum + Math.max(0, clear - far) / clear, 0);
      const worth = (seen[(FEELERS.length - 1) / 2] / depth) * deep + (Math.min(beside[0], beside[1]) * 3 + beside[0] + beside[1]) * flank + framed * arched + shown * lit - crowded - hidden * 4 - parted * middle - cut * whole - veiled * hides;
      if (best === undefined || worth > best.worth) {
        const back = turn / DEGREE + 180;
        best = {
          worth,
          view: { azimuth: back, elevation: -2, distance: ahead, target: [x + Math.sin(turn) * ahead, y + ahead * Math.sin(2 * DEGREE), z + Math.cos(turn) * ahead], fov }
        };
      }
    }
  }
  return best?.view;
}
