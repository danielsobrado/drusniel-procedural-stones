export type Point = readonly [number, number, number];

/**
 * Signed distance to space that pieces keep clear of, such as a path or the
 * site of a house: negative inside. In metres, in the scene's own space.
 */
export type ReservedSpace = (x: number, y: number, z: number) => number;

/** How far a piece may reach into reserved space. */
export const RESERVED_SLACK = 0.03;

/** Triangles of laid pieces with what the surface streams need of them. */
export interface LaidMesh {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly indices: Uint16Array;
  readonly ridge: Float32Array;
  readonly crease: Float32Array;
  /** The scan's colour per vertex, and that colour over the mean of its piece. */
  readonly colors: Float32Array;
  readonly gains: Float32Array;
}

/** Whether any of a list of points, brought into the scene, lies in reserved space. */
export function intrudes(positions: Float32Array, reserved: ReservedSpace, place: (x: number, y: number, z: number) => Point = (x, y, z) => [x, y, z]): boolean {
  for (let at = 0; at < positions.length; at += 3) {
    if (reserved(...place(positions[at], positions[at + 1], positions[at + 2])) < -RESERVED_SLACK) {
      return true;
    }
  }
  return false;
}
