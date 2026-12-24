import { ColourGather, type CapturedView, type SurfacePoints } from './gatherColour';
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

/** Whether anything near a place was seen, so that the rest gets no splats. */
function sightOf(probes: SurfaceProbes): (x: number, y: number, z: number) => number {
  const widest = widestOf(probes.spacing);
  const grid = new PointGrid(probes.position, widest || 1).addAll();
  return (x, y, z) => {
    let any = false;
    const seen = grid.near(x, y, z, widest * PROBE_REACH, (index) => {
      any = true;
      return probes.seen[index] === 1;
    });
    return seen || !any ? 1 : 0;
  };
}

/** Turn a surface and pictures of it into splats. */
export function bakeSplats(surface: SplatSurface, probes: SurfaceProbes, views: readonly CapturedView[], options: BakeOptions, onProgress?: (share: number) => void): BakedSplats {
  const { count, detail, shine, inner, innerDepth, seed } = options;
  const clear = inner > 0;
  const split = splitSurface(surface, widestOf(probes.spacing) * LONGEST);
  const points = sampleSurface(split, { count: clear ? Math.min(count, INNER_STARTS) : count, detail: clear ? 0 : detail, density: sightOf(probes) }, (share) => onProgress?.(share * 0.35));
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
