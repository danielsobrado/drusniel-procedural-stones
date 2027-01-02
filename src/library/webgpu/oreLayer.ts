import { Color } from 'three';
import {
  abs, clamp, dot, exp, float, floor, fract, length, max, min, mix, normalize, pow, refract, sin, smoothstep, step, vec3
} from 'three/tsl';
import type { MaterialLook } from '../../config/materialConfig';
import { ACROSS, EDGE, FAR, PINCH, type VeinShape } from '../../mining/VeinField';
import type { StoneOre } from '../../world/stones/StoneOreShader';
import { lumaOf } from './rockLayers';
import type { Float, RockFace, RockSite, Vec3 } from './rockFace';
import { oreCells, stoneHashNode as hash, stoneNoiseNode as noise, stoneRollsNode, whereShown } from './stoneNodes';

export interface OreFace {
  color: Vec3;
  tilt: Vec3;
  height: Float;
  rough: Float;
}

/** Place in the vein field, and the eye seen from there. */
export interface OrePlace {
  readonly point: Vec3;
  /** 1 rock, 2 ore through and through. */
  readonly kind: Float;
  readonly eye: Vec3;
  readonly pixel: Float;
}

const CORNERS = Array.from({ length: 8 }, (_, corner) => [corner & 1, (corner >> 1) & 1, (corner >> 2) & 1] as const);
const three = (from: Vec3, frequency: number, shifts: readonly [number, number, number]): Vec3 =>
  vec3(noise(from.mul(frequency).add(shifts[0])), noise(from.mul(frequency).add(shifts[1])), noise(from.mul(frequency).add(shifts[2])));

/** The field of src/mining/VeinField.ts; change both together. `inner` is 0 on the weathered skin and 1 inside. */
export function oreDepth(point: Vec3, inner: number, { spacing, wander, amount, exposure, richness, sheets, web, nodules, normal, across }: VeinShape): Float {
  const p = point.div(spacing).toVar();
  const q = p.add(three(p, 0.9, [3.1, 17.7, 41.3]).sub(0.5).mul(wander)).toVar();
  const rich = smoothstep(0.78 - 0.66 * amount, 1.06 - 0.66 * amount, noise(p.mul(0.55).add(23)));
  const width = rich.mul(noise(p.mul(2.1).add(57)).mul(1.3).add(0.35)).mul(exposure + (1 - exposure) * inner).toVar();
  const reach = FAR * spacing;
  const flat = (unit: VeinShape['normal'], half: number): Float =>
    width.mul(half).sub(PINCH).sub(abs(fract(dot(q, vec3(...unit))).sub(0.5)).mul(spacing));
  let inside: Float = float(-reach);
  if (sheets > 0) {
    inside = max(inside, max(flat(normal, sheets), flat(across, sheets * ACROSS)));
  }
  if (web > 0) {
    inside = max(inside, width.mul(web).sub(PINCH).sub(abs(noise(q.mul(1.9).add(71)).sub(0.5)).mul(spacing * 0.45)));
  }
  if (nodules > 0) {
    const base = floor(q.sub(0.5)).toVar();
    const lumps = noise(p.mul(6.1).add(5)).sub(0.5).mul(0.5).toVar();
    for (const corner of CORNERS) {
      const cell = base.add(vec3(...corner)).toVar();
      const centre = cell.add(0.25).add(vec3(hash(cell.add(17)), hash(cell.add(31)), hash(cell.add(53))).mul(0.5));
      const radius = width.mul(nodules).mul(hash(cell.add(71)).mul(0.65).add(0.35)).mul(lumps.add(1)).sub(PINCH);
      inside = max(inside, radius.sub(length(q.sub(centre)).mul(spacing)));
    }
  }
  const gangue = noise(p.mul(8.3).add(91)).sub(0.32 + 0.6 * richness);
  return max(-reach, min(inside, gangue.mul(-0.12 * spacing)));
}

