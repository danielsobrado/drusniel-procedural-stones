import { bakeSplats, solidFromSplats, type BakedSplats, type BakeOptions, type CapturedView, type SolidOptions, type SplatCloud, type SplatSolid, type SplatSurface, type SurfaceProbes } from '../splats';

export type SplatRequest =
  | { readonly kind: 'bake'; readonly surface: SplatSurface; readonly probes: SurfaceProbes; readonly views: readonly CapturedView[]; readonly options: BakeOptions }
  | { readonly kind: 'solid'; readonly cloud: SplatCloud; readonly options: SolidOptions };

export type SplatReply =
  | { readonly progress: number }
  | { readonly baked: BakedSplats }
  | { readonly solid: SplatSolid }
  | { readonly error: string };

const reply = (message: SplatReply, moved: Transferable[] = []): void => {
  (self as unknown as Worker).postMessage(message, moved);
};

self.addEventListener('message', ({ data }: MessageEvent<SplatRequest>) => {
  try {
    if (data.kind === 'bake') {
      const baked = bakeSplats(data.surface, data.probes, data.views, data.options, (progress) => reply({ progress }));
      const { position, scale, rotation, opacity, color, sh1 } = baked.cloud;
      reply({ baked }, [position, scale, rotation, opacity, color, ...(sh1 === null ? [] : [sh1])].map(({ buffer }) => buffer as ArrayBuffer));
    } else {
      reply({ solid: solidFromSplats(data.cloud, data.options) });
    }
  } catch (error) {
    reply({ error: error instanceof Error ? error.message : String(error) });
  }
});
