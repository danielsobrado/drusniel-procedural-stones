import type { Node } from 'three/webgpu';
import { Fn, abs, cross, dFdx, dFdy, dot, float, floor, fract, length, mat3, max, min, mix, normalize, pow, select, sign, smoothstep, texture, vec2, vec3, vec4 } from 'three/tsl';
import { DRESSING_CONFIG } from '../../config/dressingConfig';
import type { StoneCarpet } from '../../world/stones/StonePatinaShader';
import type { StoneMossGrowth } from '../../world/stones/StoneMossField';
import { MOSS_FIELD } from '../../world/stones/StoneMossField';
import type { StoneSurfaceTexture } from '../../world/stones/StoneTextureShader';

type Float = Node<'float'>;
type Vec3 = Node<'vec3'>;

export const stoneHashNode = /*@__PURE__*/ Fn(([place]: [Vec3]) => {
  const p = fract(place.mul(0.1031)).toVar();
  p.addAssign(dot(p, p.zyx.add(31.32)));
  return fract(p.x.add(p.y).mul(p.z));
}).setLayout({ name: 'stoneHash', type: 'float', inputs: [{ name: 'place', type: 'vec3' }] });

/** The same noise as `stoneNoise`, so moss and stains lie where the other shader has them. */
export const stoneNoiseNode = /*@__PURE__*/ Fn(([place]: [Vec3]) => {
  const cell = floor(place).toVar();
  const f = fract(place).toVar();
  const u = f.mul(f).mul(float(3).sub(f.mul(2))).toVar();
  const at = (x: number, y: number, z: number): Float => stoneHashNode(cell.add(vec3(x, y, z)));
  return mix(
    mix(mix(at(0, 0, 0), at(1, 0, 0), u.x), mix(at(0, 1, 0), at(1, 1, 0), u.x), u.y),
    mix(mix(at(0, 0, 1), at(1, 0, 1), u.x), mix(at(0, 1, 1), at(1, 1, 1), u.x), u.y),
    u.z
  );
}).setLayout({ name: 'stoneNoise', type: 'float', inputs: [{ name: 'place', type: 'vec3' }] });

/** Three rolls from 0 to 1 for a point. */
export const stoneRollsNode = /*@__PURE__*/ Fn(([place]: [Vec3]) => {
  const p = fract(place.mul(vec3(0.1031, 0.103, 0.0973))).toVar();
  p.addAssign(dot(p, p.yxz.add(33.33)));
  return fract(p.xxy.add(p.yxx).mul(p.zyx));
}).setLayout({ name: 'stoneRolls', type: 'vec3', inputs: [{ name: 'place', type: 'vec3' }] });

const CORNERS = Array.from({ length: 8 }, (_, corner) => [corner & 1, (corner >> 1) & 1, (corner >> 2) & 1] as const);

/** Discs cut from spheres scattered in space: distance over radius, and a roll for the colour. */
export const rosettes = /*@__PURE__*/ Fn(([point, density, lobes]: [Vec3, Float, Float]) => {
  const base = floor(point.sub(0.5)).toVar();
  const best = vec3(9, 0, 0).toVar();
  for (const corner of CORNERS) {
    const cell = base.add(vec3(...corner)).toVar();
    const roll = stoneRollsNode(cell.add(17)).toVar();
    const radius = mix(float(0.16), float(0.5), roll.z.mul(roll.z)).toVar();
    const reach = length(point.sub(cell.add(0.5).add(roll.yzx.sub(0.5).mul(0.95)))).div(radius).add(lobes).toVar();
    const nearer = roll.x.lessThanEqual(density).and(reach.lessThan(best.x));
    best.assign(nearer.select(vec3(reach, fract(roll.y.mul(7.31).add(roll.z.mul(3.7))), radius), best));
  }
  return best;
}).setLayout({ name: 'stoneRosettes', type: 'vec3', inputs: [{ name: 'point', type: 'vec3' }, { name: 'density', type: 'float' }, { name: 'lobes', type: 'float' }] });

