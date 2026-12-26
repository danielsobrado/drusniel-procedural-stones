import type * as THREE from 'three';
import {
  abs, cameraPosition, clamp, dot, exp2, float, floor, fract, fwidth, length, log2, max, min, mix, normalize, positionWorld, pow, refract, smoothstep, step, texture, vec2, vec3
} from 'three/tsl';
import { DRESSING_CONFIG } from '../../config/dressingConfig';
import { PACK_CONFIG } from '../../config/packConfig';
import type { StoneSheeting } from '../../world/stones/StoneSheeting';
import { SHEET_FIELD } from '../../world/stones/StoneSheeting';
import type { StoneCarpet, StonePatina } from '../../world/stones/StonePatinaShader';
import type { StoneDust, StoneIce, StonePaint, StoneSnow, StoneVeins } from '../../world/stones/StoneLayerShader';
import type { StoneSurfaceTexture } from '../../world/stones/StoneTextureShader';
import type { Float, RockFace, RockSite, Vec3 } from './rockFace';
import { mossColorNode, mossSignalNode, rosettes, scanNodes, stoneNoiseNode as noise, whereShown } from './stoneNodes';

const SNOW = [0.82, 0.87, 0.92] as const;
const { nodes: SETTINGS } = PACK_CONFIG;

export const LUMA = [0.2126, 0.7152, 0.0722] as const;
export const lumaOf = (color: Vec3): Float => dot(color, vec3(...LUMA));
const colorOf = ({ r, g, b }: THREE.Color): Vec3 => vec3(r, g, b);
const tinted = (color: readonly [number, number, number], share: Float): Vec3 => mix(vec3(1), vec3(...color), share);

export function layScan(face: RockFace, { point, local }: RockSite, surface: StoneSurfaceTexture): void {
  const scan = scanNodes(point, local, surface);
  face.color = face.color.mul(scan.color).mul(scan.shade).toVar();
  face.roughness = mix(face.roughness, scan.roughness, Math.min(1, surface.strength));
  face.relief = scan.relief.toVar();
  face.tilt = scan.tilt;
}

export function layPaint(face: RockFace, { point, normal, level, edge }: RockSite, paint: StonePaint): void {
  const shade = smoothstep(0, 0.8, clamp(level, 0, 1)).oneMinus().mul(paint.gradient);
  face.color = face.color.mul(mix(vec3(1), mix(vec3(0.42), vec3(0.52, 0.37, 0.31), paint.warmth), shade));
  const facing = normal.y.mul(0.6).add(normal.x.mul(0.28)).sub(normal.z.mul(0.12));
  face.color = face.color.mul(mix(vec3(1), mix(vec3(0.84, 0.81, 0.82), vec3(1.09, 1.1, 1.1), facing.mul(0.5).add(0.5)), paint.facets));
  const stroke = point.mul(vec3(2.1, 0.9, 2.1));
  const brush = noise(stroke).mul(0.6).add(noise(stroke.mul(2.7).add(4)).mul(0.4));
  face.color = face.color.mul(smoothstep(0.25, 0.75, brush).sub(0.5).mul(0.3 * paint.brush).add(1)).toVar();
  if (paint.mottle + paint.chips > 0) {
    const [broad, middle, fine] = [noise(point.mul(1.1).add(11)), noise(point.mul(3.4).add(3)).toVar(), noise(point.mul(13)).toVar()];
    const mottle = smoothstep(0.2, 0.8, broad).sub(0.5).mul(0.3).add(middle.sub(0.5).mul(0.2)).add(fine.sub(0.5).mul(0.09));
    const limit = mix(0.55, 0.22, smoothstep(0.25, 0.75, middle.mul(0.6).add(fine.mul(0.4)))).toVar();
    const broken = smoothstep(0.4, 0.56, noise(point.mul(2.7).add(71)).mul(0.7).add(fine.mul(0.3)));
    const chip = smoothstep(limit, limit.add(0.22), clamp(edge.div(Math.max(paint.edges, 0.05)), 0, 1)).mul(mix(float(1), broken, paint.breaks));
    face.color = face.color.mul(mottle.mul(paint.mottle).add(1)).toVar();
    face.color = mix(face.color, face.color.mul(1.25).add(0.05), chip.mul(paint.chips)).toVar();
  }
}

