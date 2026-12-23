import type { QualityLevel } from './dressingConfig';
import data from './library.generated.json';

export interface LevelSpec {
  /** Mesh density, 1 for near views. */
  readonly detail: number;
  /** Viewing distance the level starts at, in multiples of the scene's size. */
  readonly reach: number;
}

interface LibraryConfig {
  readonly levels: readonly LevelSpec[];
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
