import type { FormationView } from '../config/formationConfig';
import { SETTLEMENT_CONFIG } from '../config/settlementConfig';
import type { TrailPlan } from '../world/stones/trails/TrailPlan';

const DEGREE = Math.PI / 180;

/**
 * The view that shows homes at the foot of a rock best: from the front, with as many as fit side by
 * side, turned so that windows look at the eye, and the way in running up to the picture.
 */
export function homeView({ sites, trails }: TrailPlan, height: number): FormationView | undefined {
  const { fov, turns, step, nearest, farthest, fill, low, rise } = SETTLEMENT_CONFIG.view;
  const homes = sites.filter(({ y }) => y < low);
  if (homes.length === 0) {
    return undefined;
  }
  const half = Math.tan((fov / 2) * DEGREE);
  let best: { readonly worth: number; readonly view: FormationView } | undefined;
  for (let turn = -turns; turn <= turns; turn += step) {
    const [sin, cos] = [Math.sin(turn * DEGREE), Math.cos(turn * DEGREE)];
    // Homes by how far they stand to the right, and how near they come to the eye.
    const seen = homes.map(({ x, z, radius, yaw }) => ({ aside: x * cos - z * sin, near: x * sin + z * cos, radius, x, z, facing: Math.cos(yaw - turn * DEGREE) }))
      .sort((a, b) => b.near - a.near);
    const clear = seen.filter((home, index) => home.near > 0 && seen.slice(0, index).every((other) => Math.abs(other.aside - home.aside) > (other.radius + home.radius) * 0.75));
    // Only homes that fit side by side from close enough are shown; the others lie outside of the picture.
    const widest = 2 * half * farthest * fill;
    for (const first of clear) {
      const shown = clear.filter(({ aside, radius }) => aside >= first.aside && aside + radius - (first.aside - first.radius) <= widest);
      const sides = shown.flatMap(({ aside, radius }) => [aside - radius, aside + radius]);
      const [left, right] = [Math.min(...sides), Math.max(...sides)];
      const front = Math.max(...shown.map(({ near, radius }) => near + radius));
      const back = Math.min(farthest, Math.max(nearest, (right - left) / (2 * half * fill), (height * rise) / half));
      const starts = trails.filter(({ points }) => {
        const [first] = points;
        const aside = first.x * cos - first.z * sin;
        return first.x * sin + first.z * cos > 0 && Math.abs(aside - (left + right) / 2) < back * half * 1.4;
      }).length;
      const worth = shown.length + shown.reduce((sum, { facing }) => sum + 0.5 * facing, 0) + Math.min(1, starts) * 0.6 - Math.abs(turn) / 90 - (back - nearest) * 0.02;
      if (best === undefined || worth > best.worth) {
        // Homes keep to one side, so that the rock behind has the other.
        const middle = (left + right) / 2 + (right - left) * 0.12;
        const deep = front * 0.6;
        const y = Math.max(3, back * half * 0.42);
        best = { worth, view: { azimuth: turn, elevation: 1.5, distance: back + front - deep, target: [middle * cos + deep * sin, y, -middle * sin + deep * cos], fov } };
      }
    }
  }
  return best?.view;
}
