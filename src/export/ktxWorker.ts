import { encodeToKTX2 } from 'ktx2-encoder';

export interface KtxJob {
  readonly id: number;
  readonly data: Uint8Array;
  readonly width: number;
  readonly height: number;
  /** Colours, as opposed to directions and other numbers. */
  readonly colour: boolean;
  readonly normal: boolean;
  readonly quality: number;
  readonly effort: number;
  /** Effort for normal maps, which are packed in a finer form. */
  readonly fine: number;
}

export type KtxAnswer = { readonly id: number } & ({ readonly packed: Uint8Array<ArrayBuffer> } | { readonly error: string });

self.addEventListener('message', ({ data: { id, data, width, height, colour, normal, quality, effort, fine } }: MessageEvent<KtxJob>) => {
  encodeToKTX2(data, {
    ...(normal ? { isUASTC: true, uastcLDRQualityLevel: fine, needSupercompression: true } : { isUASTC: false, qualityLevel: quality, compressionLevel: effort }),
    generateMipmap: true,
    isNormalMap: normal, isPerceptual: colour, isSetKTX2SRGBTransferFunc: colour,
    imageDecoder: () => Promise.resolve({ data, width, height })
  }).then(
    (packed) => self.postMessage({ id, packed: new Uint8Array(packed) } satisfies KtxAnswer),
    (error: unknown) => self.postMessage({ id, error: String(error) } satisfies KtxAnswer)
  );
});
