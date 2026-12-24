import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { computeSmoothNormals } from '../world/stones/MeshSignals';
import type { StoneMeshData } from '../world/stones/StoneGeometry';
import { WALK_CONFIG } from '../config/walkConfig';
import { shapePlatform } from './PlatformMesh';
import { CourseLayout, planCourse, type CourseSettings, type PlacedPlatform } from './WalkCourse';

const FLOOR_HALF_SIZE = 60;
const SPAWN_LIFT = 0.6;
const SPAWN_DISTANCE = 1.5;

export interface BuiltPlatform {
  readonly platform: PlacedPlatform;
  /** Platform mesh in its own space, standing on y = 0. */
  readonly mesh: StoneMeshData;
}

/** What a walker needs of a course. */
export interface WalkableCourse {
  readonly platforms: readonly { readonly platform: PlacedPlatform }[];
  /** World-space triangles of the platforms and the floor. */
  readonly collision: THREE.BufferGeometry;
  readonly spawn: THREE.Vector3;
  /** Where the camera starts, relative to the walker. */
  readonly view?: THREE.Vector3;
}

export interface BuiltCourse extends WalkableCourse {
  readonly platforms: readonly BuiltPlatform[];
}

export function platformMatrix({ x, z, heading }: PlacedPlatform): THREE.Matrix4 {
  return new THREE.Matrix4().makeRotationY(heading).setPosition(x, 0, z);
}

/** Build every platform of the course from stones supplied by the caller. */
export function buildCourse(
  stoneAt: (index: number) => StoneMeshData,
  settings: CourseSettings & { readonly roughness: number }
): BuiltCourse {
  const layout = new CourseLayout();
  const { thickness } = WALK_CONFIG.course;
  const parts: THREE.BufferGeometry[] = [];
  const platforms = planCourse(settings).map((plan, index): BuiltPlatform => {
    const stone = stoneAt(index);
    const shapeOptions = {
      radius: plan.radius,
      slope: plan.slope,
      roughness: settings.roughness,
      yaw: index * 2.4
    };
    const measured = shapePlatform(stone, { ...shapeOptions, top: thickness });
    const platform = layout.next(plan, index === 0 ? 0 : measured.back);
    layout.leave(platform, measured.front);
    const { positions } = shapePlatform(stone, { ...shapeOptions, top: platform.top });
    const normals = computeSmoothNormals({ positions, indices: stone.indices });

    const part = new THREE.BufferGeometry();
    part.setAttribute('position', new THREE.BufferAttribute(positions.slice(), 3));
    part.setIndex(new THREE.BufferAttribute(new Uint32Array(stone.indices), 1));
    parts.push(part.applyMatrix4(platformMatrix(platform)));
    return {
      platform,
      mesh: {
        ...stone,
        positions,
        normals,
        metrics: { ...stone.metrics, height: platform.top, footprintRadius: plan.radius }
      }
    };
  });

  const collision = joinWithFloor(parts);
  const { x, z, top } = platforms[0].platform;
  return { platforms, collision, spawn: new THREE.Vector3(x, top + SPAWN_LIFT, z) };
}

/** Collision for walking freely among placed stones. */
export function buildSceneCollision(stones: readonly THREE.Mesh[], reach: number, ground?: readonly THREE.BufferGeometry[]): BuiltCourse {
  const parts = stones.map((stone) => {
    stone.updateMatrixWorld(true);
    const source = stone.geometry as THREE.BufferGeometry;
    const part = new THREE.BufferGeometry();
    part.setAttribute('position', source.getAttribute('position').clone());
    part.setIndex(new THREE.BufferAttribute(new Uint32Array(source.getIndex()?.array ?? []), 1));
    return part.applyMatrix4(stone.matrixWorld);
  });
  return {
    platforms: [],
    collision: ground === undefined ? joinWithFloor(parts, Math.max(FLOOR_HALF_SIZE, reach * 2)) : joined([...parts, ...ground.map(bare)]),
    spawn: new THREE.Vector3(0, SPAWN_LIFT, reach + SPAWN_DISTANCE)
  };
}

function joinWithFloor(parts: THREE.BufferGeometry[], half = FLOOR_HALF_SIZE): THREE.BufferGeometry {
  const floor = new THREE.PlaneGeometry(half * 2, half * 2);
  floor.rotateX(-Math.PI / 2);
  const plain = new THREE.BufferGeometry();
  plain.setAttribute('position', floor.getAttribute('position'));
  plain.setIndex(new THREE.BufferAttribute(new Uint32Array(floor.getIndex()?.array ?? []), 1));
  parts.push(plain);
  return joined(parts);
}

function bare(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const part = new THREE.BufferGeometry();
  part.setAttribute('position', geometry.getAttribute('position'));
  return part.setIndex(new THREE.BufferAttribute(new Uint32Array(geometry.getIndex()?.array ?? []), 1));
}

function joined(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const collision = mergeGeometries(parts);
  for (const part of parts) {
    part.dispose();
  }
  return collision;
}
