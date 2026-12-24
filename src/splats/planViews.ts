import { seenIn, type CapturedView, type SurfacePoints } from './gatherColour';

/** Somewhere to take a picture from. */
export interface PlannedView {
  readonly eye: readonly [number, number, number];
  readonly target: readonly [number, number, number];
}

export interface ViewPlanOptions {
  /** Spacing of the splats to come, in metres. */
  readonly spacing: number;
  /** Pixels that one metre covers at a distance of one metre. */
  readonly focal: number;
  /** Distance to the nearest surface along a way, or infinity. */
  readonly clearance: (from: readonly number[], way: readonly number[]) => number;
}

/** Below this sharpness a place wants a closer look. */
const SHARP = 1.1;
/** Places that views could not reach are given up after so many. */
const PATIENCE = 2;
const PATCHES = 14;

/** Views on rings round a scene, low ones first, since that is where people stand. */
export function ringViews(center: readonly [number, number, number], radius: number, distance: number, rings: readonly (readonly [elevation: number, count: number])[]): PlannedView[] {
  void radius;
  return rings.flatMap(([elevation, count], ring) =>
    Array.from({ length: count }, (_, index) => {
      const turn = ((index + (ring % 2) / 2) / count) * Math.PI * 2;
      const rise = (elevation * Math.PI) / 180;
      return {
        eye: [center[0] + Math.sin(turn) * Math.cos(rise) * distance, center[1] + Math.sin(rise) * distance, center[2] + Math.cos(turn) * Math.cos(rise) * distance] as const,
        target: center
      };
    })
  );
}

/** Keeps count of what has been seen well, and says where to look next. */
export class ViewPlan {
  /** Best sharpness so far for each probe. */
  public readonly quality: Float32Array;
  private readonly tries: Uint8Array;
  private readonly cells: Int32Array;
  private readonly patches: number;

  public constructor(private readonly probes: SurfacePoints, private readonly options: ViewPlanOptions) {
    const { count, position, normal } = probes;
    this.quality = new Float32Array(count);
    this.tries = new Uint8Array(count);
    this.cells = new Int32Array(count);
    const low = [Infinity, Infinity, Infinity];
    const high = [-Infinity, -Infinity, -Infinity];
    for (let at = 0; at < count * 3; at += 1) {
      low[at % 3] = Math.min(low[at % 3], position[at]);
      high[at % 3] = Math.max(high[at % 3], position[at]);
    }
    const size = Math.max(...high.map((value, axis) => value - low[axis])) / PATCHES || 1;
    const names = new Map<string, number>();
    for (let index = 0; index < count; index += 1) {
      const at = index * 3;
      // Patches that look different ways need views of their own.
      const ways = [0, 1, 2].map((axis) => Math.round(normal[at + axis]));
      const name = [0, 1, 2].map((axis) => Math.floor((position[at + axis] - low[axis]) / size)).concat(ways).join();
      const cell = names.get(name) ?? names.size;
      names.set(name, cell);
      this.cells[index] = cell;
    }
    this.patches = names.size;
  }

  public add(view: CapturedView): void {
    const scale = this.options.spacing;
    for (let index = 0; index < this.probes.count; index += 1) {
      const { sharpness, facing } = seenIn(view, this.probes, index);
      if (sharpness > 0) {
        const value = (sharpness / this.probes.spacing[index]) * scale * Math.sqrt(facing);
        this.quality[index] = Math.max(this.quality[index], value);
      }
    }
  }

  /** Share of the surface that has been seen, and seen sharply. */
  public get seen(): { readonly any: number; readonly sharp: number } {
    let [any, sharp] = [0, 0];
    for (const value of this.quality) {
      any += value > 0 ? 1 : 0;
      sharp += value >= SHARP ? 1 : 0;
    }
    const all = Math.max(1, this.quality.length);
    return { any: any / all, sharp: sharp / all };
  }

  /** The view that helps most, or null when all that can be seen has been. */
  public next(): PlannedView | null {
    const { probes, options, quality, tries, cells } = this;
    const lacking = new Float32Array(this.patches);
    for (let index = 0; index < probes.count; index += 1) {
      if (tries[index] < PATIENCE) {
        lacking[cells[index]] += Math.max(0, 1 - quality[index] / SHARP) + (quality[index] === 0 ? 0.6 : 0);
      }
    }
    let worst = 0;
    lacking.forEach((value, cell) => {
      worst = value > lacking[worst] ? cell : worst;
    });
    if ((lacking[worst] ?? 0) < 1.5) {
      return null;
    }
    const middle = [0, 0, 0];
    const out = [0, 0, 0];
    let weight = 0;
    for (let index = 0; index < probes.count; index += 1) {
      if (cells[index] === worst && tries[index] < PATIENCE) {
        const share = Math.max(0, 1 - quality[index] / SHARP) + 0.01;
        weight += share;
        for (let axis = 0; axis < 3; axis += 1) {
          middle[axis] += probes.position[index * 3 + axis] * share;
          out[axis] += probes.normal[index * 3 + axis] * share;
        }
      }
    }
    const length = Math.hypot(...out) || 1;
    // Look at a real place of the patch, the nearest one to its middle.
    let [nearest, best] = [-1, Infinity];
    for (let index = 0; index < probes.count; index += 1) {
      if (cells[index] === worst && tries[index] < PATIENCE) {
        const off = Math.hypot(...[0, 1, 2].map((axis) => probes.position[index * 3 + axis] - middle[axis] / weight));
        const lack = quality[index] / SHARP;
        if (off * (1 + lack) < best) {
          [nearest, best] = [index, off * (1 + lack)];
        }
        tries[index] += 1;
      }
    }
    const target = [0, 1, 2].map((axis) => probes.position[nearest * 3 + axis]) as [number, number, number];
    const own = [0, 1, 2].map((axis) => probes.normal[nearest * 3 + axis]);
    const way = out.map((value, axis) => value / length * 0.7 + own[axis] * 0.3);
    const size = Math.hypot(...way) || 1;
    const unit = way.map((value) => value / size);
    const wanted = (options.focal * options.spacing) / SHARP / 1.15;
    const start = target.map((value, axis) => value + own[axis] * options.spacing);
    const reach = Math.min(wanted, options.clearance(start, unit) * 0.85);
    return { eye: target.map((value, axis) => value + unit[axis] * Math.max(reach, options.spacing * 6)) as [number, number, number], target };
  }
}