/** A face of the ore, by its habit. */
export function oreFace({ point, pixel }: OrePlace, local: Vec3, { habit, grain, mix: [second, dark], rough, clear, sparkle, fresh }: MaterialLook): OreFace {
  const colors = fresh.map((hex) => {
    const { r, g, b } = new Color(hex);
    return vec3(r, g, b);
  });
  const mineral = (roll: Float): Vec3 => roll.lessThan(dark).select(colors[2], roll.lessThan(second + dark).select(colors[1], colors[0]));
  const mean = mix(mix(colors[0], colors[1], second), colors[2], dark);
  const near = smoothstep(0.3, 1.1, pixel.div(grain)).oneMinus().toVar();
  const shine = (glint: Float): Float => mix(float(rough), float(0.06), glint);

  if (habit === 'grains') {
    const broad = noise(point.mul(3.1).add(7)).mul(0.6).add(noise(point.mul(9.7).add(19)).mul(0.4));
    const coarse = noise(point.div(max(float(grain * 5), pixel.mul(2))));
    const speck = mix(float(0.5), noise(point.mul(41)).mul(0.6).add(noise(point.mul(83).add(3)).mul(0.4)), smoothstep(0.008, 0.03, pixel).oneMinus());
    const cell = oreCells(point.div(grain)).toVar();
    const large = oreCells(point.div(grain * 2.6).add(31)).toVar();
    const crystal = mineral(large.y.lessThan(0.3).select(large.z, cell.z)).mul(mix(float(0.82), float(1.16), cell.w));
    const settled = mean.mul(mix(float(0.8), float(1.2), coarse)).mul(mix(float(0.62), float(1.38), speck));
    return {
      color: mix(settled, crystal, near).mul(mix(float(0.78), float(1.18), smoothstep(0.25, 0.75, broad))),
      tilt: cell.yzw.sub(0.5).mul(0.55).mul(near),
      height: cell.w.sub(0.5).mul(grain * 0.12).mul(near),
      rough: shine(step(0.93, cell.y).mul(near).mul(sparkle))
    };
  }
  const bent = point.add(three(point, 7, [0, 9, 21]).sub(0.5).mul(grain * 0.8)).toVar();
  if (habit === 'crystals') {
    const cell = oreCells(bent.div(grain)).toVar();
    const fine = oreCells(bent.div(grain * 0.41).add(17)).toVar();
    const seam = smoothstep(float(0.02), pixel.div(grain).add(0.1), cell.x).oneMinus().toVar();
    const color = mix(mineral(cell.z), mineral(fine.z), 0.35).mul(mix(float(0.72), float(1.22), cell.w)).mul(mix(float(0.9), float(1.08), fine.y)).mul(seam.mul(near).mul(0.45).oneMinus());
    const settled = mean.mul(mix(float(0.75), float(1.2), noise(point.div(max(float(grain * 3), pixel.mul(2))))));
    return {
      color: mix(settled, color, max(near, 0.25)),
      tilt: cell.yzw.sub(0.5).mul(0.85).add(fine.yzw.sub(0.5).mul(0.3)).mul(near).mul(1 - 0.45 * clear),
      height: cell.w.sub(0.5).mul(0.16).sub(seam.mul(0.05)).mul(grain).mul(near),
      rough: shine(step(0.8, fine.y).mul(sparkle).mul(near))
    };
  }
  if (habit === 'glass') {
    const cell = oreCells(bent.div(grain)).toVar();
    const spring = fract(point.sub(cell.yzw.sub(0.5).mul(grain * 1.6)).div(grain).add(0.5)).sub(0.5).toVar();
    const away = length(spring).add(noise(point.mul(14)).mul(0.06)).toVar();
    const ripple = sin(away.mul(34)).mul(exp(away.mul(-3.2))).mul(smoothstep(0.16, 0.42, away)).toVar();
    const flow = noise(bent.mul(vec3(2, 11, 2)).div(grain * 5)).toVar();
    const color = mix(colors[0], colors[1], smoothstep(0.55, 0.8, flow).mul(Math.min(1, second * 2)));
    return {
      color: mix(color, colors[2], smoothstep(0.2, 0.45, flow).oneMinus().mul(Math.min(1, dark * 2))),
      tilt: cell.yzw.sub(0.5).mul(0.4).add(normalize(spring.add(1e-4)).mul(ripple).mul(0.32)).mul(near),
      height: ripple.mul(grain * 0.006).mul(near),
      rough: shine(step(0.96, cell.y).mul(sparkle))
    };
  }
  const frame = vec3(point.x.mul(0.96).add(point.z.mul(0.28)), point.y, point.z.mul(0.96).sub(point.x.mul(0.28))).div(grain).toVar();
  const roll = stoneRollsNode(floor(frame).add(5)).toVar();
  const part = stoneRollsNode(floor(frame.mul(3).add(0.5)).add(41)).toVar();
  const split = step(0.68, roll.y).mul(smoothstep(0.1, 0.35, pixel.div(grain)).oneMinus()).toVar();
  const facing = abs(local).toVar();
  // The edge that lies in the face itself is no seam.
  const seams = abs(fract(split.greaterThan(0.5).select(frame.mul(3).add(0.5), frame)).sub(0.5)).toVar();
  const across = (axis: 'x' | 'y' | 'z', others: Float): Float => facing[axis].greaterThanEqual(others).select(float(0), seams[axis]);
  const edge = max(across('x', max(facing.y, facing.z)), max(across('y', max(facing.x, facing.z)), across('z', max(facing.x, facing.y))));
  const line = smoothstep(pixel.div(grain).oneMinus().sub(0.54), float(0.5), edge).mul(near).mul(near).toVar();
  const tone = mix(roll.x, part.x, split).toVar();
  return {
    color: mineral(mix(roll.z, part.z, split.mul(0.6))).mul(mix(float(0.84), float(1.1), tone)).mul(line.mul(0.16).oneMinus()),
    tilt: mix(roll, part, split).sub(0.5).mul(0.22).mul(near),
    height: tone.mul(0.05).sub(line.mul(0.015)).mul(grain).mul(near),
    rough: shine(step(0.85, part.y).mul(sparkle).mul(near))
  };
}

