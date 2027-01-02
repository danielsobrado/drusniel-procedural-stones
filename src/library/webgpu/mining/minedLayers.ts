import { abs, clamp, exp, float, length, max, mix, select, smoothstep, vec3 } from 'three/tsl';
import { MINING_CONFIG } from '../../../config/miningConfig';
import { EDGE } from '../../../mining/VeinField';
import type { StoneOre } from '../../../world/stones/StoneOreShader';
import { oreDepth, oreFace, oreInside, type OrePlace } from '../oreLayer';
import type { Float, RockFace, Vec3, Vec4 } from '../rockFace';
import { lumaOf } from '../rockLayers';
import { oreCells, stoneNoiseNode as noise } from '../stoneNodes';

const three = (from: Vec3, shifts: readonly [number, number, number]): Vec3 => vec3(noise(from.add(shifts[0])), noise(from.add(shifts[1])), noise(from.add(shifts[2])));

/** The raw inside of the rock, with its veins, where it has been broken open: `freshCode` of StoneOreShader.ts. */
export function layFresh(face: RockFace, place: OrePlace, local: Vec3, fresh: Float, shade: Vec3, { look, host, vein, tarnish }: StoneOre): void {
  const { point, pixel, kind } = place;
  const broken = smoothstep(0.3, 0.7, fresh.add(noise(point.mul(61)).sub(0.5).mul(0.35))).toVar();
  const ore = oreFace(place, local, look);
  const body = look.clear > 0 ? oreInside(place, local, ore.color, look) : ore.color;
  let share: Float = float(1);
  let [color, tilt, height, rough, shine] = [body, ore.tilt, ore.height, ore.rough, max(0.4, ore.rough.oneMinus()) as Float];
  if (host !== undefined && vein !== undefined) {
    const depth = oreDepth(point, 1, vein).add(noise(point.mul(57)).sub(0.5).mul(0.008)).toVar();
    const soft = max(float(EDGE * 0.6), pixel.mul(0.75)).toVar();
    share = max(smoothstep(soft.negate(), soft, depth), smoothstep(1.4, 1.6, kind)).toVar();
    const rock = oreFace(place, local, host);
    const rim = smoothstep(soft.negate().sub(0.012), float(0), depth).mul(share.oneMinus());
    const stained = mix(rock.color, ore.color.mul(0.5).add(0.02), exp(depth.min(0).mul(45)).mul(0.4 * Math.min(1, look.stain * tarnish)));
    color = mix(stained.mul(rim.mul(0.35).oneMinus()), body, share);
    tilt = mix(rock.tilt, ore.tilt, share);
    height = mix(rock.height, ore.height, share);
    rough = mix(rock.rough, ore.rough, share);
    shine = mix(float(0.4), shine, share);
  }
  // Chips: flat facets at two sizes, each sprung off at its own angle. Crystals, glass and cubes break in their own way.
  const torn = point.add(three(point.mul(5), [0, 7, 15]).sub(0.5).mul(0.1)).toVar();
  const grained = (look.habit === 'grains' ? float(1) : share.mul(0.75).oneMinus()).mul(look.chips ?? 1);
  const near = grained.mul(smoothstep(0.01, 0.05, pixel).oneMinus()).toVar();
  const slabs = oreCells(torn.mul(vec3(5, 7.5, 5))).toVar();
  const chips = oreCells(torn.mul(vec3(17, 24, 17)).add(5)).toVar();
  const ridge = smoothstep(0, 0.1, slabs.x).oneMinus().mul(0.6).add(smoothstep(0, 0.14, chips.x).oneMinus().mul(0.25));
  const level = (cell: Vec4, least: number, wide: number): Float => cell.z.sub(0.5).mul(smoothstep(float(0), max(float(least), pixel.mul(wide)), cell.x)).add(0.5);
  const hackle = level(slabs, 0.12, 14).mul(0.6).add(level(chips, 0.16, 48).mul(0.2)).add(ridge.mul(0.1)).add(noise(torn.mul(61)).mul(0.12)).mul(near);
  const leached = smoothstep(0.56, 0.8, noise(torn.mul(2.3).add(77))).mul(0.55).mul(share.oneMinus());
  const faceted = color.mul(slabs.w.sub(0.5).mul(0.22).mul(near).add(1)).mul(mix(vec3(1), vec3(0.86, 0.72, 0.56), leached)).mul(shade).toVar();
  const facets = slabs.yzw.sub(0.5).mul(0.5).add(chips.yzw.sub(0.5).mul(0.32)).mul(near);
  face.color = mix(face.color, faceted, broken).toVar();
  face.roughness = mix(face.roughness, rough, broken);
  face.tilt = mix(face.tilt, tilt.add(facets), broken);
  face.height = mix(face.height, height.add(hackle.mul(0.012)), broken);
  face.metal = mix(face.metal, share.mul(look.metal), broken);
  face.shine = mix(face.shine, shine, broken);
  face.glow = mix(face.glow, body.mul(share).mul(mix(float(0.3), float(1.1), lumaOf(body))).mul(look.glow), broken);
}

