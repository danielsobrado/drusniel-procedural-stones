import * as THREE from 'three';

const STEEL = { color: 0x8b9196, roughness: 0.36, metalness: 0.85 } as const;
const WOOD = { color: 0x7a4f2b, roughness: 0.78, metalness: 0 } as const;
const PAINT = { color: 0xc98a1e, roughness: 0.55, metalness: 0.1 } as const;
const DARK = { color: 0x25282b, roughness: 0.6, metalness: 0.4 } as const;
const HANDLE = 0.78;

type Finish = THREE.MeshStandardMaterialParameters;

/**
 * Tools are modelled with the working end at zero, pointing along -z into the
 * rock, and the grip towards the player: behind and below for those that swing.
 */
function part(geometry: THREE.BufferGeometry, finish: Finish, place: readonly [number, number, number], turn: readonly [number, number, number] = [0, 0, 0]): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial(finish));
  mesh.position.set(...place);
  mesh.rotation.set(...turn);
  return mesh;
}

function handle(from: number): THREE.Mesh {
  const shape = new THREE.CylinderGeometry(0.014, 0.019, HANDLE, 10, 6);
  const position = shape.getAttribute('position');
  for (let vertex = 0; vertex < position.count; vertex += 1) {
    const along = position.getY(vertex) / HANDLE;
    position.setZ(vertex, position.getZ(vertex) * 1.3 + 0.018 * Math.cos(along * 5));
  }
  shape.computeVertexNormals();
  return part(shape, WOOD, [0, -HANDLE / 2 + 0.05, from]);
}

/** Curved head that thins to a point at both ends. */
function pickHead(): THREE.Mesh {
  const arc = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, -0.05, 0), new THREE.Vector3(0, 0.055, 0.21), new THREE.Vector3(0, -0.045, 0.46));
  const shape = new THREE.TubeGeometry(arc, 18, 0.021, 6, false);
  const position = shape.getAttribute('position');
  const centre = new THREE.Vector3();
  for (let ring = 0; ring <= 18; ring += 1) {
    const share = ring / 18;
    arc.getPoint(share, centre);
    const thick = Math.max(0.06, Math.sin(Math.PI * Math.min(1, Math.max(0, share))) ** 0.55) * 1.15;
    for (let side = 0; side <= 6; side += 1) {
      const vertex = ring * 7 + side;
      position.setXYZ(
        vertex,
        centre.x + (position.getX(vertex) - centre.x) * thick * 0.8,
        centre.y + (position.getY(vertex) - centre.y) * thick,
        centre.z + (position.getZ(vertex) - centre.z) * thick
      );
    }
  }
  shape.computeVertexNormals();
  return part(shape, STEEL, [0, 0.05, 0]);
}

const MODELS: Readonly<Record<string, () => readonly THREE.Mesh[]>> = {
  pickaxe: () => [pickHead(), handle(0.22), part(new THREE.BoxGeometry(0.04, 0.062, 0.06), STEEL, [0, 0.048, 0.22])],
  hammer: () => [
    part(new THREE.CylinderGeometry(0.052, 0.056, 0.2, 8), STEEL, [0, 0, 0.1], [Math.PI / 2, Math.PI / 8, 0]),
    part(new THREE.CylinderGeometry(0.058, 0.058, 0.024, 8), DARK, [0, 0, 0.012], [Math.PI / 2, Math.PI / 8, 0]),
    handle(0.1)
  ],
  drill: () => [
    part(new THREE.ConeGeometry(0.02, 0.07, 8), STEEL, [0, 0, 0.035], [-Math.PI / 2, 0, 0]),
    part(new THREE.CylinderGeometry(0.013, 0.013, 0.3, 8), STEEL, [0, 0, 0.2], [Math.PI / 2, 0, 0]),
    part(new THREE.CylinderGeometry(0.045, 0.034, 0.1, 12), DARK, [0, 0, 0.38], [Math.PI / 2, 0, 0]),
    part(new THREE.BoxGeometry(0.11, 0.14, 0.26), PAINT, [0, 0, 0.55]),
    part(new THREE.CylinderGeometry(0.016, 0.016, 0.34, 10), DARK, [0, 0.01, 0.66], [0, 0, Math.PI / 2])
  ],
  beam: () => [
    part(new THREE.CylinderGeometry(0.024, 0.036, 0.12, 16), STEEL, [0, 0, 0.86], [Math.PI / 2, 0, 0]),
    part(new THREE.TorusGeometry(0.036, 0.008, 8, 20), DARK, [0, 0, 0.83]),
    part(new THREE.BoxGeometry(0.075, 0.1, 0.24), PAINT, [0, 0, 1.03]),
    part(new THREE.BoxGeometry(0.03, 0.12, 0.045), DARK, [0, -0.1, 1.08], [0.25, 0, 0])
  ]
};

/** A tool by its key in config/mining.yaml, in metres. */
export function createToolModel(tool: string): THREE.Group {
  const build = MODELS[tool];
  if (build === undefined) {
    throw new RangeError(`Unknown tool "${tool}".`);
  }
  const model = new THREE.Group();
  model.name = tool;
  model.add(...build());
  model.traverse((object) => {
    object.castShadow = true;
    object.raycast = () => undefined;
  });
  return model;
}

export const TOOL_MODELS: readonly string[] = Object.keys(MODELS);