export function layVeins(face: RockFace, { point }: RockSite, { amount, scale, width, glow, color }: StoneVeins): void {
  const p = point.mul(scale).toVar();
  const warp = vec3(noise(p.mul(0.9).add(3.1)), noise(p.mul(0.9).add(17.7)), noise(p.mul(0.9).add(41.3)));
  const bent = p.add(warp.mul(1.6)).toVar();
  const ridge = abs(noise(bent).sub(0.5)).mul(2);
  const fine = abs(noise(bent.mul(2.3).add(9)).sub(0.5)).mul(2);
  const patch = smoothstep(1 - amount, 1.25 - amount, noise(p.mul(0.45).add(23)).mul(0.8).add(0.2));
  const vein = max(smoothstep(width * 0.35, width, ridge).oneMinus(), smoothstep(width * 0.2, width * 0.6, fine).oneMinus().mul(0.6)).mul(patch).toVar();
  face.color = mix(face.color, colorOf(color), vein.mul(0.9)).toVar();
  face.roughness = mix(face.roughness, float(0.32), vein);
  face.glow = colorOf(color).mul(vein.mul(glow));
}

/** Ice is lit from within: what lies behind a face shifts as the eye moves past it. */
export function layIce(face: RockFace, { point, normal, level }: RockSite, { amount, depth, cracks, rim, rock, color }: StoneIce): void {
  const eye = normalize(cameraPosition.sub(positionWorld)).toVar();
  const ray = refract(eye.negate(), normal, float(0.76)).toVar();
  const pixel = length(fwidth(positionWorld));
  const milk = noise(point.mul(vec3(0.9, 0.5, 0.9)).add(5)).mul(0.6).add(noise(point.mul(vec3(2.6, 1.4, 2.6)).add(17)).mul(0.4)).toVar();
  let crack: Float = float(0);
  let dark: Float = float(0);
  for (const layer of [1, 2, 3]) {
    const inner = point.add(ray.mul(depth * 0.3 * layer)).toVar();
    const stray = vec3(noise(inner.mul(1.7).add(3)), noise(inner.mul(1.7).add(11)), noise(inner.mul(1.7).add(29))).sub(0.5);
    const sheet = abs(noise(inner.add(stray.mul(0.7)).mul(vec3(0.75, 0.42, 0.75)).add(layer * 7)).sub(0.5));
    const line = smoothstep(float(0.004), pixel.mul(0.8).add(0.012 + 0.006 * layer), sheet).oneMinus();
    crack = max(crack, line.mul(1 - 0.27 * layer).mul(smoothstep(0.35, 0.6, noise(inner.mul(0.8).add(43)))));
    dark = dark.add(noise(inner.mul(vec3(0.8, 0.55, 0.8)).add(71)).sub(0.5).mul(0.6));
  }
  const thin = pow(clamp(dot(normal, eye), 0, 1).oneMinus(), 2).toVar();
  const blue = colorOf(color);
  const pale = mix(blue, vec3(0.82, 0.93, 0.98), 0.72);
  const tone = clamp(dot(normal, vec3(0.21, 0.15, 0.12)).add(0.36).add(dark.mul(0.6)).add(milk.sub(0.5).mul(0.4)).add(level.mul(0.16)), 0, 1).toVar();
  let body: Vec3 = mix(blue.mul(vec3(0.16, 0.3, 0.42)), blue, smoothstep(0.1, 0.6, tone));
  body = mix(body, pale, smoothstep(0.55, 1, tone).mul(0.7));
  body = mix(body, pale, thin.mul(rim));
  body = mix(body, vec3(0.86, 0.95, 1), crack.mul(cracks));
  const grain = clamp(lumaOf(face.color).mul(2.4).add(0.45), 0.6, 1.35);
  const bed = noise(point.mul(vec3(0.55, 0.8, 0.55)).add(91)).mul(0.75).add(milk.mul(0.25)).add(0.12);
  const share = (rock <= 0.001 ? float(1) : smoothstep(rock - 0.06, rock + 0.05, bed)).mul(amount).toVar();
  face.color = mix(face.color, body.mul(grain), share).toVar();
  face.roughness = mix(face.roughness, mix(float(0.16), float(0.5), milk), share);
  face.shine = max(face.shine, share);
  face.glow = face.glow.add(blue.mul(thin.mul(0.2).add(tone.mul(0.12)).add(0.05)).mul(share.mul(0.55)));
}

