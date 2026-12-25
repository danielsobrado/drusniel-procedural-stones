import type * as THREE from 'three';
import { Color, MeshStandardNodeMaterial, Vector4 } from 'three/webgpu';
import {
  attribute, cameraPosition, clamp, float, fwidth, length, mix, normalGeometry, normalize, normalViewGeometry, normalWorldGeometry, positionGeometry,
  positionView, positionWorld, property, uniform, varying, vec3
} from 'three/tsl';
import { LAB_CONFIG } from '../../config/labConfig';
import { LOOKS_CONFIG } from '../../config/looksConfig';
import { PACK_CONFIG } from '../../config/packConfig';
import { isFormationId } from '../../config/formationConfig';
import { resolveSheeting, resolveStoneLayers } from '../../stones/StoneLayerSettings';
import type { StoneTextureSource } from '../../stones/TextureSource';
import { normalizeRockRecipe } from '../RockRecipe';
import { rockSurface } from '../three/rockMaterial';
import { coverOre, layOre } from './oreLayer';
import type { Float, RockFace, RockSite, Vec3 } from './rockFace';
import { groundColor, layDust, layGround, layGrowth, layIce, layJoints, layPaint, layPatina, layScan, laySnow, layVeins, layWater, type GroundUniforms } from './rockLayers';
import { leanByHeight, turnBetween } from './stoneNodes';

export interface RockNodeMaterialOptions {
  /** Rock scans, ordinary or KTX2; a surface made in code stands in for what it lacks. */
  readonly textures?: StoneTextureSource;
  /** Uniforms from `createGroundContact`, for one rock that blends into the ground it stands on. */
  readonly ground?: GroundUniforms;
}

/** Read a share of a pack back into its number. */
function unshare(span: keyof typeof PACK_CONFIG.spans, share: Float): Float {
  const [from, to] = PACK_CONFIG.spans[span];
  return share.mul(to - from).add(from);
}

/** What the standard material keeps its reflections in, by name; three's own types leave one of them out. */
const REFLECTIONS = [property('color', 'SpecularColor'), property('color', 'SpecularColorBlended'), property('float', 'SpecularF90')] as const;

/** Dry stone barely mirrors the sky, and moss not at all; water, ice and ore do. */
class RockNodeMaterial extends MeshStandardNodeMaterial {
  public matte: Float = float(1);

  public override setupSpecular(): void {
    super.setupSpecular();
    for (const reflection of REFLECTIONS) {
      reflection.assign(reflection.mul(this.matte));
    }
  }
}

/**
 * Material for packs under `WebGPURenderer`, built from the same layers as the WebGL one. Patterns of
 * materials, their own images, drawn cracks and the toon and clay looks are left to that one.
 */
