/** The level that a name belongs to. */
export function levelOf(name: string): number {
  return Number(/_LOD(\d+)/.exec(name)?.[1] ?? 0);
}

/** Ends the name of a mesh that things collide with, and starts that of a hull. */
export const COLLISION = '-colonly';
export const HULL = 'UCX_';
/** Ends the name of the surface that can be walked on. */
export const WALKABLE = '-navmesh';

/** Marks the name of a tree. */
export const TREE = '-tree';

/** Whether a node is there for the engine, not for the eye. */
export function isHidden(name: string): boolean {
  return name.includes(COLLISION) || name.startsWith(HULL) || name.includes(WALKABLE);
}
