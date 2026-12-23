import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as THREE from 'three';
import { FRACTURED_ROCK_CONFIG } from '../config/fracturedRockConfig';
import { ROCK_TEXTURE_CONFIG } from '../config/rockTextureConfig';
import { buildBodyMesh } from '../world/stones/fractured/FracturedRockMesh';
import type { IndexedPositions } from '../world/stones/MeshSignals';
import type { StoneMeshData } from '../world/stones/StoneGeometry';

const MODEL_SEED = 7;
const MODEL_BEDS = 2;

const loaded = new Map<string, Promise<IndexedPositions>>();
const ready = new Map<string, IndexedPositions>();

async function fetchModel(key: string): Promise<IndexedPositions> {
  const { modelDirectory, models } = ROCK_TEXTURE_CONFIG;
  const { scene } = await new GLTFLoader().loadAsync(`${modelDirectory}/${models[key].file}.glb`);
  let geometry: THREE.BufferGeometry | undefined;
  scene.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      geometry ??= object.geometry as THREE.BufferGeometry;
    }
  });
  const index = geometry?.getIndex();
  if (geometry === undefined || !index) {
    throw new Error(`Model "${key}" has no indexed mesh.`);
  }
  const model = {
    positions: new Float32Array(geometry.getAttribute('position').array),
    indices: new Uint16Array(index.array)
  };
  ready.set(key, model);
  return model;
}

/** Load a rock model once; later calls share the same result. */
export function loadModel(key: string): Promise<IndexedPositions> {
  let model = loaded.get(key);
  if (model === undefined) {
    model = fetchModel(key);
    loaded.set(key, model);
    model.catch(() => loaded.delete(key));
  }
  return model;
}

export function isModelReady(key: string): boolean {
  return ready.has(key);
}

/** Give a loaded model the same surface streams as a generated rock. */
export function buildModelMesh(
  key: string,
  shape: { readonly heightScale: number; readonly depthScale: number }
): StoneMeshData {
  const model = ready.get(key);
  if (model === undefined) {
    throw new Error(`Model "${key}" is not loaded.`);
  }
  const positions = model.positions.map((value, index) =>
    index % 3 === 1 ? value * shape.heightScale : index % 3 === 2 ? value * shape.depthScale : value
  );
  const { mesh, surface } = FRACTURED_ROCK_CONFIG;
  return buildBodyMesh(
    { positions, indices: model.indices },
    {
      seed: MODEL_SEED,
      edgeWear: surface.edgeWear,
      embed: mesh.embed,
      beddingSeam: 0,
      strataBanding: 0,
      fractureAzimuth: 0,
      bedPhase: (_x, y) => y * MODEL_BEDS
    }
  );
}
