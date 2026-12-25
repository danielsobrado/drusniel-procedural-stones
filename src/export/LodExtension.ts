import type * as THREE from 'three';
import type { GLTFExporterPlugin, GLTFWriter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import type { LevelSpec } from '../stones/DetailLevels';

export const LOD_EXTENSION = 'MSFT_lod';
const COVERAGE = 'MSFT_screencoverage';
/** Metres from which each level is meant to be seen, for engines that switch by distance. */
const DISTANCES = 'lodDistances';
/** Half the field of view that distances are turned into screen shares for. */
const HALF_VIEW = Math.tan((25 * Math.PI) / 180);

interface WriterInternals {
  readonly json: {
    readonly nodes: { extensions?: Record<string, unknown>; extras?: Record<string, unknown> }[];
  };
  readonly nodeMap: ReadonlyMap<THREE.Object3D, number>;
}

/** Share of the screen's height at which each level gives way to the next; the last one stays. */
export function screenCoverage(levels: readonly LevelSpec[]): number[] {
  return levels.map((_, index) => {
    const next = levels[index + 1];
    return next === undefined ? 0 : Number(Math.min(1, 1 / (HALF_VIEW * Math.max(next.reach, 0.1))).toFixed(4));
  });
}

/** Writes nodes as levels of detail of the first one. */
export function lodPlugin(nodes: readonly THREE.Object3D[], levels: readonly LevelSpec[], distances?: readonly number[]) {
  return (writer: GLTFWriter): GLTFExporterPlugin => ({
    afterParse: () => {
      const { json, nodeMap } = writer as unknown as WriterInternals;
      const [first, ...ids] = nodes.map((node) => nodeMap.get(node) as number);
      json.nodes[first].extensions = { ...json.nodes[first].extensions, [LOD_EXTENSION]: { ids } };
      json.nodes[first].extras = { ...json.nodes[first].extras, [COVERAGE]: screenCoverage(levels), ...(distances && { [DISTANCES]: distances }) };
      writer.extensionsUsed[LOD_EXTENSION] = true;
    }
  });
}
