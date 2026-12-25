import { CARVE_KINDS, CARVING_CONFIG, type CarveKind, type CarveNumber } from '../../../config/carvingConfig';
import { LAB_CONFIG } from '../../../config/labConfig';

export type CarvePoint = readonly [number, number, number];

/** Something taken out of a formation. Lengths are in metres of the scene as authored, angles in degrees. */
export interface Carve extends Readonly<Record<CarveNumber, number>> {
  readonly kind: CarveKind;
  /** Where it meets the surface: the middle of a crack, the middle of the floor of everything else. */
  readonly at: CarvePoint;
  /** Direction into the rock, about the vertical axis from +z. */
  readonly yaw: number;
}

const NUMBERS = ['width', 'height', 'depth', 'turn'] as const;
/** Farthest place that is kept, in metres. */
const FARTHEST = 400;
const PRECISION = 1e3;

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const rounded = (value: number): number => Math.round(value * PRECISION) / PRECISION;

/** Coerce JSON into carvings; entries without a kind or a place are dropped. */
export function normalizeCarves(raw: unknown): Carve[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw
    .flatMap((entry): Carve[] => {
      const { kind, at, yaw, ...rest } = (typeof entry === 'object' && entry !== null ? entry : {}) as Record<string, unknown>;
      if (!CARVE_KINDS.includes(kind as CarveKind) || !Array.isArray(at) || at.length !== 3 || !at.every((value) => isNumber(value) && Math.abs(value) < FARTHEST)) {
        return [];
      }
      const { start } = CARVING_CONFIG.kinds[kind as CarveKind];
      const numbers = Object.fromEntries(
        NUMBERS.map((key) => {
          const { min, max } = LAB_CONFIG.carve[key];
          const given = rest[key];
          return [key, rounded(Math.min(max, Math.max(min, isNumber(given) ? given : start[key])))];
        })
      ) as Record<CarveNumber, number>;
      return [{ kind: kind as CarveKind, at: at.map(rounded) as unknown as CarvePoint, yaw: rounded(isNumber(yaw) ? ((yaw % 360) + 360) % 360 : 0), ...numbers }];
    })
    .slice(0, CARVING_CONFIG.most);
}

/** The usual carving of a kind at a place. */
export function carveAt(kind: CarveKind, at: CarvePoint, yaw: number, change: Partial<Record<CarveNumber, number>> = {}): Carve {
  return normalizeCarves([{ kind, at, yaw, ...change }])[0];
}

/** Carvings of a scene that is larger or smaller than authored. */
export function carvesAtSize(carves: readonly Carve[], size: number): Carve[] {
  return carves.map(({ at: [x, y, z], width, height, depth, ...rest }) => ({
    ...rest, at: [x * size, y * size, z * size], width: width * size, height: height * size, depth: depth * size
  }));
}
