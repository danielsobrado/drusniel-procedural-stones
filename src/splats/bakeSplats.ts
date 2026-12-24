import { ColourGather, seenIn, type CapturedView, type SurfacePoints } from './gatherColour';
import { innerSplats } from './innerSplats';
import { fillUnseen, mixedColours, shapeSplats, sharpenColours } from './shapeSplats';
import { createCloud, pickSplats, type SplatCloud } from './SplatCloud';
import { PointGrid, sampleSurface, splitSurface, type SplatSurface } from './surfaceSampler';

export interface BakeOptions {
  /** Splats of the surface, or most splats inside where only those are asked for. */
  readonly count: number;
  readonly detail: number;
  /** Keep how the colour changes with the view. */
  readonly shine: boolean;
  /**
   * 0 makes the surface. Above 0 only the light, veins and bubbles under it are made, this
   * strong, to go with a mesh that has the surface already.
   */
  readonly inner: number;
  /** Deepest that inner splats lie, in metres. */
  readonly innerDepth: number;
  /** How much more the first view counts than others, for rock that looks different from every side. */
  readonly focus?: number;
  readonly seed: number;
}

/** A first look at the surface: which places can be seen, and how thick the rock is under them. */
export interface SurfaceProbes extends SurfacePoints {
  readonly seen: Uint8Array;
  readonly room: Float32Array;
}


export interface BakedSplats {
  readonly cloud: SplatCloud;
  /** Triangle of the surface that each splat stands for or lies under. */
  readonly owner: Uint32Array;
}

const SURFACE_OPACITY = 0.98;
/** Inner splats against those that the surface would get, and most points that they start from. */
const INNER_SHARE = 0.06;
const INNER_STARTS = 60_000;
/** Longest edge of a triangle, in spacings of the probes. */
const LONGEST = 1.5;
/** Probes looked at round a splat, in spacings of the probes. */
const PROBE_REACH = 1.8;
/** Density far from the eye and near it, against the middle, and on sides that the first view does not see. */
const NEAR = [0.35, 3] as const;
const AWAY = 0.45;

const widestOf = (spacing: Float32Array): number => spacing.reduce((widest, value) => Math.max(widest, value), 0);

/** Finds the probe nearest to a place, or -1. */
function nearestProbe(probes: SurfaceProbes): (x: number, y: number, z: number) => number {
  const widest = widestOf(probes.spacing);
  const grid = new PointGrid(probes.position, widest || 1).addAll();
  return (x, y, z) => {
    let [best, nearest] = [Infinity, -1];
    grid.near(x, y, z, widest * PROBE_REACH, (index, squared) => {
      if (squared < best) {
        [best, nearest] = [squared, index];
      }
    });
    return nearest;
  };
}

/** Density of splats at a place: none where nothing can be seen, more on the present side and near the eye. */
function sightOf(probes: SurfaceProbes, main: CapturedView | undefined): (x: number, y: number, z: number) => number {
  const widest = widestOf(probes.spacing);
  const grid = new PointGrid(probes.position, widest || 1).addAll();
  // Squared distance from the eye to the middle of what it sees.
  const distances: number[] = [];
  if (main !== undefined) {
    for (let index = 0; index < probes.count; index += 1) {
      if (seenIn(main, probes, index).sharpness > 0) {
        distances.push([0, 1, 2].reduce((sum, axis) => sum + (main.eye[axis] - probes.position[index * 3 + axis]) ** 2, 0));
      }
    }
  }
  const typical = distances.sort((a, b) => a - b)[distances.length >> 1] ?? 1;
  return (x, y, z) => {
    let any = false;
    let seen = false;
    let [best, nearest] = [Infinity, -1];
    grid.near(x, y, z, widest * PROBE_REACH, (index, squared) => {
      any = true;
      seen ||= probes.seen[index] === 1;
      if (squared < best) {
        [best, nearest] = [squared, index];
      }
    });
    if (any && !seen) {
      return 0;
    }
    if (main === undefined || nearest < 0) {
      return 1;
    }
    const [dx, dy, dz] = [main.eye[0] - x, main.eye[1] - y, main.eye[2] - z];
    const near = Math.min(NEAR[1], Math.max(NEAR[0], typical / (dx * dx + dy * dy + dz * dz)));
    return near * (seenIn(main, probes, nearest).sharpness > 0 ? 1 : AWAY);
  };
}

/** Turn a surface and pictures of it into splats. */
export function bakeSplats(surface: SplatSurface, probes: SurfaceProbes, views: readonly CapturedView[], options: BakeOptions, onProgress?: (share: number) => void): BakedSplats {
  const { count, detail, shine, inner, innerDepth, seed } = options;
  const clear = inner > 0;
  const split = splitSurface(surface, widestOf(probes.spacing) * LONGEST);
  const points = sampleSurface(split, { count: clear ? Math.min(count, INNER_STARTS) : count, detail: clear ? 0 : detail, density: sightOf(probes, views[0]) }, (share) => onProgress?.(share * 0.35));
  const gather = new ColourGather(points, shine && !clear, options.focus === undefined || views.length === 0 ? null : { eye: views[0].eye, weight: options.focus });
  views.forEach((view, index) => {
    gather.add(view);
    onProgress?.(0.35 + (0.35 * (index + 1)) / views.length);
  });
  const { color, sh1, seen } = gather.finish();
  const grid = new PointGrid(points.position, (widestOf(points.spacing) || 1) * 1.2).addAll();
  const known = fillUnseen(points, grid, color, seen);
  onProgress?.(0.78);
  if (clear) {
    const probeAt = nearestProbe(probes);
    const room = new Float32Array(points.count);
    for (let index = 0; index < points.count; index += 1) {
      const probe = known[index] === 0 ? -1 : probeAt(points.position[index * 3], points.position[index * 3 + 1], points.position[index * 3 + 2]);
      room[index] = probe < 0 ? 0 : probes.room[probe] * 0.5;
    }
    const { cloud, from } = innerSplats(points, grid, mixedColours(points, grid, color, 3), room, { most: Math.floor(count * INNER_SHARE), amount: Math.min(1, inner), depth: innerDepth, seed });
    onProgress?.(1);
    return { cloud, owner: from.map((point) => split.parent[points.triangle[point]]) };
  }
  const sharp = sharpenColours(points, grid, color);
  onProgress?.(0.92);
  const { scale, rotation } = shapeSplats(points, grid);
  const whole = createCloud(points.count, shine);
  whole.position.set(points.position);
  whole.scale.set(scale);
  whole.rotation.set(rotation);
  whole.color.set(sharp);
  whole.opacity.fill(SURFACE_OPACITY);
  if (sh1 !== null) {
    whole.sh1?.set(sh1);
  }
  const places = Uint32Array.from({ length: points.count }, (_, index) => index).filter((index) => known[index] === 1);
  onProgress?.(1);
  const owner = places.map((place) => split.parent[points.triangle[place]]);
  return { cloud: places.length === points.count ? whole : pickSplats(whole, places), owner };
}
