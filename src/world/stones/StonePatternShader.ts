import * as THREE from 'three';
import { PATTERN_KINDS, type MaterialPattern } from '../../config/materialConfig';

type Kind = MaterialPattern['kind'];

const RADIAN = Math.PI / 180;
/** Compass direction that bands dip towards. */
const STRIKE = 0.7;

/** Shared by all drawings: how much of one lies on a point, and the light it gives. */
export const STONE_PATTERN_COMMON = `
float oreMark = 0.0;
vec3 oreLit = vec3(0.0);

float oreSwirl(vec3 p) {
  return stoneNoise3(p) * 0.62 + stoneNoise3(p * 2.3 + 11.0) * 0.38 - 0.5;
}
`;

/**
 * Each sets `mark`, the share of the pattern's colour, and may shift `tone`, `lift` in
 * metres and the tilt. `q` is the point in pattern sizes, `near` fades what is finer than a pixel.
 */
const DRAWINGS: Readonly<Record<Kind, string>> = {
  beds: `
    vec3 bent = q * 0.5;
    float along = dot(q, axis) + (oreSwirl(bent * 0.55) * 3.4 + oreSwirl(bent * 1.9 + 7.0) * 0.9) * wander;
    float band = stoneNoise3(vec3(along * 0.93, 3.7, 1.3)) * 0.6 + stoneNoise3(vec3(along * 2.3, 9.1, 5.9)) * 0.4;
    float ragged = (stoneNoise3(point * 83.0) - 0.5) * 0.16;
    mark = smoothstep(0.47, 0.6, band + ragged);
    tone = mix(0.84, 1.14, stoneNoise3(vec3(along * 0.41 + 20.0, 1.7, 4.4)));
    lift = (mark - 0.5) * 0.05;`,
  rings: `
    float reach = shape.y / (shape.x * 1.0);
    vec3 drawn = vec3(1.0, mix(1.0, 0.035, shape.z), 1.0);
    vec3 cellAt = (q / reach + vec3(oreSwirl(q / reach * 1.3), oreSwirl(q / reach * 1.3 + 5.0), oreSwirl(q / reach * 1.3 + 9.0)) * 0.55 * wander) * drawn;
    vec3 base = floor(cellAt - 0.5);
    float away = 9.0;
    float roll = 0.0;
    for (int corner = 0; corner < 8; corner += 1) {
      vec3 cell = base + vec3(float(corner & 1), float((corner >> 1) & 1), float((corner >> 2) & 1));
      vec3 rolls = oreHash(cell + 13.0);
      vec3 out3 = cellAt - cell - 0.2 - 0.6 * rolls;
      float far3 = length(out3);
      if (far3 < away) { away = far3; roll = rolls.y; }
    }
    float ringAt = away * reach + oreSwirl(q * 0.35 + 3.0) * 2.2 * wander + roll * 17.0;
    float ring = stoneNoise3(vec3(ringAt, roll * 40.0, 2.0)) * 0.55 + stoneNoise3(vec3(ringAt * 2.6, roll * 40.0, 8.0)) * 0.45;
    mark = smoothstep(0.42, 0.62, ring);
    tone = mix(0.82, 1.16, stoneNoise3(vec3(ringAt * 0.3, 5.0, roll * 9.0)));
    lift = mark * 0.05;`,
  wisps: `
    vec3 stray = q + vec3(oreSwirl(q * 0.8), oreSwirl(q * 0.8 + 13.0), oreSwirl(q * 0.8 + 29.0)) * 1.7 * wander;
    float slope = dot(stray, axis);
    vec3 leaning = stray - axis * slope * 0.45;
    float first = 1.0 - abs(stoneNoise3(leaning * 0.9 + 4.0) - 0.5) * 2.0;
    float second = 1.0 - abs(stoneNoise3(leaning * 2.1 + 40.0) - 0.5) * 2.0;
    float body = stoneNoise3(leaning * 0.55 + 90.0);
    float soft = orePixel / shape.x * 1.5;
    float line = smoothstep(0.925 - soft, 0.985, first) + smoothstep(0.955 - soft, 0.992, second) * 0.55 * smoothstep(0.35, 0.6, body);
    float haze = smoothstep(0.78, 0.98, first) * 0.22;
    mark = clamp(line * mix(0.45, 1.0, body) + haze, 0.0, 1.0);
    tone = mix(0.93, 1.05, body);
    lift = -line * 0.004;`,
  stones: `
    float swell = 0.75 + 0.5 * stoneNoise3(q * 0.3 + 60.0);
    vec4 cell = oreCells(q * swell + (vec3(stoneNoise3(q * 1.7), stoneNoise3(q * 1.7 + 5.0), stoneNoise3(q * 1.7 + 9.0)) - 0.5) * 0.35);
    float held = step(1.0 - mix(0.25, 0.92, amount), cell.z);
    float edge = smoothstep(0.09, 0.09 + 0.05 + orePixel / shape.x, cell.x) * held;
    vec3 pebble = cell.y < 0.34 ? ink : cell.y < 0.67 ? mix(ink, face.color, 0.55) * vec3(1.05, 0.92, 0.8) : ink * vec3(0.42, 0.4, 0.42);
    pebble *= mix(0.72, 1.12, cell.w) * mix(0.9, 1.08, stoneNoise3(point * 160.0));
    face.color = mix(face.color * mix(1.0, 0.72, held * (1.0 - edge) * smoothstep(0.0, 0.09, cell.x)), pebble, edge);
    face.rough = mix(face.rough, 0.6, edge);
    lift = edge * smoothstep(0.09, 0.45, cell.x) * 0.16;
    face.tilt += (cell.yzw - 0.5) * 0.3 * edge;
    amount = 1.0;`,
  bones: `
    for (int layer = 0; layer < 3; layer += 1) {
      vec3 shifted = q * (1.0 + 0.45 * float(layer)) + float(layer) * 7.3;
      vec3 cell = floor(shifted);
      vec3 rolls = oreHash(cell + 3.0 + float(layer) * 19.0);
      vec3 more = oreHash(cell + 71.0);
      vec3 at = fract(shifted) - 0.5 - (more - 0.5) * 0.22;
      vec3 way = normalize(vec3(rolls.x - 0.5, (rolls.y - 0.5) * 0.45, rolls.z - 0.5) + 1e-3);
      float run = dot(at, way);
      float half1 = 0.2 + 0.13 * more.x;
      float knob = smoothstep(0.55, 1.0, abs(run) / half1);
      float thick = 0.035 + 0.035 * more.y + 0.035 * knob;
      float off = length(at - way * clamp(run, -half1, half1));
      float soft = 0.008 + orePixel / shape.x;
      float bone = smoothstep(thick + soft, thick - soft, off) * step(0.22, more.z);
      float pith = smoothstep(thick * 0.5, thick * 0.3, off) * step(0.45, rolls.y);
      vec3 shade = ink * mix(0.8, 1.08, rolls.x) * mix(vec3(1.0), vec3(0.45, 0.33, 0.25), pith * 0.8);
      float rim = smoothstep(thick + 0.03, thick, off) * (1.0 - bone) * step(0.22, more.z);
      face.color = mix(face.color * (1.0 - 0.45 * rim), shade, bone);
      lift += bone * 0.05;
      face.rough = mix(face.rough, 0.5, bone);
    }
    amount = 1.0;`,
  pores: `
    float hollow = 0.0;
    float rimmed = 0.0;
    for (int layer = 0; layer < 2; layer += 1) {
      float finer = layer == 0 ? 1.0 : 2.7;
      vec3 at = (q + (vec3(stoneNoise3(q * 1.3), stoneNoise3(q * 1.3 + 7.0), stoneNoise3(q * 1.3 + 15.0)) - 0.5) * 0.7 * wander) * finer;
      vec3 base = floor(at - 0.5);
      for (int corner = 0; corner < 8; corner += 1) {
        vec3 cell = base + vec3(float(corner & 1), float((corner >> 1) & 1), float((corner >> 2) & 1));
        vec3 rolls = oreHash(cell + 13.0 + float(layer) * 31.0);
        float hole = 0.14 + 0.32 * rolls.x * rolls.x;
        float off = length(at - cell - 0.2 - 0.6 * rolls);
        float soft = 0.05 + orePixel * finer / shape.x;
        hollow = max(hollow, smoothstep(hole + soft, hole - 0.09, off));
        rimmed = max(rimmed, smoothstep(hole + 0.14, hole + 0.02, off));
      }
    }
    mark = hollow;
    tone = 1.0 + 0.14 * (rimmed - hollow);
    lift = -hollow * 0.24;`,
  courses: `
    vec3 block = shape.x * vec3(1.0, 0.36, 0.52);
    vec3 turned = vec3(point.x * 0.94 + point.z * 0.34, point.y, point.z * 0.94 - point.x * 0.34);
    turned += (vec3(stoneNoise3(point * 5.0), stoneNoise3(point * 5.0 + 9.0), stoneNoise3(point * 5.0 + 17.0)) - 0.5) * shape.x * 0.09 * wander;
    float row = floor(turned.y / block.y);
    vec3 at = turned / block + vec3(0.5 * mod(row, 2.0), 0.0, 0.5 * mod(row, 2.0));
    vec3 rolls = oreHash(floor(at) + 7.0);
    vec3 gap = (0.5 - abs(fract(at) - 0.5)) * block;
    vec3 facing = abs(vec3(vOreNormal.x * 0.94 + vOreNormal.z * 0.34, vOreNormal.y, vOreNormal.z * 0.94 - vOreNormal.x * 0.34));
    // A joint that lies in the face itself would fill it.
    gap += step(max(facing.yzx, facing.zxy), facing) * step(0.8, facing) * 9.0;
    float ragged = (stoneNoise3(point * 71.0) - 0.5) * 0.006;
    float joint = min(gap.x, min(gap.y, gap.z)) + ragged;
    float wide = 0.006 + shape.x * 0.012;
    mark = smoothstep(wide + 0.003 + orePixel, wide - 0.002, joint);
    face.color *= mix(0.68, 1.22, rolls.x) * mix(vec3(1.0), vec3(1.08, 0.94, 0.86), rolls.y);
    face.tilt += (rolls - 0.5) * 0.1 * (1.0 - mark);
    lift = -smoothstep(wide * 2.4, wide * 0.6, joint) * 0.05;`
};

