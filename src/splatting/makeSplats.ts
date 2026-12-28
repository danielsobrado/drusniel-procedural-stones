import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import { SPLAT_CONFIG } from '../config/splatConfig';
import type { LabRenderer } from '../engine/LabRenderer';
import { ringViews, sampleSurface, ViewPlan, type BakeOptions, type CapturedView, type PlannedView, type SplatCloud, type SplatSurface, type SurfaceProbes } from '../splats';
import { SceneCapture } from './SceneCapture';
import type { SplatReply, SplatRequest } from './splat.worker';

export interface MakeOptions extends BakeOptions {
  readonly tier: 'low' | 'medium' | 'high';
  /** Metres by which the shader raises level ground under snow. */
  readonly snowLift: number;
}

export interface MakeReport {
  readonly stage: string;
  /** 0 to 1 over everything. */
  readonly share: number;
}

export interface MadeSplats {
  readonly cloud: SplatCloud;
  /** Triangle under each splat, counted through all stones in their order. */
  readonly owner: Uint32Array;
  readonly views: number;
  /** Shares of the surface that were seen at all, and sharply. */
  readonly seen: number;
  readonly sharp: number;
  /** Typical distance between neighbours in metres. */
  readonly spacing: number;
  /** Milliseconds for the pictures and for the splats. */
  readonly times: { readonly pictures: number; readonly splats: number };
}

/** Share of the whole that the pictures take in the progress. */
const PICTURES = 0.6;
const FARTHEST = 1e6;
/** Metres to where a turned view aims. */
const ABOUT = 3;

/** The stones as one surface in the space of their group. */
export function surfaceOf(stones: readonly THREE.Mesh[], snowLift = 0): SplatSurface {
  const parts = stones.map((stone) => {
    stone.updateMatrix();
    const { geometry, matrix } = stone;
    const position = geometry.getAttribute('position');
    const normal = geometry.getAttribute('normal');
    return { position, normal, index: geometry.getIndex(), matrix, turn: new THREE.Matrix3().getNormalMatrix(matrix) };
  });
  const vertices = parts.reduce((sum, { position }) => sum + position.count, 0);
  const corners = parts.reduce((sum, { position, index }) => sum + (index?.count ?? position.count), 0);
  const surface = { position: new Float32Array(vertices * 3), normal: new Float32Array(vertices * 3), index: new Uint32Array(corners) };
  const point = new THREE.Vector3();
  let [vertex, corner] = [0, 0];
  for (const { position, normal, index, matrix, turn } of parts) {
    for (let at = 0; at < (index?.count ?? position.count); at += 1) {
      surface.index[corner + at] = vertex + (index?.getX(at) ?? at);
    }
    corner += index?.count ?? position.count;
    for (let at = 0; at < position.count; at += 1) {
      // The same lift as in the shader of the rocks.
      const lift = snowLift === 0 ? 0 : snowLift * THREE.MathUtils.smoothstep(normal.getY(at), 0.45, 0.9);
      point.fromBufferAttribute(position, at);
      point.y += lift;
      point.applyMatrix4(matrix).toArray(surface.position, (vertex + at) * 3);
      point.fromBufferAttribute(normal, at).applyMatrix3(turn).normalize().toArray(surface.normal, (vertex + at) * 3);
    }
    vertex += position.count;
  }
  return surface;
}

function areaOf({ position, index }: SplatSurface): number {
  const triangle = new THREE.Triangle();
  let area = 0;
  for (let at = 0; at < index.length; at += 3) {
    triangle.a.fromArray(position, index[at] * 3);
    triangle.b.fromArray(position, index[at + 1] * 3);
    triangle.c.fromArray(position, index[at + 2] * 3);
    area += triangle.getArea();
  }
  return area;
}

/** Turns of a view about where it stands, most of them level and some up to the roof. */
function viewsAbout({ eye, target }: PlannedView, turns: readonly (readonly [number, number])[]): PlannedView[] {
  const way = new THREE.Vector3(...target).sub(new THREE.Vector3(...eye)).setY(0).normalize();
  return turns.map(([turn, rise]) => {
    const aim = way.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(turn));
    aim.y = Math.tan(THREE.MathUtils.degToRad(rise));
    return { eye, target: aim.normalize().multiplyScalar(ABOUT).add(new THREE.Vector3(...eye)).toArray() };
  });
}

const pause = (): Promise<void> => new Promise((resolve) => setTimeout(resolve));