/** Joints of old granite, drawn where the mesh was stepped along them. */
export function layJoints(face: RockFace, { body, pixel, bedding }: RockSite, { thickness, wander, sag, centre, tilt, open: opened }: StoneSheeting): void {
  const { broad, stray, presence, lip, sagLimit, edge } = SHEET_FIELD;
  const away = body.xz.sub(vec2(...centre)).toVar();
  const phase = body.y.add(min(float(sagLimit), dot(away, away)).mul(sag)).add(dot(body.xz, vec2(...tilt)))
    .add(noise(body.div(broad.period)).sub(0.5).mul(broad.drop)).div(thickness).toVar();
  const base = floor(phase).toVar();
  let [recess, below, wide, line]: Float[] = [float(0), float(9), float(0), float(9)];
  for (const up of [0, 1, 2]) {
    const index = base.add(up);
    const drop = index.sub(phase).add(noise(vec3(body.x.div(stray.period), index.mul(stray.step), body.z.div(stray.period))).sub(0.5).mul(2 * wander)).toVar();
    const least = presence.reach - opened * presence.span;
    const open = smoothstep(least - presence.soft, least + presence.soft,
      noise(vec3(body.x.div(presence.period).add(presence.shift), index.mul(presence.step), body.z.div(presence.period)))).toVar();
    const lips = noise(vec3(body.x.div(lip.period), index.mul(lip.step).add(lip.shift), body.z.div(lip.period)));
    const fall = drop.lessThan(0).select(smoothstep(-edge, 0, drop), max(0, drop.div(1.1).oneMinus()));
    line = min(line, abs(drop).add(open.oneMinus().mul(0.7)));
    recess = max(recess, open.mul(lips.add(0.25)).mul(fall).mul(fall));
    const nearer = open.greaterThan(0.15).and(drop.greaterThanEqual(0)).and(drop.lessThan(below)).toVar();
    wide = nearer.select(open, wide).toVar();
    below = nearer.select(drop, below).toVar();
  }
  // Fallen blocks have left their bed; a negative bedding marks them.
  const bed = step(-0.5, bedding);
  const width = max(float(0.05), pixel.div(thickness).mul(1.1)).mul(noise(body.mul(4.3)).mul(0.8).add(0.6)).toVar();
  const drawn = smoothstep(width.mul(0.3), width.mul(1.3), line).oneMinus().mul(bed).mul(smoothstep(0.25, 0.6, noise(body.mul(vec3(0.9, 2, 0.9)).add(5)))).toVar();
  face.ledge = clamp(recess.mul(1.3), 0, 1).mul(bed).toVar();
  face.color = face.color.mul(mix(float(1), float(0.3), drawn)).mul(mix(float(1), float(0.8), smoothstep(0, 0.3, below).oneMinus().mul(wide).mul(bed))).toVar();
  face.open = face.open.mul(drawn.mul(0.7).oneMinus()).toVar();
  face.height = face.height.sub(drawn.mul(0.02));
}

