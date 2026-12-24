import * as THREE from 'three';
import { ConvexHull } from 'three/examples/jsm/math/ConvexHull.js';
import type { RockShard } from '../src/mining';

/** What a piece of broken rock is like, for tests and tuning. */
export interface PieceShape {
  readonly volume: number;
  /** Shortest over longest side of the smallest box round it: 1 for a cube. */
  readonly ratio: number;
  /** Volume for its surface: 1 for a cube, near 0 for a flap. */
  readonly compact: number;
  /** Share of its convex hull that it fills. */
  readonly solid: number;
  /** Length of edges between fresh faces and others that are sharper than 40 degrees, in breadths of the piece. */
  readonly blades: number;
  /** Share of its fresh surface that lies more than 20 degrees off the mean of the face it belongs to. */
  readonly folds: number;
}

const DIRECTIONS = Array.from({ length: 160 }, (_, index) => {
  const y = 1 - (index + 0.5) / 160;
  const [level, turn] = [Math.sqrt(1 - y * y), index * 2.399963];
  return new THREE.Vector3(Math.cos(turn) * level, y, Math.sin(turn) * level);
});

export function pieceShape({ mesh: { positions, indices }, volume, fresh }: RockShard): PieceShape {
  const points = new Map<string, number>();
  const spots: THREE.Vector3[] = [];
  const pointOf = Array.from({ length: positions.length / 3 }, (_, vertex) => {
    const spot = new THREE.Vector3().fromArray(positions, vertex * 3);
    const key = spot.toArray().join();
    if (!points.has(key)) {
      points.set(key, spots.length);
      spots.push(spot);
    }
    return points.get(key)!;
  });
  const hull = new ConvexHull().setFromPoints(spots);
  const corners = [...new Set(hull.faces.flatMap((face) => [face.edge.vertex.point, face.edge.next.vertex.point, face.edge.prev.vertex.point]))];
  const width = (way: THREE.Vector3): number => {
    let [least, most] = [Infinity, -Infinity];
    for (const corner of corners) {
      const reach = corner.dot(way);
      least = Math.min(least, reach);
      most = Math.max(most, reach);
    }
    return most - least;
  };
  const ways = [...DIRECTIONS, ...hull.faces.map((face) => face.normal as THREE.Vector3)];
  const thin = ways.reduce((best, way) => (width(way) < width(best) ? way : best));
  const u = new THREE.Vector3(Math.abs(thin.x) < 0.7 ? 1 : 0, Math.abs(thin.x) < 0.7 ? 0 : 1, 0).cross(thin).normalize();
  const v = thin.clone().cross(u);
  const flat = Array.from({ length: 36 }, (_, step) => u.clone().multiplyScalar(Math.cos((step * Math.PI) / 36)).addScaledVector(v, Math.sin((step * Math.PI) / 36)));
  const second = flat.reduce((best, way) => (width(way) < width(best) ? way : best));
  const long = Math.max(width(second), width(thin.clone().cross(second)));

  let hullVolume = 0;
  for (const face of hull.faces) {
    hullVolume += ((face as unknown as { distanceToPoint(point: THREE.Vector3): number }).distanceToPoint(corners[0]) * -1 * face.area) / 3;
  }
  const size = Math.cbrt(volume);
  let [area, blades] = [0, 0];
  const normals: THREE.Vector3[] = [];
  const edges = new Map<string, number>();
  const sides = new Map<string, number>();
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let at = 0; at < indices.length; at += 3) {
    const own = [0, 1, 2].map((corner) => pointOf[indices[at + corner]]);
    a.copy(spots[own[0]]);
    b.copy(spots[own[1]]).sub(a);
    c.copy(spots[own[2]]).sub(a);
    const normal = b.clone().cross(c);
    area += normal.length() / 2;
    normals.push(normal.normalize());
    own.forEach((from, corner) => {
      const to = own[(corner + 1) % 3];
      const other = edges.get(`${to},${from}`);
      sides.set(`${from},${to}`, at / 3);
      if (other === undefined) {
        edges.set(`${from},${to}`, at / 3);
      } else if (fresh[indices[at]] + fresh[indices[other * 3]] > 0) {
        const across = spots[own[(corner + 2) % 3]].clone().sub(spots[from]);
        // Angle through the rock: 180 degrees where both faces lie in one plane.
        const bend = Math.acos(Math.min(1, Math.max(-1, normals[at / 3].dot(normals[other]))));
        if (across.dot(normals[other]) < 0 && Math.PI - bend < (40 * Math.PI) / 180) {
          blades += spots[from].distanceTo(spots[to]);
        }
      }
    });
  }
  // Fresh faces, as patches of triangles that meet at less than 50 degrees; pleats stray from the mean of theirs.
  const patchOf = new Int32Array(normals.length).fill(-1);
  const areas = normals.map((_, triangle) => {
    const own = [0, 1, 2].map((corner) => spots[pointOf[indices[triangle * 3 + corner]]]);
    return own[1].clone().sub(own[0]).cross(own[2].clone().sub(own[0])).length() / 2;
  });
  let [bent, freshArea] = [0, 0];
  normals.forEach((_, start) => {
    if (patchOf[start] >= 0 || fresh[indices[start * 3]] < 0.5) {
      return;
    }
    const patch = [start];
    patchOf[start] = start;
    const mean = new THREE.Vector3();
    for (const triangle of patch) {
      mean.addScaledVector(normals[triangle], areas[triangle]);
      for (let corner = 0; corner < 3; corner += 1) {
        const [from, to] = [pointOf[indices[triangle * 3 + corner]], pointOf[indices[triangle * 3 + ((corner + 1) % 3)]]];
        for (const other of [sides.get(`${to},${from}`)]) {
          if (other !== undefined && patchOf[other] < 0 && fresh[indices[other * 3]] > 0.5 && normals[other].dot(normals[triangle]) > 0.64) {
            patchOf[other] = start;
            patch.push(other);
          }
        }
      }
    }
    mean.normalize();
    for (const triangle of patch) {
      freshArea += areas[triangle];
      bent += normals[triangle].dot(mean) < 0.94 ? areas[triangle] : 0;
    }
  });
  return { volume, ratio: width(thin) / long, compact: volume / area ** 1.5 / 0.06804, solid: volume / hullVolume, blades: blades / size, folds: bent / Math.max(freshArea, 1e-9) };
}

export const middle = (values: readonly number[]): number => [...values].sort((x, y) => x - y)[Math.floor(values.length / 2)] ?? 0;
