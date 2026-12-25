import { CARVING_CONFIG } from '../../../config/carvingConfig';
import { fieldNoise } from '../formation/FieldNoise';
import type { SolidField } from '../formation/DualContour';
import type { Carve } from './Carve';

const DEGREE = Math.PI / 180;
const FAR = 1e3;
/** Distances grow no faster than this per metre in spite of ragged walls. */
const TAME = 0.85;
const SEED = 5417;

/** Signed distance to one carved space in metres, negative inside. */
type Space = (x: number, y: number, z: number) => number;

interface Hollow {
  readonly space: Space;
  /** A ball round everything it can touch. */
  readonly centre: readonly [number, number, number];
  readonly radius: number;
}

function roundMax(a: number, b: number, radius: number): number {
  const overlap = radius - Math.abs(a - b);
  const larger = Math.max(a, b);
  return overlap <= 0 ? larger : larger + (overlap * overlap) / (4 * radius);
}

/** Space of a carving in its own frame: `across` the face, `up`, and `into` the rock. */
function profileOf({ kind, width, height, depth }: Carve, uneven: Space, zigzag: Space): Space {
  const { lead, round, fall } = CARVING_CONFIG;
  const half = width / 2;
  switch (kind) {
    case 'crack':
      return (across, up, into) => {
        const along = Math.min(1, Math.abs(up) / (height / 2));
        const inner = Math.min(1, Math.max(0, into) / depth);
        const open = half * (1 - inner) * Math.sqrt(1 - along * along);
        return Math.max(Math.abs(across - zigzag(up, into, 0)) - open - uneven(across, up, into) * open, into - depth, Math.abs(up) - height / 2, -lead - into);
      };
    case 'opening': {
      const top = Math.min(half, height);
      const squeeze = top / half;
      return (across, up, into) => {
        // An arch on upright walls, closed by a dome at the far end.
        const beyond = Math.max(0, into - (depth - top));
        const over = Math.max(0, up - (height - top));
        const walls = Math.hypot(across * squeeze, over, beyond) - top + uneven(across, up, into);
        return Math.max(roundMax(walls, -up - Math.max(0, -into) * fall, round), -lead - into);
      };
    }
    case 'ledge':
      return (across, up, into) => {
        const wall = into - depth + Math.max(0, up) * 0.12 + uneven(across, up, into);
        const ends = Math.abs(across) - half + uneven(across + 40, up, into);
        const roof = up - height + uneven(across, up + 40, into);
        return Math.max(roundMax(roundMax(wall, ends, round), roof, round), -up - into * fall, -lead * 2 - into);
      };
    case 'plateau':
      return (across, up, into) => {
        const away = Math.hypot(across, into);
        return Math.max(away - half + uneven(across, up, into), -up - away * fall, up - height);
      };
  }
}

function hollowOf(carve: Carve): Hollow {
  const { kind, at: [x0, y0, z0], yaw, turn, width, height, depth } = carve;
  const { walls: { ragged, limits, periods, zigzag }, lead } = CARVING_CONFIG;
  const [sin, cos] = [Math.sin(yaw * DEGREE), Math.cos(yaw * DEGREE)];
  const [lean, stand] = [Math.sin(turn * DEGREE), Math.cos(turn * DEGREE)];
  const [least, most] = limits;
  const rough = Math.min(most, Math.max(least, Math.min(width, height) * ragged));
  const [coarse, fine] = periods;
  const uneven: Space = (a, b, c) =>
    ((fieldNoise(a / coarse, b / coarse, c / coarse, SEED) - 0.5) * 1.4 + (fieldNoise(a / fine, b / fine, c / fine, SEED + 1) - 0.5) * 0.6) * rough * 2;
  const sway: Space = (up, into) =>
    (fieldNoise(up / 1.9, into / 2.4, 0.5, SEED + 2) - 0.5) * 2 * zigzag + (fieldNoise(up / 0.7, into / 0.9, 0.5, SEED + 3) - 0.5) * 0.5 * zigzag;
  const profile = profileOf(carve, uneven, sway);
  const reach = { crack: [height / 2, depth + lead, width / 2 + zigzag * 2], opening: [height, depth + lead, width / 2], ledge: [height, depth + lead * 2, width / 2], plateau: [height, width / 2, width / 2] }[kind];
  return {
    centre: [x0, y0, z0],
    radius: Math.hypot(...reach) + most * 2,
    space: (x, y, z) => {
      const [dx, dy, dz] = [x - x0, y - y0, z - z0];
      const across = dx * cos - dz * sin;
      const into = dx * sin + dz * cos;
      return profile(across * stand - dy * lean, across * lean + dy * stand, into) * TAME;
    }
  };
}

/** Everything that is carved out of a formation, as one space. */
export class CarveField {
  private readonly hollows: readonly Hollow[];

  public constructor(carves: readonly Carve[]) {
    this.hollows = carves.map(hollowOf);
  }

  /** Signed distance to the carved space, negative inside. */
  public open(x: number, y: number, z: number): number {
    let nearest = FAR;
    for (const { centre: [cx, cy, cz], radius, space } of this.hollows) {
      const outside = Math.hypot(x - cx, y - cy, z - cz) - radius;
      if (outside < nearest) {
        nearest = Math.min(nearest, outside > 1 ? outside : space(x, y, z));
      }
    }
    return nearest;
  }

  /** A body with the space taken out of it. */
  public cut<Part>(field: SolidField<Part>): SolidField<Part> {
    const { bounds: { min, max } } = field;
    const touched = this.hollows.some(({ centre, radius }) => centre.every((value, axis) => value + radius > min[axis] && value - radius < max[axis]));
    return touched
      ? {
          parts: field.parts,
          bounds: field.bounds,
          slack: field.slack,
          proud: field.proud,
          exact: true,
          boxOf: (part, margin) => field.boxOf(part, margin),
          shape: (x, y, z, parts) => Math.max(field.shape(x, y, z, parts), -this.open(x, y, z)),
          surface: (x, y, z, parts) => Math.max(field.surface(x, y, z, parts), -this.open(x, y, z))
        }
      : field;
  }
}
