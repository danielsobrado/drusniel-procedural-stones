import { MeshBasicNodeMaterial, Vector4, type Node } from 'three/webgpu';
import {
  Break, Fn, If, Loop, attribute, cameraPosition, cos, cross, dot, exp, float, floor, fract, length, max, min, mix, normalGeometry, normalize, positionGeometry,
  positionWorld, pow, reflect, refract, sin, smoothstep, uniformArray, varying, vec2, vec3, vec4
} from 'three/tsl';
import { MOST_FACES } from '../../world/crystal/CrystalForm';
import { crystalSpecies, type CrystalPart } from '../crystals';
import type { Float, Vec2, Vec3, Vec4 } from './rockFace';

/** The light of the place that crystals stand in, as its host knows it. All directions are in world space. */
export interface CrystalLight {
  /** Light that falls on a dull face with this normal. */
  readonly fall: (normal: Vec3) => Vec3;
  /** What lies in a direction: the walls or the sky, without detail. Is asked inside a loop, so it may not sample textures. */
  readonly around: (direction: Vec3) => Vec3;
  /** Lamps or openings that glint in the faces: the way to each, and its strength at the crystal. */
  readonly glints?: readonly { readonly direction: Vec3; readonly light: Vec3 }[];
  /** Air between the crystal and the eye. */
  readonly air?: (light: Vec3) => Vec3;
}

export interface CrystalNodeMaterialOptions {
  /** One of `CRYSTAL_SPECIES_IDS`. */
  readonly species: string;
  readonly light: CrystalLight;
  /** Strength of the light that the crystals give off themselves, 1 as in the Lab. */
  readonly glow?: number;
  /** Times that a ray turns back inside; each costs as much as the one before. */
  readonly bounces?: 1 | 2 | 3;
}

/** Stands for a face that a form does not have: no ray ever reaches it. */
const NO_FACE = new Vector4(0, 0, 0, 9);
const colour = (value: readonly [number, number, number]): Vec3 => vec3(...value);

const hash = /*@__PURE__*/ Fn(([place]: [Vec2]) => {
  const q = fract(vec3(place.x, place.y, place.x).mul(0.1031)).toVar();
  q.addAssign(dot(q, q.yzx.add(33.33)));
  return fract(q.x.add(q.y).mul(q.z));
}).setLayout({ name: 'crystalHash', type: 'float', inputs: [{ name: 'place', type: 'vec2' }] });

const noise = /*@__PURE__*/ Fn(([place]: [Vec2]) => {
  const cell = floor(place).toVar();
  const part = fract(place).toVar();
  const f = part.mul(part).mul(part.mul(-2).add(3)).toVar();
  const at = (x: number, y: number): Float => hash(cell.add(vec2(x, y)));
  return mix(mix(at(0, 0), at(1, 0), f.x), mix(at(0, 1), at(1, 1), f.x), f.y);
}).setLayout({ name: 'crystalNoise', type: 'float', inputs: [{ name: 'place', type: 'vec2' }] });

const turned = (q: Vec4, v: Vec3): Vec3 => v.add(cross(q.xyz, cross(q.xyz, v).add(v.mul(q.w))).mul(2));
/** Strong light saturates, so that crystals keep their colour beside each other. */
const soft = (light: Vec3): Vec3 => light.div(max(light.r, max(light.g, light.b)).mul(1.1).add(1));

/** Fine flaws: threads along the crystal and wisps across it. */
const veilAt = (q: Vec3, own: Float): Float => {
  const thread = noise(q.xz.mul(17).add(own.mul(40)).add(q.y.mul(1.7)));
  const wisp = noise(vec2(q.y.mul(7).add(own.mul(9)), q.x.add(q.z).mul(11))).mul(0.6).add(noise(vec2(q.y.mul(19), q.x.sub(q.z).mul(23).add(own.mul(7)))).mul(0.4));
  return smoothstep(0.46, 0.86, thread.mul(0.55).add(wisp.mul(0.45)));
};

