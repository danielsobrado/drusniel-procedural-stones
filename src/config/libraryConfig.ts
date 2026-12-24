import type { QualityLevel } from './dressingConfig';
import data from './library.generated.json';

export interface LevelSpec {
  /** Mesh density, 1 for near views. */
  readonly detail: number;
  /** Viewing distance the level starts at, in multiples of the scene's size. */
  readonly reach: number;
}

export interface LevelSet {
  readonly label: string;
  readonly levels: readonly LevelSpec[];
}

interface LibraryConfig {
  readonly levels: readonly LevelSpec[];
  readonly mostLevels: number;
  readonly levelSets: Readonly<Record<string, LevelSet>>;
  readonly fitTriangles: readonly number[];
  /** Shares of the last level's values that an added one starts with; `first` is the distance after a lone level. */
  readonly addedLevel: LevelSpec & { readonly first: number };
  readonly sceneSize: {
    readonly sizes: Readonly<Record<string, { readonly label: string; readonly size: number }>>;
    readonly thrift: number;
    readonly columnGrowth: number;
    readonly mostRocks: number;
  };
  readonly leastSubdivision: number;
  readonly chipDetail: number;
  readonly quality: Exclude<QualityLevel, 'auto'>;
  readonly contact: { readonly resolution: number; readonly reach: number };
  readonly generatedSurface: {
    readonly resolution: number;
    readonly cells: readonly number[];
    readonly gain: number;
    readonly relief: number;
    readonly base: number;
    readonly range: number;
  };
}

export const LIBRARY_CONFIG = data as unknown as LibraryConfig;