function runWorker(request: SplatRequest, moved: Transferable[], signal: AbortSignal, onProgress: (share: number) => void): Promise<SplatReply> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./splat.worker.ts', import.meta.url), { type: 'module' });
    const stop = (): void => {
      worker.terminate();
      reject(new DOMException('Stopped.', 'AbortError'));
    };
    signal.addEventListener('abort', stop, { once: true });
    const done = (): void => {
      signal.removeEventListener('abort', stop);
      worker.terminate();
    };
    worker.addEventListener('message', ({ data }: MessageEvent<SplatReply>) => {
      if ('progress' in data) {
        onProgress(data.progress);
      } else {
        done();
        if ('error' in data) {
          reject(new Error(data.error));
        } else {
          resolve(data);
        }
      }
    });
    worker.addEventListener('error', ({ message }) => {
      done();
      reject(new Error(message || 'The splats could not be made.'));
    });
    worker.addEventListener('messageerror', () => {
      done();
      reject(new Error('The finished splats could not be read.'));
    });
    try {
      worker.postMessage(request, moved);
    } catch (error) {
      done();
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

/** An approximate solid from a cloud, worked out on another thread. */
export async function solidOf(request: Extract<SplatRequest, { kind: 'solid' }>, signal: AbortSignal) {
  const reply = await runWorker(request, [], signal, () => undefined);
  return (reply as Extract<SplatReply, { solid: unknown }>).solid;
}

/** Make splats of the rocks on stage: look at them from all sides, then lay splats and colour them. */
export async function makeSplats(
  stage: LabRenderer,
  stones: readonly THREE.Mesh[],
  { tier, snowLift, ...options }: MakeOptions,
  signal: AbortSignal,
  onReport: (report: MakeReport) => void
): Promise<MadeSplats> {
  const { capture: plan } = SPLAT_CONFIG;
  const { size, views: most } = plan[tier];
  const began = performance.now();
  onReport({ stage: 'Reading the surface', share: 0 });
  await pause();
  const surface = surfaceOf(stones, snowLift);
  if (surface.index.length === 0) {
    throw new Error('There is no rock on stage to make splats of.');
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(surface.position, 3));
  geometry.setIndex(new THREE.BufferAttribute(surface.index.slice(), 1));
  const bvh = new MeshBVH(geometry);
  const ray = new THREE.Ray();
  const clearance = (from: readonly number[], way: readonly number[]): number => {
    ray.origin.fromArray(from);
    ray.direction.fromArray(way);
    return bvh.raycastFirst(ray, THREE.DoubleSide)?.distance ?? FARTHEST;
  };
  const points = sampleSurface(surface, { count: plan.probes, detail: 1 });
  const spacing = Math.sqrt(areaOf(surface) / options.count);
  const capture = new SceneCapture(stage, size);
  const large = new SceneCapture(stage, size * 2);
  const views: CapturedView[] = [];
  try {
    const watch = new ViewPlan(points, { spacing, focal: capture.focal, clearance });
    geometry.computeBoundingSphere();
    const { center, radius } = geometry.boundingSphere as THREE.Sphere;
    const middle = center.toArray();
    const toStones = stage.stoneGroup.matrixWorld.clone().invert();
    const look = {
      eye: stage.camera.position.clone().applyMatrix4(toStones).toArray(),
      target: stage.controls.target.clone().applyMatrix4(toStones).toArray()
    };
    // Inside a cave one looks about from where one stands; from outside it is seen from all round.
    const front = [look, ...viewsAbout(look, plan.front)];
    const queue = [...front, ...(stage.cave.shown ? viewsAbout(look, plan.about) : ringViews(middle, radius * plan.distance, plan.rings))];
    // From inside a cave the rings see only the outside, so at least half of the views are for what is still missing.
    const rings = Math.min(queue.length, Math.ceil(most * 0.5));
    const lift = new THREE.Vector3();
    while (views.length < most) {
      signal.throwIfAborted();
      const next = views.length < rings ? queue[views.length] : watch.next();
      if (next === null) {
        break;
      }
      lift.fromArray(next.eye).applyMatrix4(stage.stoneGroup.matrixWorld);
      lift.y = Math.max(lift.y, (stage.cave.shown ? stage.cave.groundAt(lift.x, lift.z) : stage.floor.landAt(lift.x, lift.z)) + plan.ground);
      // What one looks at first is what one looks at most, so it is taken larger.
      const view = (views.length < front.length ? large : capture).shoot({ eye: lift.applyMatrix4(toStones).toArray(), target: next.target }, radius);
      views.push(view);
      watch.add(view);
      onReport({ stage: `Picture ${views.length} of ${most}`, share: (PICTURES * views.length) / most });
      await pause();
    }
    const seen = Uint8Array.from(watch.quality, (value) => (value > 0 ? 1 : 0));
    const room = new Float32Array(points.count);
    for (let index = 0; index < points.count; index += 1) {
      const place = [0, 1, 2].map((axis) => points.position[index * 3 + axis]);
      const inward = [0, 1, 2].map((axis) => -points.normal[index * 3 + axis]);
      room[index] = clearance(place.map((value, axis) => value + inward[axis] * spacing * 0.2), inward);
    }
    const pictures = performance.now() - began;
    const probes: SurfaceProbes = { ...points, seen, room };
    const { any, sharp } = watch.seen;
    const reply = await runWorker(
      { kind: 'bake', surface, probes, views, options },
      views.flatMap(({ color, depth }) => [color.buffer as ArrayBuffer, depth.buffer as ArrayBuffer]),
      signal,
      (share) => onReport({ stage: 'Laying splats', share: PICTURES + (1 - PICTURES) * share })
    );
    const { baked } = reply as Extract<SplatReply, { baked: unknown }>;
    return { ...baked, views: views.length, seen: any, sharp, spacing, times: { pictures, splats: performance.now() - began - pictures } };
  } finally {
    capture.dispose();
    large.dispose();
    geometry.dispose();
  }
}
