import { ColourGather, type CapturedView, type SurfacePoints } from './gatherColour';
import { innerSplats } from './innerSplats';
import { fillUnseen, mixedColours, shapeSplats, sharpenColours } from './shapeSplats';
import { createCloud, joinClouds, pickSplats, type SplatCloud } from './SplatCloud';
import { PointGrid, sampleSurface, type SplatSurface } from './surfaceSampler';

export interface BakeOptions {
  /** All splats, inner ones too. */
  readonly count: number;
  readonly detail: number;
  /** Keep how the colour changes with the view. */
  readonly shine: boolean;
  /** Clearness of the rock from 0 to 1; above 0 light, veins and bubbles show beneath the surface. */
  readonly inner: number;
  /** Deepest that inner splats lie, in metres. */
  readonly innerDepth: number;
  readonly seed: number;
}

/** A first look at the surface: which places can be seen, and how thick the rock is under them. */
export interface SurfaceProbes extends SurfacePoints {
  readonly seen: Uint8Array;
  readonly room: Float32Array;
}

export interface BakedSplats {
  readonly cloud: SplatCloud;
  /** Splats of the surface come first, then the soft ground beneath a clear surface; the rest lies inside. */
  readonly surface: number;
  readonly backing: number;
}

const SURFACE_OPACITY = 0.98;
/** Clearest that the surface gets, so that it keeps its shape. */
const CLEAREST = 0.5;
const INNER_SHARE = 0.16;
const BACKING_SHARE = 0.2;
/** Probes looked at round a splat, in spacings of the probes. */
const PROBE_REACH = 1.8;

/** Something of the nearest probe of a place. */
function nearestProbe(probes: SurfaceProbes): (x: number, y: number, z: number) => number {
  let widest = 0;
  for (const value of probes.spacing) {
    widest = Math.max(widest, value);
  }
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
  let widest = 0;
  for (const value of probes.spacing) {
    widest = Math.max(widest, value);
  }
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
  const innerCount = inner > 0 ? Math.floor(count * INNER_SHARE) : 0;
  const backingCount = inner > 0 ? Math.floor(count * BACKING_SHARE) : 0;
  const points = sampleSurface(surface, { count: count - innerCount - backingCount, detail, density: sightOf(probes) }, (share) => onProgress?.(share * 0.35));
  const gather = new ColourGather(points, shine);
  views.forEach((view, index) => {
    gather.add(view);
    onProgress?.(0.35 + (0.35 * (index + 1)) / views.length);
  });
  const { color, sh1, seen } = gather.finish();
  let widest = 0;
  for (const value of points.spacing) {
    widest = Math.max(widest, value);
  }
  const grid = new PointGrid(points.position, (widest || 1) * 1.2).addAll();
  const known = fillUnseen(points, grid, color, seen);
  onProgress?.(0.78);
  const sharp = sharpenColours(points, grid, color);
  onProgress?.(0.92);
  const { scale, rotation } = shapeSplats(points, grid);
  const whole = createCloud(points.count, shine);
  whole.position.set(points.position);
  whole.scale.set(scale);
  whole.rotation.set(rotation);
  whole.color.set(sharp);
  whole.opacity.fill(SURFACE_OPACITY - (SURFACE_OPACITY - CLEAREST) * Math.min(1, inner));
  if (sh1 !== null) {
    whole.sh1?.set(sh1);
  }
  const places = Uint32Array.from({ length: points.count }, (_, index) => index).filter((index) => known[index] === 1);
  const front = places.length === points.count ? whole : pickSplats(whole, places);
  if (inner <= 0) {
    onProgress?.(1);
    return { cloud: front, surface: front.count, backing: 0 };
  }
  const probeAt = nearestProbe(probes);
  const room = new Float32Array(points.count);
  for (let index = 0; index < points.count; index += 1) {
    const probe = probeAt(points.position[index * 3], points.position[index * 3 + 1], points.position[index * 3 + 2]);
    room[index] = probe < 0 ? 0 : probes.room[probe];
  }
  const soft = mixedColours(points, grid, color, 3);
  const backing = pickSplats(whole, places.subarray(0, backingCount));
  const growth = Math.sqrt(points.count / Math.max(1, backing.count));
  backing.opacity.fill(SURFACE_OPACITY);
  backing.sh1?.fill(0);
  for (let index = 0; index < backing.count; index += 1) {
    const from = places[index];
    const by = Math.min(innerDepth, room[from] * 0.45);
    for (let axis = 0; axis < 3; axis += 1) {
      backing.position[index * 3 + axis] -= points.normal[from * 3 + axis] * by;
      backing.color[index * 3 + axis] = soft[from * 3 + axis];
      backing.scale[index * 3 + axis] = points.spacing[from] * growth * (axis === 2 ? 0.1 : 0.66);
    }
  }
  const depths = innerSplats(points, grid, soft, room.map((value) => value * 0.45), { count: innerCount, amount: Math.min(1, inner), depth: innerDepth, seed });
  onProgress?.(1);
  return { cloud: joinClouds([front, backing, depths]), surface: front.count, backing: backing.count };
}