/** Grains packed in space: distance to the seam with the next one, and three rolls of the grain. */
export const oreCells = /*@__PURE__*/ Fn(([point]: [Vec3]) => {
  const base = floor(point.sub(0.5)).toVar();
  const near = float(9).toVar();
  const next = float(9).toVar();
  const rolls = vec3(0).toVar();
  for (const corner of CORNERS) {
    const cell = base.add(vec3(...corner)).toVar();
    const roll = stoneRollsNode(cell.add(13)).toVar();
    const away = length(point.sub(cell).sub(0.2).sub(roll.mul(0.6))).toVar();
    const nearer = away.lessThan(near).toVar();
    next.assign(nearer.select(near, min(next, away)));
    rolls.assign(nearer.select(roll.zxy, rolls));
    near.assign(min(near, away));
  }
  return vec4(next.sub(near), rolls);
}).setLayout({ name: 'oreCells', type: 'vec4', inputs: [{ name: 'point', type: 'vec3' }] });

/** How far inside a patch of moss a place is; the edge is at 0. */
export function mossSignalNode(point: Vec3, up: Float, occlusion: Float, growth: StoneMossGrowth): Float {
  const { octaves, contrast, shelter, layering, ledgeMean, slope: [from, to], edge } = MOSS_FIELD;
  const slope = smoothstep(from, to, up);
  const level = (1 + growth.layered * layering) / growth.patchSize;
  const p = point.mul(vec3(1 / growth.patchSize, level, 1 / growth.patchSize));
  const patches = octaves
    .map(({ frequency, weight }): Float => stoneNoiseNode(p.mul(frequency)).mul(weight))
    .reduce((sum, octave) => sum.add(octave))
    .sub(0.5);
  return slope
    .add(patches.mul(contrast * growth.patchiness))
    .add(occlusion.mul(shelter).mul(slope))
    .sub(ledgeMean * growth.ledges + edge[0] + (edge[1] - edge[0]) * growth.cover);
}

/** Colour of the pile: cushions with shaded gaps, or the fine nap of a layer that has its height in the mesh. */
export function mossColorNode(point: Vec3, pixel: Float, up: Float, open: Float, mantle: Float, { mossColors: { deep, mid, fresh }, patchSize, thickness }: StoneCarpet): Vec3 {
  const { cushionSize } = DRESSING_CONFIG.moss;
  const near = smoothstep(0.006, 0.03, pixel).oneMinus().toVar();
  const gaps = mantle.mul(-0.75).add(1).mul(smoothstep(0.02, 0.045, thickness)).toVar();
  const clump = smoothstep(0.3, 0.68, stoneNoiseNode(point.div(cushionSize).add(3)).mul(0.62).add(stoneNoiseNode(point.div(cushionSize * 0.37).add(11)).mul(0.38))).toVar();
  const grain = mix(float(0.5), stoneNoiseNode(point.mul(71)), near).toVar();
  const tone = stoneNoiseNode(point.mul(1.1 / patchSize).add(13));
  const base = mix(vec3(deep.r, deep.g, deep.b), vec3(mid.r, mid.g, mid.b), grain.mul(0.5).add(clump.mul(0.7)).clamp(0, 1));
  const lit = smoothstep(0.35, 0.8, tone.mul(0.6).add(clump.mul(0.3)).add(up.mul(0.2))).mul(grain.mul(0.6).add(0.35));
  const nap = stoneNoiseNode(point.mul(34)).sub(0.5).mul(0.5).mul(near).add(1);
  const layer = nap.mul(mix(float(0.4), float(1.15), smoothstep(-0.35, 0.75, up)));
  return mix(base, vec3(fresh.r, fresh.g, fresh.b), lit)
    .mul(mix(float(1), mix(float(0.45), float(1.2), clump), gaps))
    .mul(mix(float(1), layer, mantle))
    .mul(open.mul(0.55).add(0.45))
    .mul(mix(float(0.86), float(0.42), gaps));
}

export interface Scan {
  /** Multiplies the colour of the rock. */
  readonly color: Vec3;
  readonly roughness: Float;
  readonly relief: Float;
  readonly shade: Float;
  /** Lean of the normal in the space of the body. */
  readonly tilt: Vec3;
}

