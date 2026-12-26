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
/** Length from which a crystal can hide a hall, in metres. */
const GREAT = 1.2;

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
  const { eye, step, ahead, clear, depth, fov, lit, flank, middle, arched, deep, trimmed } = CAVE_PLAN.view;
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
  const edge = Math.atan(Math.tan((fov / 2) * DEGREE) * WIDE);
  const light = lamps.reduce((sum, { power }) => sum + power, 0) || 1;
  let best: { readonly worth: number; readonly view: FormationView } | undefined;
  for (let z = plan.from + 1; z < plan.to - 1; z += step) {
    const x = plan.way(z);
    // It looks along the way, or straight through an archway to what lies behind.
    const aims = [
      ...[-1, 1].map((way) => ({ way, z: z + way * ahead, x: plan.way(z + way * ahead) })),
      ...plan.arches.map((arch) => ({ way: Math.sign(arch.z - z), z: arch.z, x: arch.x }))
    ].filter((aim) => aim.z >= plan.from && aim.z <= plan.to && Math.abs(aim.z - z) > 3 && Math.abs(aim.z - z) < depth);
    for (const { way, z: aim, x: toward } of aims) {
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
      const cut = great.reduce((most, { at, along, length }) => {
        const ends = [0.1, 1].map((share) => bearing([at[0] + along[0] * length * share, at[1] + along[1] * length * share, at[2] + along[2] * length * share]));
        const [root, tip] = ends.map(({ angle }) => Math.abs(angle));
        return Math.min(root, tip) < edge && Math.max(root, tip) > edge * 0.94 && Math.max(root, tip) < 1.6 ? Math.max(most, Math.min(1, length / Math.min(...ends.map(({ far }) => far)))) : most;
      }, 0);
      // Nor should a pillar stand in the middle of the picture.
      const parted = plan.pillars.reduce((most, pillar) => {
        const { far, angle } = bearing([pillar.x, y, pillar.z]);
        return far > depth ? most : Math.max(most, 1 - Math.abs(angle) / (wide * 0.2));
      }, 0);
      const framed = Math.min(2, plan.arches.filter((arch) => (arch.z - z) * way > 2.5 && (arch.z - z) * way < depth).length);
      const crowded = seen.reduce((sum, far) => sum + Math.max(0, clear - far) / clear, 0);
      const worth = (seen[(FEELERS.length - 1) / 2] / depth) * deep + (Math.min(beside[0], beside[1]) * 3 + beside[0] + beside[1]) * flank + framed * arched + shown * lit - crowded - hidden * 4 - parted * middle - cut * trimmed;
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
