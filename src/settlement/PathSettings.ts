import { LAB_CONFIG } from '../config/labConfig';
import {
  HOME_STYLES,
  SETTLEMENT_CONFIG,
  TRAIL_SURFACES,
  type HomeStyle,
  type TrailSurface
} from '../config/settlementConfig';

/** Left to the ground of the scene. */
export const FROM_SCENE = 'auto' as const;

/** Trails up a formation and the homes beside them. Lengths are in metres. */
export interface PathNumbers {
  /** Number of trails; 0 leaves the formation as it is. */
  readonly count: number;
  readonly width: number;
  /** Steepest stretch, in degrees. */
  readonly grade: number;
  readonly winding: number;
  readonly wear: number;
  /** Height the viewpoint aims for, as a share of the formation's. */
  readonly climb: number;
  readonly rests: number;
  readonly homes: number;
  readonly homeSize: number;
  readonly lights: number;
  readonly villagers: number;
  /** Snow piled on roofs, against walls and over trodden ground. */
  readonly snowed: number;
  /** How far the snow on roofs has broken up and slid, with icicles below it. */
  readonly thaw: number;
  /** How far sun and frost have turned the timber silver. */
  readonly aged: number;
}

export interface PathSettings extends PathNumbers {
  readonly surface: TrailSurface | typeof FROM_SCENE;
  readonly style: HomeStyle | typeof FROM_SCENE;
}

/** Settings with everything decided. */
export interface PathPlan extends PathNumbers {
  readonly surface: TrailSurface;
  readonly style: HomeStyle;
}

const WHOLE: ReadonlySet<string> = new Set(['count', 'rests', 'homes', 'villagers']);

/** Coerce JSON into valid settings; anything missing takes its default, which leaves trails out. */
export function normalizePaths(raw: unknown): PathSettings {
  const source = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const numbers = Object.fromEntries(
    Object.entries(LAB_CONFIG.paths).map(([key, { min, max, default: usual }]) => {
      const given = source[key];
      const value = Math.min(max, Math.max(min, typeof given === 'number' && Number.isFinite(given) ? given : usual));
      return [key, WHOLE.has(key) ? Math.round(value) : value];
    })
  ) as unknown as PathNumbers;
  const oneOf = <T extends string>(value: unknown, options: readonly T[]): T | typeof FROM_SCENE =>
    options.includes(value as T) ? (value as T) : FROM_SCENE;
  return { ...numbers, surface: oneOf(source.surface, TRAIL_SURFACES), style: oneOf(source.style, HOME_STYLES) };
}

/** Decide what is left to the scene, or nothing when there are no trails. */
export function pathPlan(paths: PathSettings, ground: string): PathPlan | undefined {
  if (paths.count === 0) {
    return undefined;
  }
  const { snow, desert } = SETTLEMENT_CONFIG.scenes;
  const scene: HomeStyle = snow.includes(ground) ? 'snow' : desert.includes(ground) ? 'desert' : 'valley';
  const surfaces: Readonly<Record<HomeStyle, TrailSurface>> = { snow: 'snow', desert: 'sand', valley: 'soil' };
  return {
    ...paths,
    surface: paths.surface === FROM_SCENE ? surfaces[scene] : paths.surface,
    style: paths.style === FROM_SCENE ? scene : paths.style
  };
}