/** A scan laid on from three sides, as the other stone shader lays it on. */
export function scanNodes(point: Vec3, normal: Vec3, surface: StoneSurfaceTexture): Scan {
  const LUMA = vec3(0.2126, 0.7152, 0.0722);
  const side = sign(normal.add(1e-6)).toVar();
  const raw = pow(abs(normal), vec3(4)).toVar();
  const share = raw.div(raw.x.add(raw.y).add(raw.z)).toVar();
  const p = point.div(surface.size).toVar();
  const places = [vec2(side.x.negate().mul(p.z), p.y), vec2(p.x, side.y.negate().mul(p.z)), vec2(side.z.mul(p.x), p.y)];
  const shares = [share.x, share.y, share.z];
  const read = (map: StoneSurfaceTexture['color']): Vec3 =>
    places.map((place, axis): Vec3 => texture(map, place).rgb.mul(shares[axis])).reduce((sum, part) => sum.add(part));
  const mean = vec3(...surface.meanLinear);
  const texel = read(surface.color).toVar();
  const tinted = mix(vec3(dot(texel, LUMA).div(dot(mean, LUMA))), texel.div(mean), surface.tint);
  const arm = read(surface.arm).toVar();
  const [x, y, z] = places.map((place) => texture(surface.normal, place).xy.mul(2).sub(1).toVar());
  const strength = Math.min(1, surface.strength);
  return {
    color: mix(vec3(1), pow(max(tinted, vec3(1e-4)), vec3(surface.contrast)).clamp(0.3, 2.2), surface.strength),
    shade: mix(float(1), arm.r, strength),
    roughness: arm.g,
    relief: arm.b,
    tilt: vec3(0, x.y, side.x.negate().mul(x.x)).mul(share.x)
      .add(vec3(y.x, 0, side.y.negate().mul(y.y)).mul(share.y))
      .add(vec3(side.z.mul(z.x), z.y, 0).mul(share.z))
      .mul(surface.normalStrength)
  };
}

/** Turn a direction from one space into another in which the same surface is seen, however the body or its copy is placed. */
export function turnBetween(direction: Vec3, from: Vec3, to: Vec3): Vec3 {
  const [a, b] = [dFdx(from).toVar(), dFdy(from).toVar()];
  const [across, down] = [dFdx(to).toVar(), dFdy(to).toVar()];
  const [n, up] = [cross(a, b).toVar(), cross(across, down).toVar()];
  const area = max(dot(n, n), 1e-20);
  const lying = across.mul(dot(direction, cross(b, n))).add(down.mul(dot(direction, cross(n, a)))).div(area).mul(length(a).div(max(length(across), 1e-9)));
  return lying.add(up.mul(dot(direction, n)).div(max(length(up).mul(length(n)), 1e-20)));
}

/**
 * Three vectors that are worked out only where they show, and 0 elsewhere. Whatever takes derivatives, such as
 * the size of a pixel, has to be a variable of the way there already, or it would end up inside the branch.
 */
export function whereShown(shown: Float, parts: readonly [Vec3, Vec3, Vec3]): readonly [Vec3, Vec3, Vec3] {
  const kept = select(shown.greaterThan(0.001), mat3(...parts), mat3(vec3(0), vec3(0), vec3(0))).toVar() as unknown as { element(column: number): Vec3 };
  return [kept.element(0), kept.element(1), kept.element(2)];
}

/** Lean a normal along the slope of a height, both as the camera sees them. */
export function leanByHeight(normal: Vec3, height: Float, place: Vec3): Vec3 {
  const [across, down] = [dFdx(place).toVar(), dFdy(place).toVar()];
  const r1 = cross(down, normal).toVar();
  const area = dot(across, r1).toVar();
  const slope = r1.mul(dFdx(height)).add(cross(normal, across).mul(dFdy(height))).mul(sign(area)).toVar();
  const limit = max(abs(area).mul(1.6), 1e-9);
  return normalize(normal.mul(abs(area)).sub(slope.mul(min(1, limit.div(max(length(slope), 1e-9))))));
}
