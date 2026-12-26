import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CRYSTAL_CONFIG } from '../config/crystalConfig';
import { writeGlb } from '../export/exporters';
import type { ExportFile, ExportLevel, LevelExportOptions } from '../export/LevelExport';
import { lodPlugin } from '../export/LodExtension';
import type { CaveLight } from '../world/cave/CaveLight';
import { LIGHT_DEPTH } from '../world/cave/CaveLight';
import type { CaveView } from './CaveView';

export interface CaveExportOptions extends Pick<LevelExportOptions, 'name' | 'layout' | 'collision' | 'distances'> {
  /** Bake the light of the cave into the vertex colours, for viewers without its shader. */
  readonly lit: boolean;
}

type Kind = 'ice' | 'ground' | 'stones' | 'water';
type Part = Kind | 'crystals';

/** Ground and stones get coarser with every level. */
const PITCH = [0.16, 0.26, 0.4, 0.6] as const;
/** Length of the shortest crystal at every level, in metres. */
const SHORTEST = [0.08, 0.16, 0.35, 0.7] as const;
const PARTS = [[5, 8], [4, 6], [3, 4], [2, 3]] as const;
const ALBEDO: Readonly<Record<Kind, readonly [number, number, number]>> = {
  ice: [0.62, 0.86, 0.95], ground: [0.06, 0.06, 0.062], stones: [0.05, 0.05, 0.053], water: [0.02, 0.09, 0.12]
};
/** Walls that are not ice. */
const ROCK = [0.26, 0.24, 0.225] as const;
const GRIT = [0.05, 0.046, 0.043] as const;
const SNOW = [0.8, 0.86, 0.92] as const;

type Reader = (x: number, y: number, z: number) => readonly number[];

/** Reads bytes on the grid of a cave's light at any point, as shares of 1. */
function gridReader({ min, size, count }: CaveLight, data: Uint8Array, channels: number): Reader {
  const strides = [channels, count[0] * channels, count[0] * count[1] * channels];
  return (x, y, z) => {
    const at = [x, y, z].map((value, axis) => Math.min(count[axis] - 1.001, Math.max(0, ((value - min[axis]) / size[axis]) * (count[axis] - 1))));
    const low = at.map(Math.floor);
    const sum = new Array<number>(channels).fill(0);
    for (let corner = 0; corner < 8; corner += 1) {
      let [share, index] = [1, 0];
      for (let axis = 0; axis < 3; axis += 1) {
        const side = (corner >> axis) & 1;
        const part = at[axis] - low[axis];
        share *= side === 1 ? part : 1 - part;
        index += (low[axis] + side) * strides[axis];
      }
      for (let channel = 0; channel < channels; channel += 1) {
        sum[channel] += (data[index + channel] / 255) * share;
      }
    }
    return sum;
  };
}

/** Metres of ice above any point, and how open it lies to the mouth and to the sky. */
function lightReader(light: CaveLight): Reader {
  const read = gridReader(light, light.data, 4);
  return (x, y, z) => {
    const [, thick, open, sky] = read(x, y, z);
    return [thick * LIGHT_DEPTH, open ** 2, sky ** 2];
  };
}

/** Light that the crystals of a cave throw on any point; none without crystals. */
function crystalReader(view: CaveView): Reader {
  const data = view.crystalLight;
  if (data === undefined) {
    return () => [0, 0, 0];
  }
  const read = gridReader(view.lightData, data, 2);
  const [first, second] = (view.uniforms.uGemLight.value as THREE.Vector3[]).map((colour) => colour.toArray());
  return (x, y, z) => {
    const [one, two] = read(x, y, z).map((value) => value ** 2 * CRYSTAL_CONFIG.light.span);
    return first.map((value, axis) => value * one + second[axis] * two);
  };
}

