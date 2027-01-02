import type * as THREE from 'three';
import type { MeshStandardNodeMaterial } from 'three/webgpu';
import { Vector3, Vector4 } from 'three/webgpu';
import { attribute, cameraPosition, clamp, dot, float, fwidth, length, max, mix, normalGeometry, normalize, normalView, normalViewGeometry, pow, positionGeometry, positionView, positionWorld, uniform, varying, vec3 } from 'three/tsl';
import { miningLook } from '../../../config/miningConfig';
import { PACK_CONFIG } from '../../../config/packConfig';
import { hostOf, materialOf, normalizeMaterial, type MaterialSettings } from '../../../mining/MaterialSettings';
import { MATERIAL_CONFIG } from '../../../config/materialConfig';
import { resolveOre } from '../../../stones/StoneLayerSettings';
import { layOre, type OrePlace } from '../oreLayer';
import type { Float, RockFace, Vec3, Vec4 } from '../rockFace';
import { RockStandardMaterial } from '../RockStandardMaterial';
import { leanByHeight, stoneNoiseNode as noise, turnBetween } from '../stoneNodes';
import { layCracks, layFresh } from './minedLayers';
import { MOST_MARKS, type MinedState } from './MinedState';

/** The host's own surface for the weathered skin. */
export interface MinedSkin {
  readonly color: Vec3;
  readonly roughness?: Float;
  /** Normal in the space of the camera. */
  readonly normal?: Vec3;
}

export interface MinedNodeMaterialOptions {
  /** Key in config/materials.yaml, or settings with how much ore there is. */
  readonly material: string | Partial<MaterialSettings>;
  /** Given the place in the rock in metres, the normal there and the colour the geometry carries. */
  readonly skin?: (place: { readonly point: Vec3; readonly local: Vec3; readonly color: Vec3 }) => MinedSkin;
  /** Draw only ore, cracks and bruises, over a rock that the host goes on drawing itself. */
  readonly overlay?: boolean;
}

const stateOf = (object: THREE.Object3D | null): MinedState => object!.userData.mined as MinedState;

/** Plain stone in the colour that the geometry carries. */
const plainSkin: NonNullable<MinedNodeMaterialOptions['skin']> = ({ point, color }) => ({
  color: color.mul(noise(point.mul(2.1)).mul(0.5).add(noise(point.mul(23)).mul(0.3)).add(0.6)),
  roughness: float(0.92)
});

/**
 * Rock that is being mined, for `createMinedGeometry`: its skin, the ore in it, its broken faces, cracks, bruises and the
 * glow of pickups. One material serves every rock of a kind; what differs is the `MinedState` in `userData.mined` of each
 * mesh. Patterns and own images of materials are left to the WebGL renderer.
 */
export function createMinedNodeMaterial({ material, skin = plainSkin, overlay = false }: MinedNodeMaterialOptions): MeshStandardNodeMaterial {
  const settings = normalizeMaterial(material);
  const ore = resolveOre(settings);
  if (settings === null || ore === undefined) {
    throw new RangeError(`Unknown rock material "${typeof material === 'string' ? material : material.key}".`);
  }
  const host = hostOf(materialOf(settings));
  const hostKey = Object.keys(MATERIAL_CONFIG.materials).find((key) => MATERIAL_CONFIG.materials[key] === host) ?? settings.key;
  const dust = vec3(...miningLook(hostKey).dustColor);
  const four = (read: (state: MinedState) => THREE.Vector4): Vec4 => uniform(new Vector4()).onObjectUpdate(({ object }) => read(stateOf(object)) as Vector4) as unknown as Vec4;
  const crack = four((state) => state.crack);
  const glow = four((state) => state.glow);
  const marks = Array.from({ length: MOST_MARKS }, (_, index) => four((state) => state.marks[index]));
  const vein = uniform(new Vector3()).onObjectUpdate(({ object }) => stateOf(object).vein as Vector3) as unknown as Vec3;

  const body = varying(positionGeometry).toVar() as unknown as Vec3;
  const local = normalize(varying(normalGeometry)).toVar() as unknown as Vec3;
  const kept = varying(attribute<'vec3'>('color', 'vec3')).toVar() as unknown as Vec3;
  const mined = varying(attribute<'vec4'>('mined', 'vec4')).toVar() as unknown as Vec4;
  const pixel = length(fwidth(body)).toVar();
  const eye = normalize(turnBetween(normalize(cameraPosition.sub(positionWorld)), positionWorld, body)).toVar();
  const place: OrePlace = { point: body.add(vein).toVar(), kind: mined.w.add(1), eye, pixel };
  const own: MinedSkin = overlay ? { color: kept } : skin({ point: body, local, color: kept });
  const face: RockFace = {
    color: own.color, roughness: own.roughness ?? float(0.92), relief: float(0.5), tilt: vec3(0), height: float(0), glow: vec3(0), open: float(1),
    ledge: float(0), grain: float(0.5), moss: float(0), cover: float(0), lost: float(0), metal: float(0), shine: float(0)
  };
  let shown: Float = ore.host === undefined ? float(0) : layOre(face, { local }, place, ore);
  if (!overlay) {
    layFresh(face, place, local, mined.x, kept, ore);
  }
  shown = max(shown, layCracks(face, body, pixel, mined.y, mined.z, { crack, marks }, dust));

  const made = new RockStandardMaterial();
  made.name = overlay ? 'mined-rock-overlay' : 'mined-rock';
  made.matte = mix(float(PACK_CONFIG.nodes.dryShine), float(1), face.shine);
  made.colorNode = face.color;
  made.roughnessNode = clamp(face.roughness, 0.05, 1);
  made.metalnessNode = face.metal;
  const edge = pow(clamp(dot(normalView, positionView.negate().normalize()), 0, 1).oneMinus(), 2);
  made.emissiveNode = face.glow.add(glow.xyz.mul(glow.w).mul(edge.add(0.05)));
  const ground = own.normal === undefined ? normalViewGeometry : mix(own.normal, normalViewGeometry, clamp(mined.x, 0, 1));
  made.normalNode = leanByHeight(normalize(ground.add(turnBetween(face.tilt, body, positionView))), face.height, positionView);
  if (overlay) {
    made.transparent = true;
    made.depthWrite = false;
    made.opacityNode = shown;
    made.polygonOffset = true;
    made.polygonOffsetFactor = -2;
    made.polygonOffsetUnits = -4;
  }
  return made;
}
