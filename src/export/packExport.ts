import type { ProjectState } from '../app/ProjectState';
import { recipeFromProject } from '../app/ProjectRecipe';
import type { PackReply, PackRequest } from '../pack/packWorker';
import { readPackInfo } from '../pack/readPack';
import { loadPieces, piecesOf, readyPieces } from '../stones/DetailPieces';
import { loadModel } from '../stones/ImportedModels';
import type { ExportChoice } from '../ui/ExportDialog';
import { measureGlb } from './measureGlb';
import type { Model } from './ModelExport';

/** Bake the chosen levels into a pack for the library, on a thread of its own. */
export async function buildPack(state: ProjectState, choice: ExportChoice, name: string): Promise<Model> {
  const recipe = recipeFromProject(state);
  const needed = piecesOf(state);
  await loadPieces(needed);
  const request: PackRequest = {
    id: 0,
    recipe: { ...recipe, levels: choice.levels.map((index) => recipe.levels[index]) },
    options: { simplify: Number(choice.simplify), walkable: choice.walkable, maxSlope: state.walk.maxSlope },
    sources: { pieces: readyPieces(needed), model: recipe.model === null ? undefined : await loadModel(recipe.model) }
  };
  const worker = new Worker(new URL('../pack/packWorker.ts', import.meta.url), { type: 'module' });
  try {
    const reply = await new Promise<PackReply>((resolve, reject) => {
      worker.onmessage = ({ data }: MessageEvent<PackReply>) => resolve(data);
      worker.onerror = ({ message }) => reject(new Error(message || 'The pack could not be baked.'));
      worker.onmessageerror = () => reject(new Error('The baked pack could not be read.'));
      worker.postMessage(request);
    });
    if ('error' in reply) {
      throw new Error(reply.error);
    }
    return {
      files: [{ name: `${name}.rock.glb`, data: reply.pack }],
      sizes: [measureGlb(reply.pack)],
      distances: readPackInfo(reply.pack).levels.map(({ distance }) => Math.round(distance))
    };
  } finally {
    worker.terminate();
  }
}
