import { LAB_CONFIG } from '../config/labConfig';
import { SPLAT_CONFIG, SPLAT_LOOKS, type SplatLook } from '../config/splatConfig';

/** A file of splats, known by its content; only its name travels in links. */
export interface SplatFileChoice {
  readonly name: string;
  readonly label: string;
}

export interface SplatControls {
  readonly detail: number;
  /** Added to how clear the material is. */
  readonly inner: number;
  readonly depth: number;
  readonly fileSize: number;
  readonly fileTurn: number;
  readonly fileTilt: number;
  readonly fileLift: number;
  readonly cropWide: number;
  readonly cropHigh: number;
  readonly cropDeep: number;
}

export interface SplatSettings extends SplatControls {
  readonly look: SplatLook;
  /** Splats to make, or 0 for what suits the device. */
  readonly count: number;
  readonly shine: boolean;
  /** Stands in the place of the scene. */
  readonly file: SplatFileChoice | null;
}

const FILE_NAME = /^splats-[0-9a-f]{20}$/;
const LONGEST_LABEL = 80;

export function normalizeSplats(raw: unknown): SplatSettings {
  const from = (typeof raw === 'object' && raw !== null ? raw : {}) as Partial<Record<keyof SplatSettings, unknown>>;
  const controls = Object.fromEntries(
    Object.entries(LAB_CONFIG.splats).map(([key, { min, max, default: usual }]) => {
      const value = from[key as keyof SplatControls];
      return [key, typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : usual];
    })
  ) as unknown as SplatControls;
  const file = from.file as Partial<SplatFileChoice> | null | undefined;
  const named = typeof file === 'object' && file !== null && typeof file.name === 'string' && FILE_NAME.test(file.name);
  return {
    ...controls,
    look: SPLAT_LOOKS.find((look) => look === from.look) ?? 'shader',
    count: SPLAT_CONFIG.counts.find((count) => count === from.count) ?? 0,
    shine: from.shine === true,
    file: named ? { name: file.name as string, label: String(file.label ?? '').slice(0, LONGEST_LABEL) } : null
  };
}