/** Colour from inside a clear body: planes and flaws that shift behind the face as the eye moves. */
export function oreInside({ point, eye, pixel }: OrePlace, local: Vec3, surface: Vec3, { grain, clear, fresh }: MaterialLook): Vec3 {
  const [body, bright, deep] = fresh.map((hex) => {
    const { r, g, b } = new Color(hex);
    return vec3(r, g, b);
  });
  const ray = refract(eye.negate(), local, float(0.68)).toVar();
  const thin = pow(clamp(dot(eye, local), 0, 1).oneMinus(), 2.5);
  let light: Float = float(0);
  let flaw: Float = float(0);
  for (const layer of [1, 2]) {
    const inner = point.add(ray.mul(grain * (layer * 1.15 - 0.55))).toVar();
    const cell = oreCells(inner.div(grain * 1.45).add(layer * 11)).toVar();
    const dim = 1 - 0.35 * (layer - 1);
    // Specks and bubbles caught in the body.
    const speck = oreCells(inner.div(grain * 0.3).add(53)).toVar();
    light = light.add(cell.w.sub(0.35).mul(dim * 0.8)).sub(step(0.9, speck.y).mul(smoothstep(0.1, 0.4, speck.x)).mul(0.55 * dim));
    flaw = flaw.add(smoothstep(float(0), pixel.div(grain).add(0.05), cell.x).oneMinus().mul(step(0.45, cell.y)).mul(dim * 0.5));
  }
  const tone = clamp(light.mul(0.75).add(thin.mul(0.5)).add(0.42), 0, 1).toVar();
  let color: Vec3 = mix(mix(deep, body, smoothstep(0, 0.55, tone)), bright, smoothstep(0.55, 1, tone));
  color = mix(color, bright.mul(1.15), clamp(flaw, 0, 1).mul(0.55));
  return mix(surface, color, clear * 0.85);
}

/**
 * Ore where veins come out of the rock, or a rock that is one material through and through.
 * Gives the share of the face that it has changed, for hosts that lay the ore over a rock of their own.
 */