/** A family of flat sheets that broke inside, with torn outlines, as many to a metre in a great crystal as in a small one. */
const sheetAt = (a: Vec3, b: Vec3, own: Float, family: number, metres: Float): Float => {
  const lay = normalize(vec3(sin(own.mul(37).add(family * 2.1)), sin(own.mul(11).add(family * 1.7)).mul(0.9).add(0.3), cos(own.mul(53).add(family * 2.9)))).toVar();
  const rate = metres.mul(1.5).add(1.2);
  const offset = own.mul(7).add(family * 3.3);
  const from = dot(a, lay).mul(rate).add(offset).toVar();
  const to = dot(b, lay).mul(rate).add(offset).toVar();
  const sheet = max(floor(from), floor(to)).toVar();
  const crossed = sheet.notEqual(min(floor(from), floor(to)));
  const span = to.sub(from);
  const share = sheet.sub(from).div(span.abs().lessThan(1e-4).select(float(1e-4), span)).clamp(0, 1);
  const at = mix(a, b, share).mul(metres).toVar();
  const torn = noise(at.xz.mul(2.6).add(sheet.mul(5))).mul(0.45).add(noise(vec2(at.y.mul(1.9), sheet.mul(3.7).add(at.x.add(at.z).mul(1.3)))).mul(0.55));
  const lit = smoothstep(0.5, 0.53, torn).mul(hash(vec2(sheet, own.mul(9).add(family))).mul(0.75).add(0.25));
  return crossed.select(lit, float(0));
};

/**
 * Crystals of one form for `WebGPURenderer`, drawn with the geometry of `createCrystalGeometry`. A ray is followed
 * through each from face to face, as in the Lab, so they are opaque and never copy the picture behind them.
 *
 * The mesh may be moved, but not turned or scaled: each crystal brings its own turn.
 */
