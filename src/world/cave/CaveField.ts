import type { SolidField } from '../stones/formation/DualContour';
import type { Bounds } from '../stones/formation/FormationField';
import { CAVE_PLAN } from '../../config/caveConfig';
import type { CaveShape } from './CaveShape';

/** Depth of ice behind the walls that belongs to the lining. */
const LINING = 2.6;

/** The ice round the hollow as a solid for meshing and mining. */
export class CaveField implements SolidField<number> {
  public readonly parts = [0] as const;
  public readonly bounds: Bounds;
  public readonly slack: number;

  public constructor(public readonly cave: CaveShape) {
    const { width, height, bend, scallopDepth, ribs, rock } = cave.controls;
    const across = width / 2 + bend * 1.4 + LINING;
    this.slack = scallopDepth * (rock > 0 ? 3.4 : 2.2) + ribs + 0.3 + (cave.controls.folds > 0 ? CAVE_PLAN.folds.broad.depth : 0);
    this.bounds = { min: [-across, -0.7, -cave.half - 1], max: [across, height + LINING + 0.6, cave.half + LINING] };
  }

  public boxOf(): readonly [readonly [number, number, number], readonly [number, number, number]] {
    const { min, max } = this.bounds;
    return [[min[0] - 9, min[1] - 9, min[2] - 9], [max[0] + 9, max[1] + 9, max[2] + 9]];
  }

  public shape(x: number, y: number, z: number): number {
    return Math.max(this.cave.plain(x, y, z), this.cave.hollow(x, y, z) - LINING);
  }

  public surface(x: number, y: number, z: number): number {
    return Math.max(this.cave.ice(x, y, z), this.cave.hollow(x, y, z) - LINING);
  }

  /** Whether a point lies on the wall that a viewer can see, not on the back of the lining. */
  public shows(x: number, y: number, z: number): boolean {
    return this.cave.hollow(x, y, z) < LINING - 0.4;
  }
}