export function layPatina(face: RockFace, { point, up, pixel }: RockSite, patina: StonePatina): void {
  const place = point.div(patina.scale).toVar();
  const broad = noise(place.mul(0.5)).mul(0.6).add(noise(place.mul(1.7).add(5)).mul(0.4)).toVar();
  const fine = noise(place.mul(6.1).add(11)).toVar();
  // Grain a few pixels wide whatever the distance, blended between octaves.
  const octave = max(log2(max(pixel, 1e-5).mul(1.3)), -8.5).toVar();
  const frequency = exp2(floor(octave).negate()).toVar();
  const middle = noise(point.mul(frequency).mul(0.5).add(7)).toVar();
  face.grain = mix(noise(point.mul(frequency)).mul(0.55).add(middle.mul(0.45)), middle.mul(0.55).add(noise(point.mul(frequency).mul(0.25).add(13)).mul(0.45)), fract(octave)).toVar();
  const grit = face.grain.sub(0.5).mul(patina.grit).toVar();
  const tone = mix(vec3(0.44, 0.41, 0.38), vec3(1.3, 1.25, 1.14), smoothstep(0.28, 0.72, broad.mul(0.75).add(fine.mul(0.25)).add(grit.mul(0.3))));
  face.color = face.color.mul(mix(vec3(1), tone, patina.stain)).mul(clamp(grit.mul(1.9).add(1), 0.3, 1.7)).mul(smoothstep(0.16, 0.3, grit.negate()).mul(0.35).oneMinus()).toVar();
  face.height = face.height.add(grit.mul(clamp(pixel.mul(1.1), 0.0004, 0.01)));
  face.roughness = mix(face.roughness, float(0.96), patina.grit);

  if (patina.cracks > 0) {
    const hairline = (from: Vec3, scale: number): Float => {
      const p = from.mul(vec3(0.32, 2.1, 0.32).mul(scale)).toVar();
      const ridge = abs(noise(p.add(noise(p.mul(2.1).add(5)).mul(0.55))).sub(0.5));
      const width = pixel.mul(scale * 0.9).add(0.018).toVar();
      return smoothstep(width.mul(0.4), width, ridge).oneMinus()
        .mul(smoothstep(0.45, 0.62, noise(p.mul(0.7).add(31)))).mul(smoothstep(0.12, 0.4, pixel.mul(scale)).oneMinus());
    };
    const lines = max(hairline(point, 1.6 / patina.scale), hairline(point.add(9), 3.9 / patina.scale).mul(0.8)).mul(patina.cracks).toVar();
    face.color = face.color.mul(lines.mul(0.8).oneMinus());
    face.height = face.height.sub(lines.mul(0.004));
  }

  if (patina.zones > 0) {
    const zone = point.mul(vec3(1, 0.75, 1)).div(patina.scale).toVar();
    const edge = fine.sub(0.5).mul(0.12).add(noise(zone.mul(14)).sub(0.5).mul(0.14)).add(grit.mul(0.16)).toVar();
    const pale = smoothstep(0.5, 0.66, noise(zone.mul(0.62).add(83)).mul(0.6).add(noise(zone.mul(2.1).add(61)).mul(0.4)).add(edge)).toVar();
    const water = smoothstep(0.52, 0.76, noise(zone.mul(vec3(0.9, 0.28, 0.9)).add(29)).mul(0.7).add(noise(zone.mul(vec3(3.7, 0.7, 3.7)).add(7)).mul(0.3)).add(edge.mul(0.7)).add(face.ledge.mul(0.08)));
    face.color = mix(face.color, vec3(0.93, 0.98, 0.9).mul(lumaOf(face.color).mul(0.6).add(0.2)), pale.mul(patina.zones * 0.6));
    face.color = face.color.mul(mix(float(1), float(0.46), water.mul(pale.mul(0.6).oneMinus()).mul(patina.zones)));
  }

  const rust = smoothstep(0.52, 0.74, noise(place.mul(0.9).add(31)).mul(0.65).add(fine.mul(0.35)));
  face.color = face.color.mul(tinted([1.16, 0.78, 0.5], rust.mul(patina.iron))).toVar();
  if (patina.crust > 0) {
    const crust = smoothstep(0, 0.1, noise(place.mul(1.3).add(53)).mul(0.55).add(fine.mul(0.25)).add(noise(place.mul(17)).mul(0.2)).add(max(up, 0).mul(0.06)).add(grit.mul(0.35)).add(patina.crust * 0.3 - 0.74)).toVar();
    face.color = mix(face.color, vec3(0.88, 0.94, 0.83).mul(lumaOf(face.color).mul(0.75).add(0.13)), crust.mul(0.62)).toVar();
    face.height = face.height.add(crust.mul(0.0015));
  }
  const path = noise(place.mul(vec3(5.3, 0.45, 5.3))).mul(0.68).add(noise(place.mul(vec3(17, 0.9, 17))).mul(0.32));
  const drip = smoothstep(0.5, 0.8, path.add(broad.sub(0.5).mul(0.7)).add(grit.mul(0.4))).mul(smoothstep(0.35, 0.8, abs(up).oneMinus())).mul(patina.streaks);
  face.color = face.color.mul(tinted([0.3, 0.29, 0.28], drip));
  const hollow = smoothstep(0.12, 0.5, face.relief).oneMinus();
  const shade = clamp(face.open.oneMinus().mul(0.85).add(hollow.mul(0.4)), 0, 1).mul(patina.cavity);
  face.color = face.color.mul(tinted([0.36, 0.33, 0.3], min(shade, 0.95))).toVar();
}

