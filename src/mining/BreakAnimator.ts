import type { Point, RockShard, Strike } from './MiningTypes';

/** Rotation as x, y, z, w. */
export type Rotation = readonly [number, number, number, number];

export interface Pose {
  readonly position: Point;
  readonly rotation: Rotation;
}

/** Outline of something that broken rock can hit, in its own space. */
export type ObstacleShape =
  | { readonly kind: 'mesh'; readonly positions: ArrayLike<number>; readonly indices?: ArrayLike<number> }
  | { readonly kind: 'hull'; readonly points: ArrayLike<number> }
  | { readonly kind: 'box'; readonly half: Point }
  | { readonly kind: 'sphere'; readonly radius: number }
  /** Upright, with `half` the length between the centres of its caps, halved. */
  | { readonly kind: 'capsule'; readonly half: number; readonly radius: number }
  /** Ground over a rectangle around the pose: heights by column along x, and within it by row along z. */
  | {
      readonly kind: 'field';
      readonly columns: number;
      readonly rows: number;
      readonly size: readonly [number, number];
      readonly heights: Float32Array;
    };

/**
 * Something near the rock. Keep the same shape object from break to break and
 * it is only prepared once.
 */
export interface Obstacle {
  readonly id: string;
  readonly shape: ObstacleShape;
  readonly pose?: Pose;
  /** Size of the shape along its own axes. */
  readonly scale?: Point;
  /**
   * `static` stands still, `moving` goes where the host puts it and pushes the
   * pieces, `free` is pushed by them. Free ones are solid as their convex hull.
   */
  readonly motion?: 'static' | 'moving' | 'free';
  /** Material, for friction and for the sound of what hits it. */
  readonly material?: string;
  /** Kilograms, for free obstacles. */
  readonly mass?: number;
}

/** What a tool brings to the rock as it lands. */
export interface Impact {
  /** Speed of the head in metres per second, its energy in joules, and its momentum with what the rebound adds. */
  readonly speed: number;
  readonly energy: number;
  readonly momentum: number;
  /** Share of the speed it is thrown back with, and how deep it goes in, in metres. */
  readonly rebound: number;
  readonly bite: number;
}

/** The blow behind a break, in the space of what it lands on. */
export interface Blow {
  readonly strike: Strike;
  /** Measured by the host; else as the tool usually lands. */
  readonly impact?: Impact;
}

export interface BreakStart {
  readonly shards: readonly RockShard[];
  /** Where the space of the solid that broke is. */
  readonly pose?: Pose;
  /** What gave way; without it the pieces only come loose. */
  readonly blow?: Blow;
  /** Goes before the ids of the shards, so that several rocks can share the ground. */
  readonly name?: string;
  /** Keep every piece where it is until `loosen` lets it go. */
  readonly held?: boolean;
  readonly surroundings?: readonly Obstacle[];
}

/** Two things knocked together. */
export interface BreakContact {
  /** A piece or a free obstacle, and what it ran into, where that is known. */
  readonly id: string;
  readonly other?: string;
  readonly point: Point;
  /** Speed at which they met, in metres per second, and the momentum that changed hands. */
  readonly speed: number;
  readonly impulse: number;
  readonly material?: string;
  readonly otherMaterial?: string;
}

/** Broken rock on the move. One of these can take in everything that breaks in a place. */
export interface RunningBreak {
  /** Move on by some seconds; gives the knocks on the way. */
  step(seconds: number): readonly BreakContact[];
  /** Where a piece or an obstacle is: its centre of mass, and how it has turned. */
  pose(id: string): Pose | undefined;
  /** Ids of all pieces. */
  readonly pieces: readonly string[];
  /** Whether everything has come to rest. */
  readonly settled: boolean;
  /** Take in more pieces, such as those of a piece that was itself broken; that one has to be removed. */
  add(start: BreakStart): void;
  /** Let held pieces go, or all that are left under a name. */
  loosen(ids: readonly string[] | { readonly name: string }, blow?: Blow, pose?: Pose): void;
  /** Hit a piece or a free obstacle without breaking it. */
  strike(id: string, blow: Blow): void;
  /** Add an obstacle, or change the one with this id; a new pose alone is cheap. */
  place(obstacle: Obstacle): void;
  /** Take away a piece or an obstacle. */
  remove(id: string): void;
  dispose(): void;
}

/** Makes broken rock move. Use the ones that come with the library, or your own. */
export interface BreakAnimator {
  begin(start: BreakStart): RunningBreak;
}
