import type { Node } from 'three/webgpu';
import { Fn, abs, cross, dFdx, dFdy, dot, float, floor, fract, fwidth, length, max, mix, pow, sign, smoothstep, texture, vec2, vec3 } from 'three/tsl';
import { DRESSING_CONFIG } from '../../config/dressingConfig';
import type { StoneCarpet } from '../../world/stones/StonePatinaShader';
import type { StoneMossGrowth } from '../../world/stones/StoneMossField';
import { MOSS_FIELD } from '../../world/stones/StoneMossField';
import type { StoneSurfaceTexture } from '../../world/stones/StoneTextureShader';

type Float = Node<'float'>;
type Vec3 = Node<'vec3'>;

const hash = /*@__PURE__*/ Fn(([place]: [Vec3]) => {
  const p = fract(place.mul(0.1031)).toVar();
  p.addAssign(dot(p, p.zyx.add(31.32)));
  return fract(p.x.add(p.y).mul(p.z));
});

/** The same noise as `stoneNoise`, so moss and stains lie where the other shader has them. */
export const stoneNoiseNode = /*@__PURE__*/ Fn(([place]: [Vec3]) => {
  const cell = floor(place).toVar();
  const f = fract(place).toVar();
  const u = f.mul(f).mul(float(3).sub(f.mul(2))).toVar();
  const at = (x: number, y: number, z: number): Float => hash(cell.add(vec3(x, y, z)));
  return mix(
    mix(mix(at(0, 0, 0), at(1, 0, 0), u.x), mix(at(0, 1, 0), at(1, 1, 0), u.x), u.y),
    mix(mix(at(0, 0, 1), at(1, 0, 1), u.x), mix(at(0, 1, 1), at(1, 1, 1), u.x), u.y),
    u.z
  );
});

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
export function mossColorNode(point: Vec3, up: Float, open: Float, mantle: Float, { mossColors: { deep, mid, fresh }, patchSize, thickness }: StoneCarpet): Vec3 {
  const { cushionSize } = DRESSING_CONFIG.moss;
  const pixel = length(fwidth(point)).toVar();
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

/** Turn a lean from the space of a body into another one, however the body or its copy is placed. */
export function turnTilt(tilt: Vec3, from: Vec3, to: Vec3): Vec3 {
  const [a, b] = [dFdx(from).toVar(), dFdy(from).toVar()];
  const [across, down] = [dFdx(to).toVar(), dFdy(to).toVar()];
  const n = cross(a, b).toVar();
  const [r1, r2] = [cross(b, n).toVar(), cross(n, a).toVar()];
  const area = dot(a, r1).toVar();
  const safe = sign(area).mul(max(abs(area), 1e-20));
  return across.mul(dot(tilt, r1)).add(down.mul(dot(tilt, r2))).div(safe).mul(length(a).div(max(length(across), 1e-9)));
}
