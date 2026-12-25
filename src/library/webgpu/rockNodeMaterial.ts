import type * as THREE from 'three';
import { Color, MeshStandardNodeMaterial, Vector4, type Node } from 'three/webgpu';
import {
  attribute, clamp, dot, float, max, min, mix, normalGeometry, normalize, normalViewGeometry, normalWorldGeometry, positionGeometry, positionView,
  positionWorld, smoothstep, step, uniform, varying, vec2, vec3
} from 'three/tsl';
import { LAB_CONFIG } from '../../config/labConfig';
import { LOOKS_CONFIG } from '../../config/looksConfig';
import { PACK_CONFIG } from '../../config/packConfig';
import { resolveStoneLayers } from '../../stones/StoneLayerSettings';
import type { StoneTextureSource } from '../../stones/TextureSource';
import { normalizeRockRecipe } from '../RockRecipe';
import { rockSurface } from '../three/rockMaterial';
import { mossColorNode, mossSignalNode, scanNodes, stoneNoiseNode, turnTilt } from './stoneNodes';

export interface RockNodeMaterialOptions {
  /** Rock scans, ordinary or KTX2; a surface made in code stands in for what it lacks. */
  readonly textures?: StoneTextureSource;
}

type Float = Node<'float'>;
type Vec3 = Node<'vec3'>;

const SNOW = [0.82, 0.87, 0.92] as const;

/** Read a share of a pack back into its number. */
function unshare(span: keyof typeof PACK_CONFIG.spans, share: Float): Float {
  const [from, to] = PACK_CONFIG.spans[span];
  return share.mul(to - from).add(from);
}

/**
 * Material for packs under `WebGPURenderer`. It has the scan, stains, moss, lichen, wetness and snow of a
 * recipe; veins, ice, ore, paint and drawn joints are left to the WebGL material.
 */