/** Crusts and discs of lichen, and moss with its cushions. */
export function layGrowth(face: RockFace, site: RockSite, carpet: StoneCarpet): void {
  const { point, up, pixel, occlusion, mantle, moss } = site;
  if (carpet.lichen > 0) {
    const [pale, grey, , dark] = carpet.lichenColors.map(colorOf);
    const p = point.div(carpet.rosetteSize).toVar();
    const light = smoothstep(-0.5, 0.15, up).mul(face.open.mul(0.6).add(0.4)).toVar();
    const crust = smoothstep(0.5, 0.62, noise(p.mul(0.6).add(9)).mul(0.55).add(noise(p.mul(3.1).add(4)).mul(0.45)).add((carpet.lichen - 0.5) * 0.12));
    face.color = mix(face.color, dark, crust.mul(light).mul(carpet.lichen * 0.7)).toVar();
    const colony = smoothstep(0.62 - carpet.lichen * 0.5, 0.85 - carpet.lichen * 0.4, noise(p.mul(0.23).add(71)));
    const soft = pixel.div(carpet.rosetteSize).mul(2.5).add(0.08).toVar();
    const lobes = noise(p.mul(4)).sub(0.5).mul(1.1).add(noise(p.mul(11)).sub(0.5).mul(0.6)).toVar();
    const disc = rosettes(p, colony.mul(0.3 + carpet.lichen), lobes).toVar();
    const folded = smoothstep(0.04, 0.34, abs(noise(p.mul(11).add(lobes.mul(2))).sub(0.5)).mul(2)).toVar();
    // Nothing grows between the colonies, which is most of a rock. The size of a pixel is known before the branch.
    const [tone, { x: mask, y: folds }] = whereShown(colony.mul(light).mul(step(0, soft)), [
      disc.y.lessThan(0.62).select(pale, grey).mul(mix(float(0.55), float(1.08), folded)),
      vec3(smoothstep(soft.oneMinus(), soft.add(1), disc.x).oneMinus().mul(light), folded, 0),
      vec3(0)
    ]);
    face.color = mix(face.color, tone, mask.mul(0.94)).toVar();
    face.height = face.height.add(mask.mul(folds.mul(0.65).add(0.35)).mul(carpet.rosetteSize * 0.035));
  }
  if (carpet.cover > 0) {
    const pile = clamp(mantle, 0, 1).toVar();
    const flat = smoothstep(0.02, 0.045, carpet.thickness).mul(pile.mul(-0.75).add(1)).oneMinus();
    const frayed = float(0.5).sub(face.relief).mul(0.25).add(face.grain.sub(0.5).mul(0.35 + 0.75 * carpet.patchiness)).mul(flat);
    const signal = mix(
      mossSignalNode(point, up, occlusion, carpet).add(face.ledge.mul(carpet.ledges)).add(noise(point.mul(23)).sub(0.5).mul(0.12)).add(frayed),
      float(0.6), pile
    ).toVar();
    const mask = smoothstep(...SETTINGS.moss, signal).mul(smoothstep(0, 0.05, moss)).toVar();
    const halo = smoothstep(-0.55, 0.02, signal).mul(mask.oneMinus()).mul(smoothstep(0, 0.001, moss));
    face.color = mix(face.color, mix(face.color.mul(vec3(0.55, 0.52, 0.36)), colorOf(carpet.mossColors.deep), 0.35), halo.mul(0.85)).toVar();
    face.color = mix(face.color, whereShown(mask.mul(step(0, pixel)), [mossColorNode(point, pixel, up, face.open, pile, carpet), vec3(0), vec3(0)])[0], mask).toVar();
    face.roughness = mix(face.roughness, float(1), mask);
    face.tilt = face.tilt.mul(mask.mul(0.85).oneMinus());
    face.height = mix(face.height, mask.mul(noise(point.div(DRESSING_CONFIG.moss.cushionSize).add(3)).mul(0.9).add(0.35)).mul(carpet.thickness), mask);
    face.moss = mask;
  }
}

export function layDust(face: RockFace, { up, bluff }: RockSite, { amount, coverage }: StoneDust, ground?: Vec3): void {
  const edge = 1.15 + (0.1 - 1.15) * coverage;
  const signal = up.sub(bluff).add(float(0.5).sub(face.relief).mul(0.7)).add(noise(positionWorld.mul(3.1)).sub(0.5).mul(0.5));
  const dust = smoothstep(edge, edge + 0.35, signal).mul(amount).toVar();
  face.color = mix(face.color, ground ?? vec3(0.24, 0.19, 0.13), dust.mul(0.85)).toVar();
  face.roughness = mix(face.roughness, float(0.96), dust);
  face.tilt = face.tilt.mul(dust.mul(0.6).oneMinus());
  face.cover = dust;
}

