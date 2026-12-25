import { stoneNoise } from './StoneMossField';

/**
 * Sheet joints of old granite, as one formula written twice: the mesh steps
 * along them and the shader draws them, so both agree on every crack. Each
 * joint wanders on its own, so spacing varies, joints meet and part, and each
 * dies out along its way.
 */
export interface StoneSheeting {
  /** Mean distance between joints in metres. */
  readonly thickness: number;
  /** How far a joint strays from its level, in thicknesses. */
  readonly wander: number;
  /** Drop of the joints towards the flanks per squared metre from the centre. */
  readonly sag: number;
  readonly centre: readonly [number, number];
  readonly tilt: readonly [number, number];
  /** Share of each joint that has opened. */
  readonly open: number;
}

export interface SheetSample {
  /** How far the sheet is worn back below the joint above it, 0 to about 1. */
  recess: number;
  /** Distance below the nearest open joint, in thicknesses. */
  below: number;
  /** How open that joint is. */
  open: number;
}

const BROAD = { period: 4.7, drop: 2.1 } as const;
const STRAY = { period: 2.3, step: 7.31 } as const;
const PRESENCE = { period: 2.9, step: 3.17, shift: 19, soft: 0.16, reach: 1.16, span: 1.32 } as const;
const LIP = { period: 1.7, step: 5.71, shift: 41 } as const;
const SAG_LIMIT = 60;
/** Rounded edge above a joint, in thicknesses; wide enough for a mesh to follow without steps. */
const EDGE = 0.42;

/** The numbers of the formula, for shading languages other than GLSL. */
export const SHEET_FIELD = { broad: BROAD, stray: STRAY, presence: PRESENCE, lip: LIP, sagLimit: SAG_LIMIT, edge: EDGE } as const;

function smoothstep(from: number, to: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

function sheetLevel(x: number, y: number, z: number, sheets: StoneSheeting): number {
  const [dx, dz] = [x - sheets.centre[0], z - sheets.centre[1]];
  return (
    (y +
      sheets.sag * Math.min(SAG_LIMIT, dx * dx + dz * dz) +
      x * sheets.tilt[0] +
      z * sheets.tilt[1] +
      (stoneNoise(x / BROAD.period, y / BROAD.period, z / BROAD.period) - 0.5) * BROAD.drop) /
    sheets.thickness
  );
}

export function sampleSheets(
  x: number,
  y: number,
  z: number,
  sheets: StoneSheeting,
  out: SheetSample
): void {
  const phase = sheetLevel(x, y, z, sheets);
  const base = Math.floor(phase);
  out.recess = 0;
  out.below = 9;
  out.open = 0;
  for (let index = base; index <= base + 2; index += 1) {
    const joint =
      index +
      (stoneNoise(x / STRAY.period, index * STRAY.step, z / STRAY.period) - 0.5) * 2 * sheets.wander;
    const below = joint - phase;
    if (below < -EDGE || below > 1.4) {
      continue;
    }
    const open = smoothstep(
      PRESENCE.reach - sheets.open * PRESENCE.span - PRESENCE.soft,
      PRESENCE.reach - sheets.open * PRESENCE.span + PRESENCE.soft,
      stoneNoise(x / PRESENCE.period + PRESENCE.shift, index * PRESENCE.step, z / PRESENCE.period)
    );
    if (open === 0) {
      continue;
    }
    const lip = stoneNoise(x / LIP.period, index * LIP.step + LIP.shift, z / LIP.period);
    const fall = below < 0 ? smoothstep(-EDGE, 0, below) : Math.max(0, 1 - below / 1.1);
    out.recess = Math.max(out.recess, open * (0.25 + lip) * fall * fall);
    if (open > 0.15 && below >= 0 && below < out.below) {
      out.below = below;
      out.open = open;
    }
  }
}

const float = (value: number): string => value.toFixed(5);

/** Expects uStoneSheets, uStoneSheetPlace and stoneNoise3. Returns recess, distance below, openness and distance to the nearest line. */
export const STONE_SHEETS_COMMON = `
/** Thickness, wander, sag and open share. */
uniform vec4 uStoneSheets;
/** Centre and tilt. */
uniform vec4 uStoneSheetPlace;

vec4 stoneSheets(vec3 p, vec4 form) {
  vec2 away = p.xz - uStoneSheetPlace.xy;
  float phase = (p.y + form.z * min(${float(SAG_LIMIT)}, dot(away, away)) +
    dot(p.xz, uStoneSheetPlace.zw) +
    (stoneNoise3(p / ${float(BROAD.period)}) - 0.5) * ${float(BROAD.drop)}) / form.x;
  float base = floor(phase);
  vec4 result = vec4(0.0, 9.0, 0.0, 9.0);
  for (int step = 0; step < 3; step += 1) {
    float index = base + float(step);
    float below = index - phase + (stoneNoise3(vec3(
      p.x / ${float(STRAY.period)}, index * ${float(STRAY.step)}, p.z / ${float(STRAY.period)}
    )) - 0.5) * 2.0 * form.y;
    if (below < -0.6 || below > 1.4) continue;
    float open = smoothstep(
      ${float(PRESENCE.reach - PRESENCE.soft)} - form.w * ${float(PRESENCE.span)},
      ${float(PRESENCE.reach + PRESENCE.soft)} - form.w * ${float(PRESENCE.span)},
      stoneNoise3(vec3(
        p.x / ${float(PRESENCE.period)} + ${float(PRESENCE.shift)},
        index * ${float(PRESENCE.step)}, p.z / ${float(PRESENCE.period)}
      ))
    );
    result.w = min(result.w, abs(below) + (1.0 - open) * 0.7);
    if (below < -${float(EDGE)}) continue;
    float lip = stoneNoise3(vec3(
      p.x / ${float(LIP.period)}, index * ${float(LIP.step)} + ${float(LIP.shift)}, p.z / ${float(LIP.period)}
    ));
    float fall = below < 0.0 ? smoothstep(-${float(EDGE)}, 0.0, below) : max(0.0, 1.0 - below / 1.1);
    result.x = max(result.x, open * (0.25 + lip) * fall * fall);
    if (open > 0.15 && below >= 0.0 && below < result.y) result.yz = vec2(below, open);
  }
  return result;
}
`;
