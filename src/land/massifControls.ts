import type { FloorSettings } from '../floor/FloorSystem';
import type { MassifControls } from '../world/land/Massif';

export function massifControls(floor: FloorSettings): MassifControls {
  return {
    height: floor.massif, start: floor.massifStart, bearing: floor.massifBearing, arc: floor.massifArc,
    crags: floor.massifCrags, snow: floor.massifSnow
  };
}
