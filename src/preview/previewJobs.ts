import * as THREE from 'three';
import { hasSceneSize, stageSize, type ProjectState } from '../app/ProjectState';
import { isFacetedRockId } from '../config/facetedRockConfig';
import { WALK_CONFIG } from '../config/walkConfig';
import { groundFieldOptions } from '../floor/FloorSystem';
import { computeGroundField } from '../floor/GroundField';
import { floorAtSize } from '../stones/SceneSize';
import { generateStoneFormMesh } from '../stones/StoneGeneration';
import { buildStoneGeometry } from '../stones/StonePipeline';
import {
  buildClusterPreview,
  buildLevelPreviews,
  buildSinglePreview,
  settingsFromProject,
  type StonePreviewResult
} from '../stones/StonePreview';
import type { PieceSet } from '../world/stones/pieces/PieceGeometry';
import { buildCourse, platformMatrix } from '../walk/CourseBuilder';
import { groundOfTrails } from '../world/stones/trails/TrailBed';
import { analyseWalkability } from '../walk/Walkability';
import { DRESSING_CONFIG } from '../config/dressingConfig';
import { FORMATION_CONFIG } from '../config/formationConfig';
import { massifControls } from '../land/massifControls';
import { createStoneAssetGeometry } from '../library/three/StoneGeometryAdapter';
import { buildStoneSurfaceData } from '../stones/StoneSurface';
import { generateMassif } from '../world/land/Massif';
import { geometryKey } from './previewKey';
import { thinGeometry, type Simplifier } from './thinMesh';
import {
  packGeometry,
  packMesh,
  type PackedGeometry,
  type CoursePacket,
  type LevelsPacket,
  type PreviewPacket
} from './PreviewPacket';

export interface PreviewJob {
  /** Geometry of the detail pieces the rocks are built from. */
  readonly pieces?: PieceSet;
  readonly state: ProjectState;
  /** Build a coarse mesh, for a control that is still being dragged. */
  readonly draft: boolean;
  /** Scales the mesh density of the rocks that support it. */
  readonly detail: number;
  /** Metres by which surfaces of a formation may move to save triangles. */
  readonly tolerance?: number;
  /** How far the turntable has turned the stones, in radians. */
  readonly turn: number;
}

export interface JobResults {
  readonly preview: PreviewPacket;
  readonly course: CoursePacket;
  readonly levels: LevelsPacket;
}

export type JobKind = keyof JobResults;

const placeholder = new THREE.Material();
let latest: { readonly key: string; readonly preview: StonePreviewResult } | undefined;

/** Ground changes ask for the same stones again, so the last scene is kept. */
function stonesOf(state: ProjectState, detail: number, pieces?: PieceSet): StonePreviewResult {
  const key = geometryKey(state, detail);
  if (latest?.key !== key) {
    const preview =
      state.mode === 'single'
        ? buildSinglePreview(state, placeholder, detail, pieces)
        : buildClusterPreview(state, placeholder, detail, pieces);
    latest = { key, preview };
  }
  return latest.preview;
}

let massif: { readonly key: string; readonly geometry: THREE.BufferGeometry } | undefined;

/** The mountainside of a scene; changes to its rocks leave it as it is. */
function massifOf(state: ProjectState, draft: boolean, simplifier?: Simplifier): PackedGeometry | undefined {
  const floor = floorAtSize(state.floor, stageSize(state));
  if (floor.massif === 0 || !hasSceneSize(state)) {
    return undefined;
  }
  const settings = settingsFromProject(state);
  const controls = massifControls(floor);
  const key = JSON.stringify([settings, controls, draft]);
  if (massif?.key !== key) {
    const mesh = generateMassif(state.seed, controls, draft ? FORMATION_CONFIG.mesh.farDetail : 1);
    const geometry = createStoneAssetGeometry({ mesh, surface: buildStoneSurfaceData(mesh, settings) });
    massif = { key, geometry: simplifier === undefined ? geometry : thinGeometry(geometry, DRESSING_CONFIG.thinning.far, simplifier) };
  }
  return packGeometry(massif.geometry);
}

