import * as THREE from 'three';
import type { ProjectState } from '../app/ProjectState';
import { trianglesOf } from '../export/LevelExport';
import type { LevelSpec } from '../stones/DetailLevels';
import { loadPieces, piecesOf, readyPieces } from '../stones/DetailPieces';
import { PreviewBuilder } from './PreviewBuilder';
import { geometryKey } from './previewKey';
import { unpackMesh } from './PreviewPacket';

export interface BuiltLevel extends LevelSpec {
  /** Stones in the scene's own space. */
  readonly meshes: readonly THREE.Mesh[];
  readonly triangles: number;
}

export interface BuiltLevels {
  readonly levels: readonly BuiltLevel[];
  /** Distances of levels are multiples of this, in metres. */
  readonly size: number;
}

/** Why a build ended without levels: another one was asked for, or they are no longer wanted. */
export class LevelsSuperseded extends Error {
  public constructor() {
    super('The scene changed before its levels were built.');
    this.name = 'LevelsSuperseded';
  }
}

/** Identity of the meshes that a project's levels ask for. */
export function levelsKey(state: ProjectState): string {
  return `${geometryKey(state, 1)}${JSON.stringify(state.levels.map(({ detail }) => detail))}`;
}

/** Builds the levels of the scene on stage as they are exported, on a thread of its own, and keeps the last ones. */
export class LevelStore {
  private readonly material = new THREE.Material();
  private builder: PreviewBuilder | null = null;
  private key = '';
  private building: Promise<BuiltLevels> | null = null;
  private latest: BuiltLevels | null = null;
  /** Counts what was asked for and forgotten, as the same key can come back while an older build still runs. */
  private generation = 0;
  private supersede: () => void = () => undefined;

  /** The levels of a project, when they are built. */
  public ready(state: ProjectState): BuiltLevels | null {
    return this.key === levelsKey(state) && this.latest !== null ? this.withReach(state, this.latest) : null;
  }

  /** Build the levels; a request that a newer one replaces is rejected with `LevelsSuperseded`. */
  public async build(state: ProjectState): Promise<BuiltLevels> {
    const key = levelsKey(state);
    if (this.building === null || this.key !== key) {
      this.clear();
      this.key = key;
      const { generation } = this;
      this.building = new Promise((resolve, reject) => {
        this.supersede = () => reject(new LevelsSuperseded());
        this.request(state, generation).then(resolve, reject);
      });
      this.building.catch(() => {
        if (generation === this.generation) {
          this.clear();
        }
      });
    }
    return this.withReach(state, await this.building);
  }

  public get busy(): boolean {
    return this.building !== null && this.latest === null;
  }

  /** Forget the levels and free their geometry. */
  public clear(): void {
    this.generation += 1;
    this.supersede();
    this.builder?.cancel();
    this.latest?.levels.forEach(({ meshes }) => meshes.forEach(({ geometry }) => geometry.dispose()));
    this.latest = null;
    this.building = null;
    this.key = '';
  }

  private async request(state: ProjectState, generation: number): Promise<BuiltLevels> {
    const needed = piecesOf(state);
    await loadPieces(needed);
    if (generation !== this.generation) {
      throw new LevelsSuperseded();
    }
    const pieces = readyPieces(needed);
    this.builder ??= new PreviewBuilder();
    const { builder } = this;
    return new Promise((resolve, reject) => {
      builder.request(
        'levels',
        { state, draft: false, detail: 1, turn: 0, pieces },
        ({ levels, bounds }) => {
          if (generation !== this.generation) {
            reject(new LevelsSuperseded());
            return;
          }
          this.latest = {
            size: Math.max(bounds.radius, bounds.height),
            levels: levels.map((packed, index) => {
              const meshes = packed.map((mesh) => unpackMesh(mesh, this.material));
              return { ...state.levels[index], meshes, triangles: trianglesOf(meshes) };
            })
          };
          resolve(this.latest);
        },
        reject,
        { here: state.modelKey !== null }
      );
    });
  }

  /** Distances change without a new build. */
  private withReach({ levels: wanted }: ProjectState, { levels, size }: BuiltLevels): BuiltLevels {
    return { size, levels: levels.map((level, index) => ({ ...level, ...wanted[index] })) };
  }
}
