import { FRACTURED_ROCK_CONFIG } from '../config/fracturedRockConfig';
import { buildBodyMesh } from '../world/stones/fractured/FracturedRockMesh';
import type { IndexedPositions } from '../world/stones/MeshSignals';
import type { StoneMeshData } from '../world/stones/StoneGeometry';

const MODEL_SEED = 7;
const MODEL_BEDS = 2;

/** Give an outside mesh the same surface streams as a generated rock. */
export function meshFromModel(
  model: IndexedPositions,
  shape: { readonly heightScale: number; readonly depthScale: number }
): StoneMeshData {
  const positions = Float32Array.from(model.positions, (value, index) =>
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
