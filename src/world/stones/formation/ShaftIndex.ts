import { shaftBox, shaftDistance, type Shaft } from './FormationField';

const BUCKET = 0.75;
/** Most that a tilted crown rises per metre from its centre. */
const STEEPEST_CROWN = 0.8;
/** Below the rim, where a tilted or cut crown is still solid. */
const TOP_PROBE = 0.12;
const BUCKET_KEY = 4096;

interface Entry {
  readonly body: number;
  readonly shaft: Shaft;
}

/** Finds the shafts near a point, for questions about a whole formation. */
export class ShaftIndex {
  private readonly buckets = new Map<number, Entry[]>();

  /** Points farther than `reach` from every shaft report `reach`. */
  public constructor(
    bodies: readonly (readonly Shaft[])[],
    private readonly reach: number
  ) {
    bodies.forEach((shafts, body) => {
      for (const shaft of shafts) {
        const [low, high] = shaftBox(shaft, reach);
        for (let x = Math.floor(low[0] / BUCKET); x <= Math.floor(high[0] / BUCKET); x += 1) {
          for (let z = Math.floor(low[2] / BUCKET); z <= Math.floor(high[2] / BUCKET); z += 1) {
            const key = x * BUCKET_KEY + z;
            const bucket = this.buckets.get(key);
            if (bucket === undefined) {
              this.buckets.set(key, [{ body, shaft }]);
            } else {
              bucket.push({ body, shaft });
            }
          }
        }
      }
    });
  }

  /** Height of the highest shaft at a spot, or the floor. */
  public topAt(x: number, z: number): number {
    const key = Math.floor(x / BUCKET) * BUCKET_KEY + Math.floor(z / BUCKET);
    let top = 0;
    for (const { shaft } of this.buckets.get(key) ?? []) {
      if (shaft.top > top && shaftDistance(shaft, x, shaft.top - TOP_PROBE, z, 0, 0) < 0) {
        top = shaft.top;
      }
    }
    return top;
  }

  /** Distance to the nearest shaft, optionally leaving out one body. */
  public distance(x: number, y: number, z: number, except = -1): number {
    const key = Math.floor(x / BUCKET) * BUCKET_KEY + Math.floor(z / BUCKET);
    let nearest = this.reach;
    for (const { body, shaft } of this.buckets.get(key) ?? []) {
      if (body === except || y - shaft.top - shaft.radius * STEEPEST_CROWN > nearest) {
        continue;
      }
      const rise = Math.max(0, y - shaft.foot);
      const away = Math.hypot(x - shaft.x - shaft.leanX * rise, z - shaft.z - shaft.leanZ * rise);
      if (away - shaft.radius < nearest) {
        nearest = Math.min(nearest, shaftDistance(shaft, x, y, z, 0, 0));
      }
    }
    return nearest;
  }
}
