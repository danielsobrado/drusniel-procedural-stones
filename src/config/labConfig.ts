import type { CarveNumber } from './carvingConfig';
import labConfigData from './lab.generated.json';

export interface ControlRange {
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly default: number;
}

export interface LabConfig {
  readonly app: {
    readonly name: string;
    readonly autosaveKey: string;
    readonly autosaveDelayMs: number;
    readonly historyLimit: number;
  };
  readonly stone: Record<string, ControlRange>;
  readonly stages: Record<string, Record<string, ControlRange>>;
  readonly cluster: Record<string, ControlRange>;
  readonly scene: Record<string, ControlRange>;
  readonly levels: Record<string, ControlRange>;
  readonly formation: Record<string, ControlRange>;
  readonly cave: Record<string, ControlRange>;
  readonly paths: Record<string, ControlRange>;
  readonly carve: Record<CarveNumber, ControlRange>;
  readonly material: Record<string, ControlRange>;
  readonly pieces: Record<string, ControlRange>;
  readonly field: Record<string, ControlRange>;
  readonly floor: Record<string, ControlRange>;
  readonly snow: Record<string, ControlRange>;
  readonly light: Record<string, ControlRange>;
  readonly weather: Record<string, ControlRange>;
  readonly post: Record<string, ControlRange>;
  readonly sculpt: Record<string, ControlRange>;
  readonly walk: Record<string, ControlRange>;
  readonly splats: Record<string, ControlRange>;
}

function asRange(value: unknown, path: string): ControlRange {
  if (typeof value !== 'object' || value === null) {
    throw new Error(`Invalid control range at ${path}.`);
  }
  const record = value as Record<string, unknown>;
  for (const key of ['min', 'max', 'step', 'default']) {
    if (typeof record[key] !== 'number') {
      throw new Error(`Missing numeric "${key}" in control range at ${path}.`);
    }
  }
  return {
    min: record.min as number,
    max: record.max as number,
    step: record.step as number,
    default: record.default as number
  };
}

function asRangeMap(value: unknown, path: string): Record<string, ControlRange> {
  if (typeof value !== 'object' || value === null) {
    throw new Error(`Invalid range table at ${path}.`);
  }
  const result: Record<string, ControlRange> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    result[key] = asRange(entry, `${path}.${key}`);
  }
  return result;
}

function parseLabConfig(source: unknown): LabConfig {
  if (typeof source !== 'object' || source === null) {
    throw new Error('Invalid generated Lab configuration.');
  }
  const raw = source as Record<string, unknown>;
  const app = raw.app as Record<string, unknown>;
  const stages = raw.stages as Record<string, unknown>;
  const stageRanges: Record<string, Record<string, ControlRange>> = {};
  for (const [kind, params] of Object.entries(stages)) {
    stageRanges[kind] = asRangeMap(params, `stages.${kind}`);
  }
  return {
    app: {
      name: String(app.name),
      autosaveKey: String(app.autosaveKey),
      autosaveDelayMs: Number(app.autosaveDelayMs),
      historyLimit: Number(app.historyLimit)
    },
    stone: asRangeMap(raw.stone, 'stone'),
    stages: stageRanges,
    cluster: asRangeMap(raw.cluster, 'cluster'),
    scene: asRangeMap(raw.scene, 'scene'),
    levels: asRangeMap(raw.levels, 'levels'),
    formation: asRangeMap(raw.formation, 'formation'),
    cave: asRangeMap(raw.cave, 'cave'),
    paths: asRangeMap(raw.paths, 'paths'),
    carve: asRangeMap(raw.carve, 'carve') as Record<CarveNumber, ControlRange>,
    material: asRangeMap(raw.material, 'material'),
    pieces: asRangeMap(raw.pieces, 'pieces'),
    field: asRangeMap(raw.field, 'field'),
    floor: asRangeMap(raw.floor, 'floor'),
    snow: asRangeMap(raw.snow, 'snow'),
    light: asRangeMap(raw.light, 'light'),
    weather: asRangeMap(raw.weather, 'weather'),
    post: asRangeMap(raw.post, 'post'),
    sculpt: asRangeMap(raw.sculpt, 'sculpt'),
    walk: asRangeMap(raw.walk, 'walk'),
    splats: asRangeMap(raw.splats, 'splats')
  };
}

export const LAB_CONFIG: LabConfig = parseLabConfig(labConfigData);