/** What `createGroundContact` gives. */
export type GroundUniforms = Readonly<Record<string, THREE.IUniform>>;

export function groundColor({ uFloorColor, uFloorTile, uFloorBrightness }: GroundUniforms): Vec3 {
  return texture(uFloorColor.value as THREE.Texture, positionWorld.xz.div(uFloorTile.value as number)).rgb.mul(uFloorBrightness.value as number);
}

/** Ground creeps up the foot of the rock and shades it. */
export function layGround(face: RockFace, { up }: RockSite, uniforms: GroundUniforms): void {
  const number = (name: string): number => uniforms[name].value as number;
  const { x, y } = uniforms.uFloorOrigin.value as THREE.Vector2;
  const extent = number('uFloorExtent');
  const place = positionWorld.xz.sub(vec2(x, y)).div(2 * extent).add(0.5).toVar();
  const inside = step(max(abs(place.x.sub(0.5)), abs(place.y.sub(0.5))), 0.49).toVar();
  const above = positionWorld.y.sub(texture(uniforms.uFloorField.value as THREE.Texture, place).r).toVar();
  const reach = number('uFloorBlendHeight');
  const ragged = noise(positionWorld.mul(5.3)).mul(0.6).add(noise(positionWorld.mul(13)).mul(0.4)).sub(0.5);
  const edge = above.add(ragged.mul(reach * 1.3)).add(face.relief.sub(0.5).mul(reach * 0.8));
  const coat = smoothstep(0, Math.max(reach, 0.001), edge).oneMinus().mul(inside).mul(smoothstep(-0.55, 0.1, up)).mul(number('uFloorBlendStrength')).mul(face.moss.oneMinus()).toVar();
  const grip = clamp(lumaOf(face.color).mul(3.2).add(0.45), 0.72, 1.28);
  face.color = mix(face.color, groundColor(uniforms).mul(grip), coat);
  face.roughness = mix(face.roughness, float(0.95), coat);
  face.color = face.color.mul(smoothstep(0, 0.55, above).oneMinus().mul(inside).mul(number('uFloorOcclusion') * 0.6).oneMinus()).toVar();
}

export function layWater(face: RockFace, { wet }: RockSite): void {
  face.color = face.color.mul(mix(float(1), float(SETTINGS.wetDarken), wet)).toVar();
}