export function createRockNodeMaterial(recipe: unknown, { textures }: RockNodeMaterialOptions = {}): MeshStandardNodeMaterial {
  const { stages, textureKey, look } = normalizeRockRecipe(recipe);
  const { carpet, patina, snow } = resolveStoneLayers(stages, { style: look, bands: LOOKS_CONFIG.toon.bands, debugView: 'none', maxSlope: LAB_CONFIG.walk.maxSlope.default });
  const surface = rockSurface(stages, textureKey, textures);
  const settings = PACK_CONFIG.nodes;

  const material = new MeshStandardNodeMaterial({ metalness: 0 });
  material.name = 'rock-pack';

  // Set for each mesh, so all meshes of a look share one material.
  const valueOf = (object: THREE.Object3D | null, name: string): unknown => (object as THREE.Mesh).geometry.userData[name];
  const grid = uniform(new Vector4(0, 0, 0, 1)).onObjectUpdate(({ object }) => valueOf(object, 'origin') as Vector4);
  const tint = (name: string): Vec3 => uniform(new Color()).onObjectUpdate(({ object }) => valueOf(object, name) as Color) as unknown as Vec3;

  const kept = attribute<'vec4'>('stoneSurface', 'vec4');
  const cover = attribute<'vec2'>('stoneCover', 'vec2');
  const base = attribute<'vec4'>('color', 'vec4');
  const [weathering, wet, lichen] = [kept.x, kept.y, kept.z];
  const mossKept = unshare('moss', varying(cover.x)).toVar();
  const moss = clamp(mossKept, 0, 1).toVar();
  const mantle = mossKept.sub(moss).toVar();
  const seed = attribute<'vec4'>('stoneGrowth', 'vec4').w;
  const point = varying(positionGeometry.add(grid.xyz).mul(grid.w).add(seed.mul(vec3(17.3, 9.1, 23.7)))) as unknown as Vec3;
  const local = normalize(varying(normalGeometry)) as unknown as Vec3;
  const up = normalize(normalWorldGeometry).y.toVar();
  const open = float(1).sub(base.a).toVar();

  let color: Vec3 = base.rgb;
  let roughness: Float = float(settings.roughness);
  let relief: Float = float(0.5);
  let tilt: Vec3 | undefined;
  if (surface !== undefined) {
    const scan = scanNodes(point, local, surface);
    color = color.mul(scan.color).mul(scan.shade);
    roughness = mix(roughness, scan.roughness, Math.min(1, surface.strength));
    relief = scan.relief;
    ({ tilt } = scan);
  }

  if (patina !== undefined) {
    const place = point.div(2 * patina.scale).toVar();
    const broad = stoneNoiseNode(place.mul(0.5)).mul(0.6).add(stoneNoiseNode(place.mul(1.7).add(5)).mul(0.4)).toVar();
    const fine = stoneNoiseNode(place.mul(6.1).add(11)).toVar();
    const tone = mix(vec3(0.44, 0.41, 0.38), vec3(1.3, 1.25, 1.14), smoothstep(0.28, 0.72, broad.mul(0.75).add(fine.mul(0.25))));
    color = color.mul(mix(vec3(1), tone, patina.stain));
    const path = stoneNoiseNode(vec3(place.x.mul(5.3), place.y.mul(0.45), place.z.mul(5.3)));
    const drip = smoothstep(0.5, 0.8, path.add(broad.sub(0.5).mul(0.7))).mul(smoothstep(0.35, 0.8, up.abs().oneMinus())).mul(patina.streaks);
    color = color.mul(mix(vec3(1), vec3(0.3, 0.29, 0.28), drip));
    const hollow = open.oneMinus().mul(0.85).add(smoothstep(0.12, 0.5, relief).oneMinus().mul(0.4)).clamp(0, 1).mul(patina.cavity);
    color = color.mul(mix(vec3(1), vec3(0.36, 0.33, 0.3), min(hollow, 0.95)));
  }

  let bare: Float = float(1);
  if (carpet !== undefined) {
    const [pale, , , dark] = carpet.lichenColors;
    const crust = smoothstep(0.5, 0.62, stoneNoiseNode(point.mul(0.6 / carpet.rosetteSize).add(9)).mul(0.55).add(stoneNoiseNode(point.mul(3.1 / carpet.rosetteSize).add(4)).mul(0.45)));
    const light = smoothstep(-0.5, 0.15, up).mul(open.mul(0.6).add(0.4));
    color = mix(color, mix(vec3(dark.r, dark.g, dark.b), vec3(pale.r, pale.g, pale.b), relief), crust.mul(light).mul(carpet.lichen * 0.6));
    if (carpet.cover > 0) {
      const signal = mix(mossSignalNode(point, up, base.a, carpet), float(0.6), clamp(mantle, 0, 1)).toVar();
      const mask = smoothstep(...settings.moss, signal.add(relief.sub(0.5).mul(-0.25))).mul(smoothstep(0, 0.05, moss)).toVar();
      const pile = mossColorNode(point, up, open, clamp(mantle, 0, 1), carpet);
      color = mix(color, pile, mask);
      roughness = mix(roughness, float(1), mask);
      bare = mask.oneMinus();
    }
  } else {
    color = mix(mix(color, tint('lichenTint'), lichen), tint('mossTint'), moss);
  }

  color = color.mul(mix(float(1), float(settings.wetDarken), wet));
  roughness = mix(roughness, float(settings.wetRoughness), wet.mul(0.8));

  if (snow !== undefined) {
    const { amount, tatter, patchSize, cling, wind } = snow;
    const facing = dot(normalize(normalWorldGeometry).xz, vec2(wind.x, wind.y)).toVar();
    const along = vec3(wind.x, -0.75, wind.y).mul(0.8);
    const drawn = positionWorld.sub(along.mul(dot(positionWorld, along)).mul(0.7)).div(patchSize);
    const patches = stoneNoiseNode(drawn.mul(1.4)).mul(0.65).add(stoneNoiseNode(drawn.mul(3.7).add(3)).mul(0.35)).sub(0.5);
    const held = float(0.5).sub(relief).mul(0.45).add(open.oneMinus().mul(0.16 * cling));
    const lying = up.add(held).add(patches.mul(0.38 + tatter * 0.7)).add(facing.mul(0.1)).toVar();
    const start = 0.58 + (1 - amount) * 0.36;
    const cap = smoothstep(start, start + settings.snow, lying);
    // Layers of snow are marked in the mesh; trodden ground is kept clear.
    const layer = clamp(mantle.negate(), 0, 1).mul(step(-2.5, mantle));
    const lies = max(cap.mul(step(-2.5, mantle)), layer).toVar();
    color = mix(color, vec3(...SNOW).mul(mix(vec3(0.62, 0.72, 0.88), vec3(1), smoothstep(-0.2, 0.6, up))), lies);
    roughness = mix(roughness, float(0.72), lies);
    bare = bare.mul(lies.oneMinus());
  }

  material.colorNode = color;
  material.roughnessNode = clamp(roughness.add(weathering.mul(0.05)), 0.05, 1);
  material.aoNode = mix(float(1), open, settings.occlusion);
  if (tilt !== undefined) {
    material.normalNode = normalize(normalViewGeometry.add(turnTilt(tilt.mul(bare.mul(0.85).add(0.15)), point, positionView)));
  }
  return material;
}
