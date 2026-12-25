import * as THREE from 'three';
import { MeshBVH } from 'three-mesh-bvh';

const SKIN = 1e-4;

export interface CapsuleShape {
  readonly radius: number;
  readonly height: number;
}

export interface ContactResult {
  /** The capsule touched something it can stand on. */
  readonly standing: boolean;
  /** Upward component of the best supporting contact. */
  readonly supportY: number;
}

/** Static triangles a capsule can be pushed out of. */
export class CollisionWorld {
  private readonly bvh: MeshBVH;
  private readonly segment = new THREE.Line3();
  private readonly bounds = new THREE.Box3();
  private readonly onTriangle = new THREE.Vector3();
  private readonly onSegment = new THREE.Vector3();
  private readonly push = new THREE.Vector3();
  private readonly ray = new THREE.Ray();

  /** The geometry must be in world space; it is reindexed by the tree. */
  public constructor(geometry: THREE.BufferGeometry) {
    this.bvh = new MeshBVH(geometry);
  }

  private place(feet: THREE.Vector3, shape: CapsuleShape): void {
    this.segment.start.set(feet.x, feet.y + shape.radius, feet.z);
    this.segment.end.set(feet.x, feet.y + shape.height - shape.radius, feet.z);
    this.bounds.makeEmpty().expandByPoint(this.segment.start).expandByPoint(this.segment.end);
    this.bounds.expandByScalar(shape.radius);
  }

  public overlaps(feet: THREE.Vector3, shape: CapsuleShape): boolean {
    this.place(feet, shape);
    return this.bvh.shapecast({
      intersectsBounds: (box) => box.intersectsBox(this.bounds),
      intersectsTriangle: (triangle) =>
        triangle.closestPointToSegment(this.segment, this.onTriangle, this.onSegment) <
        shape.radius - SKIN
    });
  }

  /** Push the capsule out of the world. Faces too steep to stand on act as walls. */
  public resolve(feet: THREE.Vector3, shape: CapsuleShape, minimumSupportY: number): ContactResult {
    this.place(feet, shape);
    const startX = this.segment.start.x;
    const startY = this.segment.start.y;
    const startZ = this.segment.start.z;
    let supportY = 0;
    this.bvh.shapecast({
      intersectsBounds: (box) => box.intersectsBox(this.bounds),
      intersectsTriangle: (triangle) => {
        const distance = triangle.closestPointToSegment(
          this.segment,
          this.onTriangle,
          this.onSegment
        );
        if (distance >= shape.radius) {
          return false;
        }
        this.push.subVectors(this.onSegment, this.onTriangle);
        if (this.push.lengthSq() < SKIN * SKIN) {
          triangle.getNormal(this.push);
        }
        this.push.normalize();
        let depth = shape.radius - distance;
        const isWall = this.push.y > 0 && this.push.y < minimumSupportY;
        if (isWall) {
          this.push.y = 0;
          this.push.normalize();
        } else if (this.push.y > 0) {
          // Lift straight up, so standing on a slope never slides the walker.
          supportY = Math.max(supportY, this.push.y);
          depth /= this.push.y;
          this.push.set(0, 1, 0);
        }
        this.segment.start.addScaledVector(this.push, depth);
        this.segment.end.addScaledVector(this.push, depth);
        return false;
      }
    });
    feet.x += this.segment.start.x - startX;
    feet.y += this.segment.start.y - startY;
    feet.z += this.segment.start.z - startZ;
    return { standing: supportY >= minimumSupportY, supportY };
  }

  /** Distance straight down to the nearest surface, or Infinity. */
  public drop(x: number, y: number, z: number): number {
    this.ray.origin.set(x, y, z);
    this.ray.direction.set(0, -1, 0);
    return this.bvh.raycastFirst(this.ray, THREE.DoubleSide)?.distance ?? Infinity;
  }

  /** How far a view of some width reaches along a direction of length 1, at most `far`. */
  public sight(from: THREE.Vector3, way: THREE.Vector3, far: number, wide: number): number {
    const aside = new THREE.Vector3(way.z, 0, -way.x).normalize().multiplyScalar(wide);
    const up = new THREE.Vector3().crossVectors(way, aside);
    this.ray.direction.copy(way);
    return [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].reduce((least, [across, high]) => {
      this.ray.origin.copy(from).addScaledVector(aside, across).addScaledVector(up, high);
      return Math.min(least, (this.bvh.raycastFirst(this.ray, THREE.DoubleSide)?.distance ?? Infinity) - wide);
    }, far);
  }

  /** Metres of room above a place. */
  public rise(x: number, y: number, z: number): number {
    this.ray.origin.set(x, y, z);
    this.ray.direction.set(0, 1, 0);
    return this.bvh.raycastFirst(this.ray, THREE.DoubleSide)?.distance ?? Infinity;
  }
}
