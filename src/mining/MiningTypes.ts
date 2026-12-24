import type { StoneMeshData } from '../world/stones/StoneGeometry';

export type Point = readonly [number, number, number];

/** A closed solid to break, in its own space with y up and lengths in metres. */
export interface Solid {
  readonly mesh: StoneMeshData;
  readonly material: string;
  readonly seed: number;
  /** 0 for a whole rock, one more for each break since. */
  readonly generation: number;
  /** Path of break indices from the whole rock, such as "3.1"; absent for a whole rock. */
  readonly id?: string;
  /** Where this space's zero was in the whole rock; absent for a whole rock. */
  readonly origin?: Point;
  /** By vertex: 0 on the weathered skin, 1 on a fresh face; absent for a whole rock. */
  readonly fresh?: Float32Array;
  /** By vertex, if the host baked it: how closed in the surface is. Pieces carry it on; fresh faces lie open. */
  readonly occlusion?: Float32Array;
}

/** A piece of broken rock, around its own centre of mass. */
export interface RockShard extends Solid {
  readonly id: string;
  /** Where the centre of mass was in the solid that broke. */
  readonly center: Point;
  readonly volume: number;
  readonly mass: number;
  readonly origin: Point;
  readonly fresh: Float32Array;
  /** Corners of a convex hull for physics, three numbers each. */
  readonly hull: Float32Array;
  /** Indices of the shards it shares a fresh face with. */
  readonly touching: readonly number[];
  /** Too small to break again: the host may turn it into its yield. */
  readonly pickup: boolean;
}

/** One blow, in the space of the solid it lands on. */
export interface Strike {
  readonly point: Point;
  /** Unit vector the blow travels along. */
  readonly direction: Point;
  readonly tool: string;
  /** Share of a full blow, 1 unless charged or glancing. */
  readonly force?: number;
  /** Way out of the cliff that a chunk is levered along; absent for loose rock. */
  readonly facing?: Point;
}

/** Everything that has to be saved about a rock that was hit; plain JSON. */
export interface RockDamage {
  readonly work: number;
  /** Blows that left a mark, newest last. */
  readonly marks: readonly { readonly point: Point; readonly direction: Point; readonly work: number }[];
}

export interface StrikeResult {
  readonly damage: RockDamage;
  /** The tool is too weak for the material. */
  readonly glanced: boolean;
  /** 0 to the number of stages: how far cracks have spread. */
  readonly stage: number;
  /** Present once the rock gives way. */
  readonly shards?: readonly RockShard[];
  /** Material set free by this blow, by key. */
  readonly yields: Readonly<Record<string, number>>;
}
