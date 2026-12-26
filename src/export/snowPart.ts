import * as THREE from 'three';

/** Marks below this stand for trodden or sheltered places, which lie bare. */
const LOWEST = -2.4;
/** Share of a triangle that has to lie under snow for it to count as snow. */
const COVERED = 0.5;
const COLOUR = [0.84, 0.89, 0.96] as const;
const ROUGHNESS = 0.82;

/** White of its own, for no picture of rock can be made as light as snow. */
export function snowMaterial(): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ name: 'snow', roughness: ROUGHNESS, metalness: 0 });
  material.color.setRGB(...COLOUR);
  return material;
}

/** Part a rock into what lies bare and what lies under snow, by the marks of its surface. Both share the rock's numbers. */
export function partSnow(rock: THREE.Mesh): { readonly bare: THREE.Mesh; readonly snow?: THREE.Mesh } {
  const geometry = rock.geometry as THREE.BufferGeometry;
  const marks = geometry.getAttribute('stoneMoss');
  const index = geometry.getIndex();
  if (marks === undefined || index === null) {
    return { bare: rock };
  }
  const [open, covered]: [number[], number[]] = [[], []];
  for (let face = 0; face < index.count; face += 3) {
    const corners = [index.getX(face), index.getX(face + 1), index.getX(face + 2)];
    const lies = corners.reduce((sum, corner) => sum + (marks.getX(corner) < LOWEST ? 0 : Math.min(1, Math.max(0, -marks.getX(corner)))), 0) / 3;
    (lies > COVERED ? covered : open).push(...corners);
  }
  if (covered.length === 0) {
    return { bare: rock };
  }
  const share = (faces: number[]): THREE.Mesh => {
    const part = new THREE.BufferGeometry();
    Object.entries(geometry.attributes).forEach(([name, attribute]) => part.setAttribute(name, attribute));
    const mesh = new THREE.Mesh(part.setIndex(faces), rock.material);
    mesh.applyMatrix4(rock.matrix.compose(rock.position, rock.quaternion, rock.scale));
    return mesh;
  };
  return { bare: share(open), snow: share(covered) };
}

/** Places and directions alone, numbered anew without what the snow leaves out. */
export function snowGeometry({ geometry }: THREE.Mesh): THREE.BufferGeometry {
  const source = geometry as THREE.BufferGeometry;
  const index = source.getIndex()!;
  const places = new Map<number, number>();
  const indices = Array.from({ length: index.count }, (_, corner) => {
    const vertex = index.getX(corner);
    const place = places.get(vertex) ?? places.size;
    places.set(vertex, place);
    return place;
  });
  const part = new THREE.BufferGeometry();
  for (const name of ['position', 'normal']) {
    const from = source.getAttribute(name);
    const values = new Float32Array(places.size * 3);
    places.forEach((place, vertex) => values.set([from.getX(vertex), from.getY(vertex), from.getZ(vertex)], place * 3));
    part.setAttribute(name, new THREE.BufferAttribute(values, 3));
  }
  return part.setIndex(indices);
}
