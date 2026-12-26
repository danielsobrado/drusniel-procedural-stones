import * as THREE from 'three';
import { exportCave } from '../cave/CaveExport';
import type { CaveView } from '../cave/CaveView';
import { EXPORT_CONFIG } from '../config/exportConfig';
import type { ExportChoice } from '../ui/ExportDialog';
import { exportLevels, type CollisionKind, type ExportFile, type ExportLayout, type ExportLevel, type LevelExportOptions } from './LevelExport';
import { measureGlb, type ModelSize } from './measureGlb';
import { optimiseGlb, type OptimiseMode } from './optimiseGlb';
import { packTextures } from './gpuTextures';
import { levelErrors, seenFrom, toleranceAt } from './levelError';
import { storeAs, type PictureType } from './TexturedStoneExport';

export interface ModelSource extends Pick<LevelExportOptions, 'snowy' | 'name' | 'surface' | 'own' | 'places'> {
  readonly levels: readonly ExportLevel[];
  /** Radius of the scene in metres. */
  readonly radius: number;
  /** Radius or height, whichever is larger. */
  readonly size: number;
  readonly maxSlope: number;
  /** The cave on stage, if it is one. */
  readonly cave?: CaveView;
  /** The ground within a distance of the middle. */
  ground(reach: number): THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  /** The trees on stage. */
  trees(): readonly THREE.Mesh[];
}

export interface Model {
  readonly files: readonly ExportFile[];
  readonly sizes: readonly ModelSize[];
  /** Metres from which each chosen level looks like the nearest one. */
  readonly distances: readonly number[];
}

const errorsOf = new WeakMap<readonly ExportLevel[], readonly number[]>();
let writesWebp: boolean | null = null;

/** The type that pictures are written as at first; GPU textures are made from lossless ones. */
function pictureType(wanted: string): PictureType {
  if (wanted === 'webp') {
    writesWebp ??= document.createElement('canvas').toDataURL('image/webp').startsWith('data:image/webp');
    return writesWebp ? 'image/webp' : 'image/jpeg';
  }
  return wanted === 'jpeg' ? 'image/jpeg' : 'image/png';
}

/** Everything a choice in the export dialog makes, with its sizes. */
export async function buildModel(source: ModelSource, choice: ExportChoice): Promise<Model> {
  const { name, cave, size, radius, places, maxSlope } = source;
  const errors = errorsOf.get(source.levels) ?? levelErrors(source.levels);
  errorsOf.set(source.levels, errors);
  const change = Number(choice.simplify);
  const tolerances = choice.levels.map((index) => toleranceAt(change, errors[index]));
  // The first level of a file is the nearest one, however coarse it is.
  const distances = choice.levels.map((index, place) => (place === 0 ? 0 : Math.round(seenFrom(errors[index] + tolerances[place]))));
  const levels = choice.levels.map((index, place) => ({ ...source.levels[index], reach: distances[place] / size }));
  const options = { name, distances, layout: choice.layout as ExportLayout, collision: choice.collision as CollisionKind };
  const plain = choice.textures === 'none';
  const textureSize = Number(choice.textures) || undefined;
  const type = pictureType(choice.pictures);
  const ground = cave === undefined && choice.ground ? source.ground(radius * EXPORT_CONFIG.ground.reach) : undefined;
  if (ground !== undefined) {
    storeAs(ground.material.map, type);
    ground.material.map = plain ? null : ground.material.map;
  }
  try {
    const written = cave === undefined
      ? await exportLevels(levels, {
          ...options, joined: choice.joined, places, textureSize, pictureType: type, ground, snowy: source.snowy,
          ...(choice.trees && { trees: source.trees() }),
          ...(!plain && { surface: source.surface, own: source.own }),
          ...(choice.walkable && { maxSlope })
        })
      : await exportCave(levels, cave, { ...options, lit: choice.lit });
    const files: ExportFile[] = [];
    for (const file of written) {
      const data = choice.pictures === 'gpu' ? await packTextures(file.data) : file.data;
      files.push({ name: file.name, data: await optimiseGlb(data, { mode: choice.optimise as OptimiseMode, tolerances, lightCollision: choice.collision === 'light' }) });
    }
    return { files, sizes: files.map(({ data }) => measureGlb(data)), distances };
  } finally {
    ground?.geometry.dispose();
    ground?.material.dispose();
  }
}
