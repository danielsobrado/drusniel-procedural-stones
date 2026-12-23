import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as THREE from 'three';
import { ROCK_TEXTURE_CONFIG } from '../config/rockTextureConfig';
import type { IndexedPositions } from '../world/stones/MeshSignals';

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

/** Geometry of a loaded model. */
export function readyModel(key: string): IndexedPositions | undefined {
  return ready.get(key);
}
