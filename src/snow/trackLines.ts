import { SNOW_CONFIG } from '../config/snowConfig';
import type { SnowSettings } from './SnowSettings';

/** What a trail has to know about the ground it crosses. */
export interface TrackGround {
  /** Radius of the scene and half width of the area for marks, in metres. */
  readonly reach: number;
  readonly half: number;
  /** Metres to the nearest rock; 0 under one. */
  readonly clearanceAt: (x: number, z: number) => number;
  readonly heightAt: (x: number, z: number) => number;
  /** Height of water, where there is any. */
  readonly waterLevel?: number;
}

export type TrackPoint = readonly [x: number, z: number];

const DEGREE = Math.PI / 180;
const STEP = 0.25;
/** Turn from one trail to the next, in degrees. */
const FAN = 67;
const EASE = { rounds: 60, probe: 0.35, push: 0.5, smooth: 0.45 } as const;
/** A trail nearer to rock than this share of its room has met it; shorter stretches are dropped. */
const MET = 0.4;
const SHORTEST = 2.4;

function ease(points: [number, number][], ground: TrackGround, away: TrackPoint, room: number): void {
  const { clearanceAt } = ground;
  for (let round = 0; round < EASE.rounds; round += 1) {
    for (const point of points) {
      const clear = clearanceAt(...point);
      if (clear >= room) {
        continue;
      }
      const [x, z] = point;
      let dx = clearanceAt(x + EASE.probe, z) - clearanceAt(x - EASE.probe, z);
      let dz = clearanceAt(x, z + EASE.probe) - clearanceAt(x, z - EASE.probe);
      if (!Number.isFinite(dx + dz) || Math.hypot(dx, dz) < 1e-3) {
        [dx, dz] = away;
      }
      const length = Math.hypot(dx, dz);
      const push = Math.min(room - clear, room) * EASE.push;
      point[0] += (dx / length) * push;
      point[1] += (dz / length) * push;
    }
    for (let at = 1; at < points.length - 1; at += 1) {
      for (const axis of [0, 1] as const) {
        const middle = (points[at - 1][axis] + points[at + 1][axis]) / 2;
        points[at][axis] += (middle - points[at][axis]) * EASE.smooth;
      }
    }
  }
}

function resample(points: readonly TrackPoint[]): TrackPoint[] {
  const even: TrackPoint[] = [points[0]];
  let left = STEP;
  for (let at = 1; at < points.length; at += 1) {
    const [from, to] = [points[at - 1], points[at]];
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    while (left <= length) {
      const share = left / length;
      even.push([from[0] + (to[0] - from[0]) * share, from[1] + (to[1] - from[1]) * share]);
      left += STEP;
    }
    left -= length;
  }
  return even;
}

/** Lines that trails follow: across the stage, round the rocks, and ending at water. */
export function trackLines(settings: SnowSettings, ground: TrackGround, width: number): TrackPoint[][] {
  const { half, reach, clearanceAt, heightAt, waterLevel = -Infinity } = ground;
  const { clear, dry } = SNOW_CONFIG.field;
  const room = clear + width;
  const lines: TrackPoint[][] = [];
  for (let trail = 0; trail < settings.trails; trail += 1) {
    const bearing = (settings.trackBearing + trail * FAN) * DEGREE;
    const along: TrackPoint = [Math.sin(bearing), Math.cos(bearing)];
    const side: TrackPoint = [Math.cos(bearing), -Math.sin(bearing)];
    const aside = settings.trackAside * reach * (trail % 2 === 0 ? 1 : -0.8);
    const phase = settings.trackSeed * 1.7 + trail * 2.3;
    const count = Math.ceil((2.4 * half) / STEP);
    const points = Array.from({ length: count }, (_, at): [number, number] => {
      const way = 1.2 * half - at * STEP;
      const bend = Math.sin((way / reach) * 1.5 + phase) * 0.3 + Math.sin((way / reach) * 3.7 + phase * 2) * 0.08;
      const off = aside + bend * settings.trackBend * reach;
      return [along[0] * way + side[0] * off, along[1] * way + side[1] * off];
    });
    const sign = aside < 0 ? -1 : 1;
    ease(points, ground, [side[0] * sign, side[1] * sign], room);
    let line: TrackPoint[] = [];
    const finish = (): void => {
      if (line.length * STEP >= SHORTEST) {
        lines.push(line);
      }
      line = [];
    };
    for (const point of resample(points)) {
      const open = Math.max(Math.abs(point[0]), Math.abs(point[1])) < half - width - STEP &&
        clearanceAt(...point) > width + clear * MET && heightAt(...point) > waterLevel + dry;
      if (open) {
        line.push(point);
      } else {
        finish();
      }
    }
    finish();
  }
  return lines;
}
