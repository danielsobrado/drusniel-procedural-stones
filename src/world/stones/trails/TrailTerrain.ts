import { SETTLEMENT_CONFIG } from '../../../config/settlementConfig';
import type { Bounds } from '../formation/FormationField';

/** Rock that trails are planned on. */
export interface TrailRock {
  /** Signed distance to rock in metres, negative inside. */
  readonly distance: (x: number, y: number, z: number) => number;
  /** Box around the rock that trails may climb. */
  readonly bounds: Bounds;
}

const LEAST_FALL = 0.15;
const FALL_SHARE = 0.75;
const DIAGONAL = Math.SQRT2;

/** Heights on a square map. */
export class HeightMap {
  public readonly values: Float32Array;

  public constructor(
    public readonly minX: number,
    public readonly minZ: number,
    public readonly pitch: number,
    public readonly columns: number,
    public readonly rows: number,
    values?: Float32Array
  ) {
    this.values = values ?? new Float32Array(columns * rows);
  }

  public withValues(values: Float32Array): HeightMap {
    return new HeightMap(this.minX, this.minZ, this.pitch, this.columns, this.rows, values);
  }

  /** Height between the points of the map; its rim runs on outside. */
  public at(x: number, z: number): number {
    const { columns, rows, pitch, values } = this;
    const u = Math.min(columns - 1.001, Math.max(0, (x - this.minX) / pitch));
    const v = Math.min(rows - 1.001, Math.max(0, (z - this.minZ) / pitch));
    const [column, row] = [Math.floor(u), Math.floor(v)];
    const [s, t] = [u - column, v - row];
    const at = column + row * columns;
    return (
      (values[at] * (1 - s) + values[at + 1] * s) * (1 - t) +
      (values[at + columns] * (1 - s) + values[at + columns + 1] * s) * t
    );
  }
}

/** Height of the highest rock over every point of a map that reaches `margin` past the rock, or 0. */
export function measureTerrain({ distance, bounds: { min, max } }: TrailRock, margin: number): HeightMap {
  const { pitch: finest, mostCells } = SETTLEMENT_CONFIG.trail.map;
  const [wide, deep] = [max[0] - min[0] + margin * 2, max[2] - min[2] + margin * 2];
  const pitch = Math.max(finest, Math.max(wide, deep) / mostCells);
  const map = new HeightMap(min[0] - margin, min[2] - margin, pitch, Math.ceil(wide / pitch) + 1, Math.ceil(deep / pitch) + 1);
  for (let row = 0; row < map.rows; row += 1) {
    for (let column = 0; column < map.columns; column += 1) {
      const [x, z] = [map.minX + column * pitch, map.minZ + row * pitch];
      let y = x < min[0] || x > max[0] || z < min[2] || z > max[2] ? 0 : max[1];
      while (y > 0) {
        const away = distance(x, y, z);
        if (away <= 0) {
          break;
        }
        y -= Math.max(LEAST_FALL, away * FALL_SHARE);
      }
      map.values[column + row * map.columns] = Math.max(0, y);
    }
  }
  return map;
}

/** Lower (sign 1) or raise (sign -1) heights until none is steeper than `slope` metres per metre. */
function eased(map: HeightMap, slope: number, sign: 1 | -1): Float32Array {
  const { columns, rows, pitch } = map;
  const values = map.values.map((value) => value * sign);
  const sweep = (from: number, to: number, step: 1 | -1): void => {
    for (let row = from; row !== to; row += step) {
      for (let index = 0; index < columns; index += 1) {
        const column = step === 1 ? index : columns - 1 - index;
        const at = column + row * columns;
        for (const [side, back] of [[-1, 0], [-1, -1], [0, -1], [1, -1]] as const) {
          const [c, r] = [column + side * step, row + back * step];
          if (c >= 0 && c < columns && r >= 0 && r < rows) {
            values[at] = Math.min(values[at], values[c + r * columns] + slope * pitch * (side !== 0 && back !== 0 ? DIAGONAL : 1));
          }
        }
      }
    }
  };
  for (let round = 0; round < 2; round += 1) {
    sweep(0, rows, 1);
    sweep(rows - 1, -1, -1);
  }
  return values.map((value) => value * sign);
}

/** The terrain as feet could cross it: cliffs partly cut back, partly built up into slopes. */
export function walkedTerrain(rock: HeightMap): HeightMap {
  const { slope, fill, smooth } = SETTLEMENT_CONFIG.trail.terrain;
  const steepest = Math.tan((slope * Math.PI) / 180);
  const [low, high] = [eased(rock, steepest, 1), eased(rock, steepest, -1)];
  let values = low.map((value, at) => value + (high[at] - value) * fill);
  const { columns, rows } = rock;
  for (let round = 0; round < smooth; round += 1) {
    const before = values;
    values = before.map((value, at) => {
      const [column, row] = [at % columns, Math.floor(at / columns)];
      if (column === 0 || row === 0 || column === columns - 1 || row === rows - 1) {
        return value;
      }
      return (value * 4 + (before[at - 1] + before[at + 1] + before[at - columns] + before[at + columns])) / 8;
    });
  }
  return rock.withValues(values);
}
