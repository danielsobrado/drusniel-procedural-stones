import * as THREE from 'three';
import { exportCave } from '../cave/CaveExport';
import type { CaveView } from '../cave/CaveView';
import { EXPORT_CONFIG } from '../config/exportConfig';
import type { ExportChoice } from '../ui/ExportDialog';
import { exportLevels, type CollisionKind, type ExportFile, type ExportLayout, type ExportLevel, type LevelExportOptions } from './LevelExport';
import { measureGlb, type ModelSize } from './measureGlb';
import { optimiseGlb, type OptimiseMode } from './optimiseGlb';
import { storeAsPhoto } from './TexturedStoneExport';

export interface ModelSource extends Pick<LevelExportOptions, 'name' | 'surface' | 'own' | 'places'> {
  readonly levels: readonly ExportLevel[];
  /** Radius of the scene in metres. */
  readonly radius: number;
  readonly maxSlope: number;
  /** The cave on stage, if it is one. */
  readonly cave?: CaveView;
  /** The ground within a distance of the middle. */
  ground(reach: number): THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
}

export interface Model {
  readonly files: readonly ExportFile[];
  readonly sizes: readonly ModelSize[];
}

/** Everything a choice in the export dialog makes, with its sizes. */
export async function buildModel(source: ModelSource, choice: ExportChoice): Promise<Model> {
  const { name, cave, radius, places, maxSlope } = source;
  const levels = choice.levels.map((index) => source.levels[index]);
  const options = { name, layout: choice.layout as ExportLayout, collision: choice.collision as CollisionKind };
  const plain = choice.textures === 'none';
  const textureSize = Number(choice.textures) || undefined;
  const ground = cave === undefined && choice.ground ? source.ground(radius * EXPORT_CONFIG.ground.reach) : undefined;
  if (ground !== undefined) {
    storeAsPhoto(ground.material.map, textureSize !== undefined);
    ground.material.map = plain ? null : ground.material.map;
  }
  try {
    const written = cave === undefined
      ? await exportLevels(levels, {
          ...options, joined: choice.joined, places, textureSize, ground,
          ...(!plain && { surface: source.surface, own: source.own }),
          ...(choice.walkable && { maxSlope })
        })
      : await exportCave(levels, cave, { ...options, lit: choice.lit });
    const files: ExportFile[] = [];
    for (const file of written) {
      files.push({
        name: file.name,
        data: await optimiseGlb(file.data, { mode: choice.optimise as OptimiseMode, keep: Number(choice.keep), lightCollision: choice.collision === 'light' })
      });
    }
    return { files, sizes: files.map(({ data }) => measureGlb(data)) };
  } finally {
    ground?.geometry.dispose();
    ground?.material.dispose();
  }
}