export function layOre(face: RockFace, { local }: Pick<RockSite, 'local'>, place: OrePlace, { look, host, vein, tarnish }: StoneOre): Float {
  const { point, kind, pixel } = place;
  const { cover, coat, stain, skin, metal, clear, glow } = look;
  const skinTone = new Color(skin);
  const rusty = vec3(skinTone.r, skinTone.g, skinTone.b);
  const ragged = noise(point.mul(43)).mul(0.6).add(noise(point.mul(117)).mul(0.4)).toVar();
  const solid = step(1.5, kind).toVar();
  // Homes and other bodies without a place in the field stay as they are.
  const bears = step(0.5, kind).toVar();
  let share: Float;
  let changed: Float = float(0);
  if (host !== undefined && vein !== undefined) {
    // Weather eats into the edge of a vein unevenly, and carries its colour out into the rock.
    const eaten = noise(point.mul(11).add(3)).mul(0.6).add(noise(point.mul(27).add(8)).mul(0.4)).sub(0.5);
    const depth = oreDepth(point, 0, vein).add(ragged.sub(0.5).mul(0.014)).add(eaten.mul(vein.spacing * 0.045)).toVar();
    const soft = max(float(EDGE), pixel.mul(0.75)).toVar();
    share = max(smoothstep(soft.negate(), soft, depth), solid).mul(bears).toVar();
    const runs = noise(point.mul(vec3(9, 1.1, 9)).add(13)).mul(0.6).add(noise(point.mul(5).add(29)).mul(0.4)).toVar();
    const halo = exp(min(depth, 0).mul(mix(float(34), float(9), smoothstep(0.4, 0.75, runs)))).mul(smoothstep(0.28, 0.62, runs)).mul(stain * tarnish).mul(bears.sub(solid));
    face.color = mix(face.color, rusty.mul(lumaOf(face.color).mul(1.9).add(0.35)), halo.mul(0.8));
    const rim = smoothstep(soft.negate().sub(0.02), float(-0.002), depth).mul(share.oneMinus()).mul(bears).toVar();
    face.color = face.color.mul(rim.mul(0.5).oneMinus()).toVar();
    face.height = face.height.sub(rim.mul(0.004));
    changed = max(halo.mul(0.8), rim.mul(0.5));
  } else {
    const bare = noise(point.mul(1.7).add(3)).mul(0.55).add(noise(point.mul(6.3).add(7)).mul(0.3)).add(ragged.mul(0.15));
    share = max(coat > 0.001 ? smoothstep(0.98 - coat, 1.08 - coat, bare.add(0.06)) : float(0), solid).mul(bears).toVar();
  }
  const reach = Math.min(1, cover * tarnish);
  const dressed = (): readonly [Vec3, Vec3, Vec3] => {
    const ore = oreFace(place, local, look);
    const surface = clear > 0 ? oreInside(place, local, ore.color, look) : ore.color;
    const sheltered = face.open.oneMinus().mul(0.5).add(float(0.5).sub(face.relief).mul(0.35));
    const dull = noise(point.mul(5.7).add(61)).mul(0.45).add(noise(point.mul(19).add(5)).mul(0.3)).add(ragged.mul(0.25)).add(sheltered);
    const tarnished = (reach > 0.001 ? smoothstep(0.86 - 0.8 * reach, 1.04 - 0.8 * reach, dull.add(0.12)) : float(0)).toVar();
    const blotch = smoothstep(0.25, 0.75, noise(point.mul(3.3).add(37)).mul(0.6).add(noise(point.mul(12).add(11)).mul(0.4)));
    const weathered = rusty.mul(mix(float(0.55), float(1.3), ragged)).mul(mix(float(0.45), float(1.35), blotch));
    // The grain of the skin's own scan ties ore and rock together.
    const color = mix(surface, weathered, tarnished.mul(0.94)).mul(mix(float(1), face.relief.mul(0.76).add(0.62), 0.6 * (1 - clear * 0.7)));
    return [color, ore.tilt, vec3(ore.height, ore.rough, tarnished)];
  };
  // Most of a rock that bears veins shows no ore. What takes derivatives is known before the branch.
  const known = step(0, pixel.add(abs(place.eye.x)));
  const [color, tilt, { x: height, y: rough, z: tarnished }] = host === undefined ? dressed() : whereShown(share.mul(known), dressed());
  const clean = tarnished.oneMinus().toVar();
  const polished = clean.mul(share).mul(look.habit === 'grains' ? 0.4 : 0.92).toVar();
  face.color = mix(face.color, color, share).toVar();
  face.roughness = mix(face.roughness, mix(rough.add(0.1), float(0.86), tarnished), share);
  const kept = face.tilt.mul(polished.oneMinus()).toVar();
  face.tilt = mix(kept, tilt.mul(tarnished.mul(0.6).oneMinus()).add(kept.mul(0.35)), share);
  face.height = face.height.mul(polished.oneMinus()).add(height.add(0.004).add(ragged.mul(0.004).mul(polished.oneMinus())).mul(share));
  face.metal = share.mul(clean).mul(metal);
  face.shine = max(face.shine, share.mul(tarnished.mul(0.85).oneMinus()));
  face.glow = face.glow.add(color.mul(share).mul(tarnished.mul(0.8).oneMinus()).mul(mix(float(0.3), float(1.1), lumaOf(color))).mul(glow));
  return max(changed, share);
}

/** Nothing of the ore shows through moss, dust or snow. */
export function coverOre(face: RockFace): void {
  const seen = max(face.moss, face.cover).oneMinus();
  face.metal = face.metal.mul(seen);
  face.shine = face.shine.mul(seen);
  face.glow = face.glow.mul(seen);
}