function buildPreview({ state, draft, detail, turn, pieces, tolerance = 0 }: PreviewJob, simplifier?: Simplifier): PreviewPacket {
  const { meshes, bounds, sculpt, stand, view, trails, cave } = stonesOf(state, detail, pieces);
  const turned = new THREE.Matrix4().makeRotationY(turn);
  const ground = computeGroundField(
    meshes.filter(({ userData }) => userData.worn !== true).map((mesh) => {
      mesh.updateMatrix();
      return {
        positions: mesh.geometry.getAttribute('position').array,
        indices: mesh.geometry.getIndex()?.array ?? [],
        matrix: new THREE.Matrix4().multiplyMatrices(turned, mesh.matrix).elements
      };
    }),
    { ...groundFieldOptions(floorAtSize(state.floor, stageSize(state)), bounds.radius), worn: trails && turn === 0 ? groundOfTrails(trails) : undefined, trailSnow: state.paths.snowed }
  );
  const [first] = meshes;
  return {
    // What was meshed on a lattice has triangles to spare.
    meshes: meshes.map((mesh) => simplifier === undefined || tolerance === 0 || mesh.userData.grid === undefined
      ? packMesh(mesh)
      : { ...packMesh(mesh), geometry: packGeometry(thinGeometry(mesh.geometry, tolerance, simplifier)) }),
    bounds,
    draft,
    ground,
    massif: massifOf(state, draft, simplifier),
    stand,
    view,
    trails,
    cave,
    sculpt: sculpt && { base: sculpt.base, key: sculpt.key },
    walkability:
      state.mode === 'single'
        ? analyseWalkability(
            {
              positions: first.geometry.getAttribute('position').array as Float32Array,
              indices: first.geometry.getIndex()?.array as Uint16Array
            },
            first.scale.x,
            state.walk.maxSlope
          )
        : undefined
  };
}

/** Ground shaped by the course reaches this far, in metres. */
export const WALK_REACH = 26;

/** Mesh density of the many carved stones on a walking course. */
const COURSE_DETAIL = 0.6;

function buildWalkCourse({ state, detail }: PreviewJob): CoursePacket {
  const settings = settingsFromProject(state);
  const stones = Array.from({ length: WALK_CONFIG.course.variants }, (_, variant) =>
    generateStoneFormMesh(
      { ...settings, seed: state.seed + variant },
      isFacetedRockId(state.archetype) ? COURSE_DETAIL * detail : undefined
    )
  );
  const { platforms, collision, spawn } = buildCourse(
    (index) => stones[index % stones.length],
    state.walk
  );
  return {
    platforms: platforms.map(({ platform, mesh }) => ({
      platform,
      geometry: packGeometry(buildStoneGeometry(mesh, settings))
    })),
    ground: computeGroundField(
      platforms.map(({ platform, mesh }) => ({
        positions: mesh.positions,
        indices: mesh.indices,
        matrix: platformMatrix(platform).elements
      })),
      groundFieldOptions(state.floor, WALK_REACH)
    ),
    collision: packGeometry(collision),
    spawn: [spawn.x, spawn.y, spawn.z]
  };
}

function buildLevels({ state, pieces }: PreviewJob): LevelsPacket {
  const levels = buildLevelPreviews(state, placeholder, pieces);
  return { levels: levels.map(({ meshes }) => meshes.map(packMesh)), bounds: levels[0].bounds };
}

/** Do a job; meshes are only thinned with a simplifier at hand. */
export function runJob<Kind extends JobKind>(kind: Kind, job: PreviewJob, simplifier?: Simplifier): JobResults[Kind] {
  const jobs: { readonly [Key in JobKind]: (job: PreviewJob, simplifier?: Simplifier) => JobResults[Key] } = {
    preview: buildPreview,
    course: buildWalkCourse,
    levels: buildLevels
  };
  return jobs[kind](job, simplifier);
}
