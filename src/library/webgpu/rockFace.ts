import type { Node } from 'three/webgpu';

export type Float = Node<'float'>;
export type Vec2 = Node<'vec2'>;
export type Vec3 = Node<'vec3'>;
export type Vec4 = Node<'vec4'>;

/** A place on a rock, which no layer changes. */
export interface RockSite {
  /** Metres in the space of the body, shifted by its seed, and without that shift. */
  readonly point: Vec3;
  readonly body: Vec3;
  /** Normal in the space of the body, and in the world. */
  readonly local: Vec3;
  readonly normal: Vec3;
  readonly up: Float;
  /** How much more level the face lies than the rock around it. */
  readonly bluff: Float;
  /** Metres that a pixel covers. */
  readonly pixel: Float;
  /** Share of the height of the body. */
  readonly level: Float;
  readonly occlusion: Float;
  readonly weathering: Float;
  readonly wet: Float;
  readonly lichen: Float;
  /** Worn edges. */
  readonly edge: Float;
  readonly bedding: Float;
  readonly moss: Float;
  /** Above 0 on layers of moss, below 0 on layers of snow. */
  readonly mantle: Float;
}

/** The surface as far as the layers have worked on it. */
export interface RockFace {
  color: Vec3;
  roughness: Float;
  /** Height within the scan, from 0 to 1. */
  relief: Float;
  /** Lean of the normal in the space of the body. */
  tilt: Vec3;
  /** Metres above the mesh. */
  height: Float;
  glow: Vec3;
  /** Share of the sky that is seen. */
  open: Float;
  /** Worn-back step below a joint. */
  ledge: Float;
  grain: Float;
  /** Shares that moss and that dust or snow hide. */
  moss: Float;
  cover: Float;
  /** Above 0 where a layer has thinned out to nothing. */
  lost: Float;
  metal: Float;
  /** How far the reflections that dry stone lacks are given back. */
  shine: Float;
}