export function createCrystalNodeMaterial({ form }: Pick<CrystalPart, 'form'>, { species: key, light, glow = 1, bounces = 2 }: CrystalNodeMaterialOptions): MeshBasicNodeMaterial {
  const species = crystalSpecies(key);
  const { zone, milk, veils, bend, ember, core = 0, breaks = 0, crown = species.glow } = species;
  const faces = uniformArray(Array.from({ length: MOST_FACES }, (_, face) => (form.planes[face] === undefined ? NO_FACE : new Vector4(...form.planes[face]))), 'vec4');
  const faceAt = (index: Node<'int'>): Vec4 => faces.element(index) as unknown as Vec4;

  const place = attribute<'vec4'>('crystalPlace', 'vec4');
  const spin = attribute<'vec4'>('crystalTurn', 'vec4');
  const shape = attribute<'vec4'>('crystalShape', 'vec4');
  const stretch = vec3(shape.x, place.w, shape.x);

  const material = new MeshBasicNodeMaterial();
  material.name = `crystal-${key}`;
  material.positionNode = turned(spin, positionGeometry.mul(stretch)).add(place.xyz);

  const shade = Fn(() => {
    const local = varying(positionGeometry).toVar() as unknown as Vec3;
    const face = varying(normalGeometry).toVar() as unknown as Vec3;
    const q = normalize(varying(spin)).toVar() as unknown as Vec4;
    const scale = varying(stretch).toVar() as unknown as Vec3;
    const own = varying(shape.y).toVar() as unknown as Float;
    const size = scale.y;
    const back = q.mul(vec4(-1, -1, -1, 1)).toVar() as unknown as Vec4;
    const worldOf = (n: Vec3): Vec3 => normalize(turned(q, n.div(scale)));
    const localOf = (d: Vec3): Vec3 => turned(back, d).div(scale);

    const facing = worldOf(face).toVar();
    const up = turned(q, vec3(0, 1, 0)).toVar();
    const toPoint = positionWorld.sub(cameraPosition);
    const far = length(toPoint).toVar();
    const view = toPoint.div(far).toVar();

    // Edges are worn a little round and chipped here and there, and catch the light.
    const near = float(9).toVar();
    const beside = vec3(facing).toVar();
    Loop({ start: 1, end: MOST_FACES, type: 'int', condition: '<' }, ({ i }) => {
      const other = faceAt(i as Node<'int'>).toVar();
      If(other.w.greaterThan(8), () => { Break(); });
      const gap = max(0, other.w.sub(dot(other.xyz, local)));
      const n = other.xyz.div(scale).toVar();
      const metres = gap.div(length(n));
      If(dot(other.xyz, face).lessThan(0.9999).and(metres.lessThan(near)), () => {
        near.assign(metres);
        beside.assign(normalize(turned(q, n)));
      });
    });
    const chip = noise(local.xy.mul(size).mul(13).add(own.mul(50))).mul(noise(local.zy.mul(size).mul(9).add(own.mul(20)))).toVar();
    const bevel = min(size.sqrt().mul(0.012).add(0.004), size.mul(0.05)).mul(chip.mul(1.1).add(0.6)).add(far.mul(0.0007 + 0.0008 * breaks));
    const edge = smoothstep(0, bevel, near).oneMinus().toVar();
    // Faces of the sides are ruled across by growth; every face waves a little.
    const side = smoothstep(0.2, 0.5, dot(facing, up).abs()).oneMinus().toVar();
    const rule = noise(vec2(local.y.mul(70).mul(size).add(own.mul(30)), 1)).sub(0.5).mul(side).mul(0.13).div(far.mul(0.35).add(1));
    const wave = vec3(noise(positionWorld.xy.mul(5).add(own.mul(9))), noise(positionWorld.yz.mul(5).add(3)), noise(positionWorld.zx.mul(5).add(7))).sub(0.5).mul(0.05);
    const n = normalize(mix(facing, beside, edge.mul(0.5)).add(up.mul(rule)).add(wave)).toVar();
    n.assign(dot(n, view).greaterThan(-0.02).select(facing, n));

    const gleam = colour(species.glow).mul(glow).toVar();
    const tip = colour(crown).mul(glow).toVar();
    const body = colour(species.body);
    const fall = soft(light.fall(n)).toVar();
    // The far wall is seen bent and broken, so a grain stands for its detail.
    const around = (from: Vec3, way: Vec3): Vec3 => {
      const at = from.add(way.mul(2.2)).toVar();
      return soft(light.around(way).mul(noise(at.xz.mul(1.7).add(at.y)).mul(noise(at.zy.mul(2.3).add(5))).mul(2.6).add(0.35)));
    };
    const least = ((1 - bend) / (1 + bend)) ** 2;
    const mirror = pow(dot(n, view).negate().clamp(0, 1).oneMinus(), 5).mul(1 - least).add(least).toVar();
    const color = around(positionWorld, reflect(view, n)).mul(mirror).toVar();

    // Every face has a brightness of its own, by the way it is turned.
    const tilt = dot(facing, normalize(vec3(0.45, 0.75, 0.5).sub(view.mul(0.4)))).mul(0.5).add(0.5);
    const lines = noise(vec2(dot(face.zx.mul(vec2(1, -1)), local.xz).mul(46).mul(size), own.mul(40).add(local.y.mul(0.8)))).mul(0.56).add(0.72);
    const uneven = hash(face.xz.mul(5.7).add(face.y.mul(2.3)).add(own)).mul(1.1).add(0.45).mul(mix(float(1), lines, side));
    const faced = mix(float(0.28), float(1.5), tilt.mul(tilt)).mul(mix(float(1), uneven, breaks)).toVar();

    const ray = refract(view, n, float(1 / bend)).toVar();
    const at = vec3(local).toVar();
    const world = vec3(positionWorld).toVar();
    const left = vec3(mirror.oneMinus()).toVar();
    // Seen small, one way through tells as much as several.
    const turns = far.greaterThan(size.mul(34)).select(float(1), float(bounces)).toInt();
    Loop({ start: 0, end: turns, type: 'int', condition: '<' }, ({ i }) => {
      const first = (i as Node<'int'>).equal(0).toVar();
      const way = localOf(ray).toVar();
      const span = float(9).toVar();
      const wall = vec3(0, 1, 0).toVar();
      const rooted = float(0).toVar();
      Loop({ start: 0, end: MOST_FACES, type: 'int', condition: '<' }, ({ i: inner }) => {
        const index = inner as Node<'int'>;
        const other = faceAt(index).toVar();
        If(other.w.greaterThan(8), () => { Break(); });
        const toward = dot(other.xyz, way).toVar();
        const gone = max(0, other.w.sub(dot(other.xyz, at)).div(max(toward, 1e-4)));
        If(toward.greaterThan(1e-4).and(gone.lessThan(span)), () => {
          span.assign(gone);
          wall.assign(other.xyz);
          rooted.assign(index.equal(0).select(float(1), float(0)));
        });
      });
      const end = at.add(way.mul(span)).toVar();
      // What clouds the way: a milky root, flaws and breaks.
      const middle = mix(at, end, 0.34).toVar();
      const height = middle.y.clamp(0, 1).toVar();
      const root = smoothstep(0, 0.42, height.add(noise(middle.xz.mul(14).add(own.mul(5))).sub(0.5).mul(0.3))).oneMinus();
      const veil = veilAt(middle, own).mul(veils).toVar();
      const dense = root.mul(milk * 5).add(veil.mul(3.2)).mul(float(0.7).div(max(size, 0.25)).add(0.6));
      const fog = exp(dense.mul(span).mul(-0.6)).oneMinus().toVar();
      const deep = mix(float(1), smoothstep(0.12, 0.7, height).mul(1.5).add(0.12), zone);
      const tint = exp(colour(species.absorb).mul(span).mul(deep).negate());
      const sheets = float(0).toVar();
      if (breaks > 0) {
        If(first, () => {
          sheets.assign(sheetAt(at, end, own, 0, size).add(sheetAt(at, end, own, 1, size).mul(0.8)).mul(breaks));
        });
      }
      // Light the crystal gives off itself: dark at the root, bright in its heart towards the tip, and caught in every break.
      const heart = smoothstep(0.08, 0.85, height).mul(smoothstep(0, 0.17, length(middle.xz)).oneMinus().mul(0.7).add(0.5));
      const passes = at.x.mul(way.z).sub(at.z.mul(way.x)).abs().div(max(1e-4, length(way.xz).mul(length(at.xz))));
      const gathered = mix(float(1), pow(passes.clamp(0, 1).oneMinus(), 1.6).mul(2.5).add(0.12), core);
      const climb = mix(float(1), height.mul(height).mul(2.1).add(0.05).mul(sheets.mul(2.1).add(0.35)), breaks);
      const cloud = noise(vec2(middle.y.mul(5).add(own.mul(13)), middle.x.add(middle.z).mul(9)));
      // Each wall seen from within has a brightness of its own, so the inside breaks up into planes.
      const walled = pow(hash(wall.xz.mul(7.3).add(wall.y.mul(3.1)).add(own)), 1.6).mul(1.6).add(0.25).toVar();
      const shown = first.select(faced, float(1)).toVar();
      const lit = mix(gleam, tip, smoothstep(0.2, 0.9, height)).mul(gathered).mul(climb).mul(ember)
        .mul(heart.mul(cloud.mul(1.8).add(0.1)).mul(2.1).add(veil.mul(0.7)).add(0.03)).mul(min(span.mul(1.6), 1)).mul(walled).mul(shown).toVar();
      const scattered = body.mul(faced).mul((1 - 0.55 * core) * (1 - 0.65 * breaks)).mul(fall).mul(0.5).add(lit);
      color.addAssign(left.mul(fog.mul(scattered).add(fog.oneMinus().mul(lit).mul(0.7))));
      color.addAssign(left.mul(sheets).mul(body).mul(fall).mul(0.35));
      left.mulAssign(tint.mul(fog.oneMinus()).mul(min(sheets.mul(0.5), 0.6).oneMinus()));
      world.addAssign(ray.mul(span));
      at.assign(end);
      If(rooted.greaterThan(0.5), () => {
        // The rock that it grew from shows through the root.
        color.addAssign(left.mul(body).mul(fall).mul(0.12));
        left.assign(vec3(0));
        Break();
      });
      const m = worldOf(wall).toVar();
      const outward = refract(ray, m.negate(), float(bend)).toVar();
      If(dot(outward, outward).greaterThan(0.1), () => {
        const kept = pow(dot(outward, m).clamp(0, 1).oneMinus(), 5).mul(1 - least).add(least).toVar();
        color.addAssign(left.mul(kept.oneMinus()).mul(around(world, outward)));
        left.mulAssign(kept);
      });
      ray.assign(reflect(ray, m));
    });
    color.addAssign(left.mul(around(world, ray).mul(0.6).add(gleam.mul(ember * 0.5))));

    color.addAssign(edge.mul(chip.mul(0.65).add(0.35)).mul(body.mul(fall).mul(0.7).add(mix(gleam, tip, local.y).mul(ember).mul(local.y.mul(1.2 * breaks).add(1.3)))));
    // A face is never so even that all of it glares at once.
    const even = smoothstep(0.4, 0.8, noise(positionWorld.xy.mul(31).add(positionWorld.z.mul(17))).mul(0.5).add(chip).add(edge.mul(0.2)));
    const bounced = reflect(view, n).toVar();
    for (const glint of light.glints ?? []) {
      const toward = dot(bounced, glint.direction).clamp(0, 1).toVar();
      color.addAssign(soft(glint.light).mul(pow(toward, 380).mul(1.8).mul(even).add(pow(toward, 40).mul(0.3))));
    }
    return light.air ? light.air(color) : color;
  });
  material.colorNode = shade();
  return material;
}