/** GLSL that lays a drawing over a face, named and bound for the ore or for its host. */
export function patternCode(name: 'Ore' | 'Host', { kind }: MaterialPattern): string {
  return `
/** One over the size, spread and uprightness of a drawing; strength, wander and glow. */
uniform vec3 u${name}PatternShape;
uniform vec3 u${name}PatternHabit;
uniform vec3 u${name}PatternAxis;
uniform vec3 u${name}PatternColor;
void draw${name}(vec3 point, inout OreFace face) {
  vec3 shape = u${name}PatternShape;
  vec3 axis = u${name}PatternAxis;
  vec3 ink = u${name}PatternColor;
  float amount = u${name}PatternHabit.x;
  float wander = u${name}PatternHabit.y;
  vec3 q = point / shape.x;
  float near = 1.0 - smoothstep(0.35, 1.2, orePixel / shape.x);
  float mark = 0.0;
  float tone = 1.0;
  float lift = 0.0;
  {${DRAWINGS[kind]}
  }
  float shown = mark * amount;
  face.color = mix(face.color * mix(1.0, tone, amount), ink * mix(0.86, 1.1, stoneNoise3(point * 37.0)), shown);
  face.height += lift * shape.x * amount * near;
  oreMark = shown;
  oreLit = ink * u${name}PatternHabit.z * shown;
}
`;
}

export function patternUniforms(name: 'Ore' | 'Host', pattern: MaterialPattern): Record<string, THREE.IUniform> {
  const { size, spread, upright, amount, wander, glow, dip, color } = pattern;
  const steep = dip * RADIAN;
  return {
    [`u${name}PatternShape`]: { value: [size, spread, upright] },
    [`u${name}PatternHabit`]: { value: [amount, wander, glow] },
    [`u${name}PatternAxis`]: { value: [Math.sin(steep) * Math.cos(STRIKE), Math.cos(steep), Math.sin(steep) * Math.sin(STRIKE)] },
    [`u${name}PatternColor`]: { value: new THREE.Color(color) }
  };
}

/** Tells the programs of different drawings apart. */
export const patternKey = (pattern: MaterialPattern | undefined): number => (pattern === undefined ? 0 : PATTERN_KINDS.indexOf(pattern.kind) + 1);