export function createRockNodeMaterial(recipe: unknown, { textures, ground }: RockNodeMaterialOptions = {}): MeshStandardNodeMaterial {
  const { stages, textureKey, look, archetype, formation, model, material: settings } = normalizeRockRecipe(recipe);
  const { carpet, patina, snow, paint, veins, ice, dust, sheets, ore } = resolveStoneLayers(stages, {
    style: look,
    bands: LOOKS_CONFIG.toon.bands,
    debugView: 'none',
    maxSlope: LAB_CONFIG.walk.maxSlope.default,
    sheets: model === null && isFormationId(archetype) ? resolveSheeting(archetype, formation) : undefined,
    material: settings
  });
  const surface = rockSurface(stages, textureKey, textures);
  const { nodes } = PACK_CONFIG;

  // Set for each mesh, so all meshes of a look share one material.
  const valueOf = (object: THREE.Object3D | null, name: string): unknown => (object as THREE.Mesh).geometry.userData[name];
  const grid = uniform(new Vector4(0, 0, 0, 1)).onObjectUpdate(({ object }) => valueOf(object, 'origin') as Vector4);
  const tint = (name: string): Vec3 => uniform(new Color()).onObjectUpdate(({ object }) => valueOf(object, name) as Color) as unknown as Vec3;

  const kept = attribute<'vec4'>('stoneSurface', 'vec4');
  const cover = varying(attribute<'vec2'>('stoneCover', 'vec2')).toVar();
  const growth = varying(attribute<'vec4'>('stoneGrowth', 'vec4')).toVar();
  const base = varying(attribute<'vec4'>('color', 'vec4')).toVar();
  const place = positionGeometry.add(grid.xyz).mul(grid.w);
  const body = varying(place).toVar() as unknown as Vec3;
  const point = body.add(growth.w.mul(vec3(17.3, 9.1, 23.7))).toVar();
  const normal = normalize(normalWorldGeometry).toVar();
  const mossKept = unshare('moss', cover.x).toVar();
  const moss = clamp(mossKept, 0, 1).toVar();
  const site: RockSite = {
    point,
    body,
    local: normalize(varying(normalGeometry)).toVar() as unknown as Vec3,
    normal,
    up: normal.y,
    // Snow and ice together would need more vertex buffers than every device has.
    bluff: (snow || dust) && !ice ? varying(attribute<'float'>('stoneBluff', 'float')).toVar() : float(0),
    pixel: length(fwidth(point)).toVar(),
    level: unshare('growth', growth.y),
    occlusion: base.a,
    weathering: kept.x,
    wet: kept.y,
    lichen: kept.z,
    edge: kept.w,
    bedding: unshare('bedding', cover.y),
    moss,
    mantle: mossKept.sub(moss).toVar()
  };
  const face: RockFace = {
    color: base.rgb,
    roughness: float(nodes.roughness),
    relief: float(0.5),
    tilt: vec3(0),
    height: float(0),
    glow: vec3(0),
    open: base.a.oneMinus().toVar(),
    ledge: float(0),
    grain: float(0.5),
    moss: float(0),
    cover: float(0),
    lost: float(0),
    metal: float(0),
    shine: float(0)
  };

  // The order in which the layers lie on each other.
  if (surface) layScan(face, site, surface);
  if (paint) layPaint(face, site, paint);
  if (veins) layVeins(face, site, veins);
  if (ice) layIce(face, site, ice);
  if (sheets) layJoints(face, site, sheets);
  if (patina) layPatina(face, site, patina);
  if (ore) {
    const vein = uniform(new Vector4(0, 0, 0, 1)).onObjectUpdate(({ object }) => valueOf(object, 'vein') as Vector4);
    const eye = normalize(turnBetween(normalize(cameraPosition.sub(positionWorld)), positionWorld, body)).toVar();
    layOre(face, site, { point: body.add(vein.xyz).toVar(), kind: vein.w.sub(1), eye, pixel: site.pixel }, ore);
  }
  if (carpet) {
    layGrowth(face, site, carpet);
  } else {
    face.color = mix(mix(face.color, tint('lichenTint'), site.lichen), tint('mossTint'), moss);
  }
  layWater(face, site);
  if (dust) layDust(face, site, dust, ground && groundColor(ground));
  if (ground) layGround(face, site, ground);
  if (snow) laySnow(face, site, snow);
  if (ore) coverOre(face);

  const material = new RockNodeMaterial();
  material.name = 'rock-pack';
  material.flatShading = look === 'lowpoly';
  const wet = site.wet;
  material.matte = mix(mix(face.moss.oneMinus().mul(nodes.dryShine), float(1), wet), float(1), face.shine);
  material.colorNode = face.color;
  material.roughnessNode = clamp(mix(face.roughness, float(nodes.wetRoughness), wet.mul(0.8)), 0.05, 1);
  material.metalnessNode = face.metal;
  if (snow) material.maskNode = face.lost.lessThanEqual(0);
  material.emissiveNode = face.glow;
  material.aoNode = mix(float(nodes.leastSky), float(1), clamp(face.open, 0, 1));
  const leaning = normalize(normalViewGeometry.add(turnBetween(face.tilt, body, positionView)));
  material.normalNode = leanByHeight(leaning, face.height, positionView);
  return material;
}