export interface CrackUniforms {
  readonly crack: Vec4;
  readonly marks: readonly Vec4[];
}

/** Cracks, hairlines, crushed grit and bruises: MineShader.ts for nodes. Gives the share of the face they hide. */
export function layCracks(face: RockFace, point: Vec3, pixel: Float, away: Float, arrival: Float, { crack, marks }: CrackUniforms, dust: Vec3): Float {
  const { grit, depth } = MINING_CONFIG.cracks;
  const shown = crack.z;
  const broad = noise(point.mul(7)).toVar();
  const fine = noise(point.mul(46)).toVar();
  const spray = noise(point.mul(130)).toVar();
  const soft = pixel.mul(0.6).toVar();
  const open = crack.x.sub(arrival).add(broad.sub(0.5).mul(0.08)).toVar();
  const ran = select(open.greaterThan(0), shown, float(0)).toVar();
  const age = clamp(open.mul(1.7), 0, 1).toVar();
  const width = crack.y.mul(age.mul(1.05).add(0.22)).mul(broad.mul(broad).mul(1.5).add(fine.mul(0.55)).add(0.3)).mul(smoothstep(0, 0.1, open)).toVar();
  const line = smoothstep(max(width.sub(soft), 0), width.add(soft), away).oneMinus().mul(clamp(width.div(soft), 0.35, 1)).toVar();
  // Hairlines leave the crack at an angle and die out within a hand's width.
  const bent = point.add(vec3(broad, fine, noise(point.mul(11).add(7))).sub(0.5).mul(0.05));
  const vein = abs(noise(bent.mul(8.5).add(31)).sub(0.5)).div(8.5);
  const reach = crack.w.mul(age).mul(smoothstep(0.012, 0.085, away).oneMinus()).mul(smoothstep(0.35, 0.62, noise(point.mul(4.3).add(3))));
  const hair = smoothstep(float(0), soft.add(0.0011), vein).oneMinus().mul(reach).mul(clamp(float(0.0016).div(soft), 0.3, 1));
  const dark = max(line, hair.mul(0.8)).mul(ran).toVar();
  const lips = smoothstep(width.mul(1.1), width.mul(4.5).add(0.004), away).oneMinus().mul(line.oneMinus());
  const grains = smoothstep(0.42, 0.72, spray.mul(0.6).add(fine.mul(0.4)));
  const gritty = lips.mul(grains).mul(grit).mul(age).mul(ran).toVar();
  face.color = mix(face.color, dust, gritty);
  let height: Float = smoothstep(float(0), width.mul(2.2).add(0.002), away).oneMinus().mul(width).mul(-1.4).mul(ran);
  let bruised: Float = float(0);
  for (const mark of marks) {
    const size = max(mark.w, 1e-4);
    const far = length(point.sub(mark.xyz)).div(size).toVar();
    const inside = smoothstep(0.35, 1, far.add(fine.sub(0.5).mul(0.9))).oneMinus().mul(smoothstep(0, 0.001, mark.w)).toVar();
    const ring = smoothstep(0.8, 1.6, far.add(spray.sub(0.5).mul(0.8))).oneMinus().mul(smoothstep(0.5, 0.75, spray)).mul(smoothstep(0, 0.001, mark.w));
    bruised = max(bruised, max(inside.mul(0.72), ring.mul(0.5)));
    height = height.sub(inside.mul(mark.w).mul(fine.mul(0.12).add(0.1)));
  }
  bruised = bruised.toVar();
  face.color = mix(face.color, dust.mul(spray.mul(0.6).add(0.62)), bruised).mul(dark.mul(depth).oneMinus()).toVar();
  face.height = face.height.add(height);
  face.roughness = mix(face.roughness, float(1), max(dark, bruised));
  return clamp(max(dark, max(gritty, bruised)), 0, 1);
}