/** What the eye would see of a vertex, near enough: light through the ice, from the openings and from the sun's side. */
function colours(kind: Kind, geometry: THREE.BufferGeometry, view: CaveView, lit: boolean): Float32Array {
  const place = geometry.getAttribute('position');
  const facing = geometry.getAttribute('normal');
  const ice = geometry.getAttribute('ice') as THREE.BufferAttribute | undefined;
  const { uCaveRoof, uCaveMouth, uCaveGlow, uCaveAbsorb, uCaveSnow, uCaveRock, uIceSkin, uCaveOpen } = view.uniforms;
  const vector = (uniform: THREE.IUniform): readonly number[] => (uniform.value as THREE.Vector3).toArray();
  const [roof, mouth, glow, absorb] = [uCaveRoof, uCaveMouth, uCaveGlow, uCaveAbsorb].map(vector);
  const read = lightReader(view.lightData);
  const shine = crystalReader(view);
  const rock = kind === 'ice' && uCaveRock.value > 0;
  const usual = (roof[0] + roof[1] * 2 + roof[2]) * 0.05;
  const out = new Float32Array(place.count * 3);
  for (let vertex = 0; vertex < place.count; vertex += 1) {
    const [x, y, z] = [place.getX(vertex), place.getY(vertex), place.getZ(vertex)];
    const [thick, open, sky] = read(x, y, z);
    const gems = lit ? shine(x, y, z) : [0, 0, 0];
    const [proud, fresh] = [ice?.getX(vertex) ?? 0, ice?.getY(vertex) ?? 0];
    const [up, toMouth] = [facing.getY(vertex), Math.max(0, -facing.getZ(vertex))];
    const snowy = fresh < -0.5 || (kind !== 'water' && uCaveSnow.value > 0.05 && up > 0.6);
    // Single beds are finer than the mesh, so the foot of the walls only darkens.
    const foot = Math.min(1, Math.max(0, (1.25 - y) / 0.9));
    const dirty = kind === 'ice' && !rock && !snowy && fresh === 0 ? 0.62 * foot * Math.min(1, uIceSkin.value.x) : 0;
    for (let axis = 0; axis < 3; axis += 1) {
      const own = rock ? ROCK[axis] : snowy ? SNOW[axis] : ALBEDO[kind][axis];
      let value: number;
      if (!lit) {
        value = own;
      } else if (z < uCaveOpen.value.x - 1.5) {
        value = own * (mouth[axis] + roof[axis] * 0.6) * (0.5 + 0.5 * up);
      } else {
        const fall = roof[axis] * Math.exp(-absorb[axis] * thick) * (0.55 + 0.45 * up) + mouth[axis] * open * 3 * (0.6 + 0.4 * toMouth) + roof[axis] * sky * 3 + glow[axis] * open * toMouth * 1.6 + gems[axis];
        const within = (roof[axis] * Math.exp(-absorb[axis] * Math.max(0.05, thick - proud * 1.3)) * 0.36 + (mouth[axis] * open + roof[axis] * sky * 2) * Math.exp(-absorb[axis] * 1.7)) * Math.max(0.12, 0.66 + 0.8 * proud);
        value = kind === 'ice' && !rock && !snowy ? within + fall * 0.05 : fall * own;
      }
      value += (GRIT[axis] * (lit ? 0.8 : 1) - value) * dirty;
      out[vertex * 3 + axis] = value;
    }
    // The same curve as in the shader: deep ice stays dark.
    const level = (out[vertex * 3] + out[vertex * 3 + 1] * 2 + out[vertex * 3 + 2]) / 4;
    const curve = lit && kind === 'ice' && !rock && !snowy ? Math.min(1.7, 0.25 + (0.75 * level) / usual) : 1;
    for (let axis = 0; axis < 3; axis += 1) {
      const value = out[vertex * 3 + axis] * curve;
      out[vertex * 3 + axis] = Math.min(1, Math.max(0, lit ? 1 - Math.exp(-value * 1.25) : value));
    }
  }
  return out;
}

/** Positions, normals, triangles and what the colours need, in the space of the scene. */
function bare(mesh: THREE.Mesh): THREE.BufferGeometry {
  const source = mesh.geometry as THREE.BufferGeometry;
  const geometry = new THREE.BufferGeometry();
  const count = source.getAttribute('position').count;
  geometry.setAttribute('position', source.getAttribute('position').clone());
  geometry.setAttribute('normal', source.getAttribute('normal').clone());
  geometry.setAttribute('ice', source.getAttribute('ice')?.clone() ?? new THREE.BufferAttribute(new Float32Array(count * 2), 2));
  geometry.setIndex(new THREE.BufferAttribute(Uint32Array.from(source.getIndex()?.array ?? { length: count }, (value, at) => (source.getIndex() === null ? at : value as number)), 1));
  mesh.updateMatrix();
  return geometry.applyMatrix4(mesh.matrix);
}

