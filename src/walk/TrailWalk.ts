import * as THREE from 'three';
import type { Trail } from '../world/stones/trails/TrailPlan';
import type { WalkableCourse } from './CourseBuilder';
import type { PlacedPlatform } from './WalkCourse';

/** Metres between the marks that the pilot walks to. */
const STRIDE = 1.8;
const SPAWN_LIFT = 0.4;
const LOOK_AHEAD = 12;
const VIEW = { back: 5.4, up: 2.9 } as const;

/** Marks along a trail, in the form of a course, so that the pilot can walk it. */
export function trailCourse({ points }: Trail): PlacedPlatform[] {
  const spacing = points.length > 1 ? Math.hypot(points[1].x - points[0].x, points[1].z - points[0].z) : STRIDE;
  const step = Math.max(1, Math.round(STRIDE / Math.max(spacing, 0.05)));
  const last = points.length - 1;
  const marks = points.map((_, at) => at).filter((at) => at % step === 0 && last - at >= step / 2);
  return [...marks, last].map((at, index, all): PlacedPlatform => {
    const [point, before] = [points[at], points[all[index - 1] ?? at]];
    return {
      section: 'trail',
      label: index === all.length - 1 ? 'Viewpoint' : `${Math.round((at / last) * 100)}% of the trail`,
      radius: point.half,
      gap: 0,
      rise: point.y - before.y,
      slope: 0,
      index,
      x: point.x,
      z: point.z,
      heading: Math.atan2(point.x - before.x, point.z - before.z),
      top: point.y
    };
  });
}

/** Walk a scene along one of its trails, from the ground up. */
export function onTrail(scene: WalkableCourse, trail: Trail, groundAt: (x: number, z: number) => number): WalkableCourse {
  const [{ x, y, z }, ...rest] = trail.points;
  const ahead = rest[Math.min(rest.length - 1, LOOK_AHEAD)];
  const away = Math.hypot(ahead.x - x, ahead.z - z) || 1;
  return {
    ...scene,
    platforms: trailCourse(trail).map((platform) => ({ platform })),
    spawn: new THREE.Vector3(x, Math.max(y, groundAt(x, z)) + SPAWN_LIFT, z),
    // Look along the trail from behind the walker.
    view: new THREE.Vector3((-(ahead.x - x) / away) * VIEW.back, VIEW.up, (-(ahead.z - z) / away) * VIEW.back)
  };
}