export function laySnow(face: RockFace, { normal, up: raw, bluff, pixel, mantle }: RockSite, { amount, tatter, patchSize, cling, dust, wind, thickness }: StoneSnow): void {
  // Snow goes by the slope of the place, not of a single face.
  const up = raw.sub(bluff).toVar();
  const facing = dot(normal.xz, vec2(wind.x, wind.y)).toVar();
  const [lee, scour] = [clamp(facing, 0, 1), clamp(facing.negate(), 0, 1)];
  const hollow = float(0.5).sub(face.relief).toVar();
  const sheltered = step(mantle, -5);
  const trodden = step(mantle, -2.5).sub(sheltered);
  let cap: Float;
  let tone: Vec3 = vec3(...SNOW);
  if (tatter > 0) {
    // Patches are drawn out down the wind and fray into streaks that follow the grain.
    const along = vec3(wind.x, -0.75, wind.y).mul(0.8);
    const drawn = positionWorld.sub(along.mul(dot(positionWorld, along)).mul(0.7)).div(patchSize).toVar();
    const place = drawn.add(vec3(noise(drawn.mul(1.3).add(7)), noise(drawn.mul(1.3).add(19)), noise(drawn.mul(1.3).add(37))).sub(0.5).mul(0.6)).toVar();
    const broad = noise(place.mul(1.4)).mul(0.65).add(noise(place.mul(3.7).add(3)).mul(0.35));
    const streaks = noise(place.mul(9).add(5)).mul(0.6).add(noise(place.mul(21).add(11)).mul(0.4)).toVar();
    // Detail finer than a few pixels would only sparkle.
    const near = smoothstep(0.012, 0.05, pixel.div(patchSize)).oneMinus();
    const crisp = smoothstep(0.003, 0.012, pixel).oneMinus();
    const hold = hollow.mul(0.12).mul(crisp).add(face.ledge.mul(0.42)).add(face.open.oneMinus().mul(0.16)).mul(cling);
    const lying = smoothstep(0, 0.4, up).toVar();
    const inside = smoothstep(-0.05, 1, up).add(scour.mul(0.06)).sub(lee.mul(0.04)).add(hold.mul(lying))
      .add(broad.sub(0.5).mul(1.1).add(streaks.sub(0.5).mul(0.3).mul(near)).mul(tatter)).sub(1.5 + (0.45 - 1.5) * amount).toVar();
    const soft = mix(float(0.09), float(0.035), near).toVar();
    const holds = smoothstep(0.02, 0.22, up).toVar();
    cap = smoothstep(soft.negate(), soft, inside).mul(holds);
    cap = max(cap, smoothstep(-0.22, 0, inside).mul(holds).mul(smoothstep(0.45, 0.7, streaks).mul(0.3).add(0.12)));
    if (dust > 0) {
      // Fine snow sifts into every hollow, thick below a drift and drawn out downwards over steep rock.
      const sift = noise(positionWorld.mul(vec3(5, 0.8, 5)).add(3)).mul(0.6).add(noise(positionWorld.mul(vec3(17, 2.6, 17))).mul(0.4));
      const grains = mix(float(0.5), noise(positionWorld.mul(34)), crisp);
      const settle = up.add(sift.sub(0.5).mul(1.1)).add(hollow.mul(0.7).mul(crisp)).add(face.ledge.mul(0.3)).add(face.open.oneMinus().mul(0.2))
        .add(grains.sub(0.5).mul(0.25)).add(smoothstep(-0.5, 0, inside).mul(0.2));
      cap = max(cap, smoothstep(0.42, 1.15, settle).mul(smoothstep(-0.1, 0.25, up)).mul(0.85 * dust));
    }
    face.height = mix(face.height, float(0), cap).add(smoothstep(soft.negate(), 0.2, inside).mul(holds).mul(crisp.mul(0.6).add(0.4)).mul(thickness));
    // The crust stands above the rock: it shades the stone below and is bluer at its own rim.
    face.color = face.color.mul(smoothstep(-0.14, soft.negate(), inside).mul(holds).mul(0.45).oneMinus());
    const rim = smoothstep(0, soft, inside).mul(smoothstep(soft, 0.24, inside).oneMinus()).mul(clamp(mantle.negate(), 0, 1).oneMinus());
    tone = tone.mul(tinted([0.72, 0.79, 0.9], rim)).mul(mix(vec3(0.62, 0.72, 0.88), vec3(1), smoothstep(-0.2, 0.6, raw)));
  } else {
    const drift = noise(positionWorld.mul(2.3)).mul(0.65).add(noise(positionWorld.mul(7.9)).mul(0.35)).sub(0.5);
    const start = float(0.58 + (1 - amount) * 0.36).sub(lee.mul(0.1)).add(scour.mul(0.09)).toVar();
    cap = smoothstep(start, start.add(SETTINGS.snow), up.add(hollow.mul(0.45)).add(drift.mul(0.38))).mul(Math.min(1, amount * 5));
  }
  // Layers of snow are marked in the mesh; trodden ground is kept clear.
  const layer = clamp(mantle.negate(), 0, 1).mul(trodden.oneMinus()).mul(sheltered.oneMinus());
  // Where the layer thins out it ends in a frayed line of its own, whatever its triangles.
  const fringe = clamp(mantle.negate().sub(1), 0, 1).mul(layer);
  const frill = noise(positionWorld.mul(3.7).add(11)).mul(0.5).add(noise(positionWorld.mul(9)).mul(0.32)).add(noise(positionWorld.mul(24)).mul(0.18));
  face.lost = fringe.sub(frill.mul(0.85)).sub(0.2);
  const lies = max(cap.mul(trodden.mul(0.94).oneMinus()).mul(sheltered.oneMinus()), layer).toVar();
  face.color = mix(face.color, tone, lies).toVar();
  face.roughness = mix(face.roughness, float(0.72), lies);
  face.tilt = face.tilt.mul(lies.mul(0.85).oneMinus());
  face.glow = face.glow.mul(lies.oneMinus());
  face.cover = max(face.cover, lies);
}