function material(kind: Part, lit: boolean): THREE.Material {
  const made = lit
    ? new THREE.MeshBasicMaterial({ vertexColors: true })
    : new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0, roughness: { ice: 0.16, ground: 0.75, stones: 0.45, water: 0.04, crystals: 0.08 }[kind] });
  made.name = `cave-${kind}${lit ? '-lit' : ''}`;
  if (kind === 'water') {
    made.transparent = true;
    made.opacity = 0.78;
  }
  if (kind === 'crystals') {
    made.transparent = true;
    made.opacity = 0.86;
  }
  return made;
}

/** Write a cave as binary glTF: walls, ground, stones, stream and crystals at every level, with one mesh to walk on. */
export async function exportCave(levels: readonly ExportLevel[], view: CaveView, { name, layout, collision, lit, distances }: CaveExportOptions): Promise<ExportFile[]> {
  if (levels.length === 0) {
    throw new Error('Choose at least one level to export.');
  }
  const kinds: readonly Part[] = ['ice', 'ground', 'stones', 'water', 'crystals'];
  const materials = Object.fromEntries(kinds.map((kind) => [kind, material(kind, lit)])) as Record<Part, THREE.Material>;
  const ghost = new THREE.MeshStandardMaterial({ name: 'collision' });
  const single = levels.length === 1;
  const nameOf = (index: number): string => (single ? name : `${name}_LOD${index}`);
  const partsOf = ({ meshes }: ExportLevel, index: number): Record<Part, THREE.BufferGeometry | undefined> => {
    const step = Math.min(PITCH.length - 1, index);
    const [ground, stones, water] = view.solids(PITCH[step], PARTS[step]);
    const iceParts = meshes.map(bare);
    const ice = mergeGeometries(iceParts);
    iceParts.forEach((part) => part.dispose());
    return { ice, ground, stones, water, crystals: view.crystalSolid(SHORTEST[step]) };
  };
  try {
    const nodes = levels.map((level, index) => {
      const node = new THREE.Group();
      node.name = nameOf(index);
      for (const [kind, geometry] of Object.entries(partsOf(level, index)) as [Part, THREE.BufferGeometry | undefined][]) {
        if (geometry !== undefined) {
          if (kind !== 'crystals') {
            // Crystals bring the colours of their species.
            geometry.setAttribute('color', new THREE.BufferAttribute(colours(kind, geometry, view, lit), 3));
          }
          geometry.deleteAttribute('ice');
          const mesh = new THREE.Mesh(geometry, materials[kind]);
          mesh.name = `${nameOf(index)}_${kind}`;
          node.add(mesh);
        }
      }
      return node;
    });
    const shapes: THREE.Object3D[] = [];
    if (collision !== 'none') {
      // A hull would fill the hollow, so a cave always gets its triangles.
      const coarse = nodes[nodes.length - 1].children.filter(({ name: part }) => !part.endsWith('_water')) as THREE.Mesh<THREE.BufferGeometry>[];
      const solid = mergeGeometries(coarse.map(({ geometry }) => new THREE.BufferGeometry().setAttribute('position', geometry.getAttribute('position')).setIndex(geometry.getIndex())));
      const mesh = new THREE.Mesh(solid, ghost);
      mesh.name = `${name}-colonly`;
      shapes.push(mesh);
    }
    // Lit files carry their light in the colours; others bring lamps.
    const lamps = lit ? [] : view.lamps();
    lamps.forEach((lamp, index) => { lamp.name = `${name}_lamp${index}`; });
    const together = layout === 'together' || single;
    const files: ExportFile[] = [];
    for (const chosen of together ? [nodes] : nodes.map((node) => [node])) {
      const first = nodes.indexOf(chosen[0]);
      const root = new THREE.Group();
      root.name = name;
      root.add(...chosen, ...(first === 0 ? [...shapes, ...lamps] : []));
      const plugins = chosen.length > 1 ? [lodPlugin(chosen, levels, distances)] : [];
      files.push({ name: `${together ? name : nameOf(first)}.glb`, data: new Uint8Array(await writeGlb([root], plugins)) });
    }
    [...nodes, ...shapes].forEach((node) => node.traverse((part) => part instanceof THREE.Mesh && (part.geometry as THREE.BufferGeometry).dispose()));
    return files;
  } finally {
    [...Object.values(materials), ghost].forEach((one) => one.dispose());
  }
}
