import { generateFormation } from '../world/stones/formation/FormationMesh';
import type { FormationRequest } from './FormationLoader';

/** Runs formation building away from the page. One reply per request, in order. */
self.addEventListener('message', ({ data }: MessageEvent<FormationRequest>) => {
  const formation = generateFormation(data.id, data.seed, data.controls);
  const buffers = formation.pieces.flatMap(({ mesh }) =>
    Object.values(mesh)
      .filter((stream): stream is Float32Array => ArrayBuffer.isView(stream))
      .map(({ buffer }) => buffer as ArrayBuffer)
  );
  (self as unknown as Worker).postMessage(formation, buffers);
});
