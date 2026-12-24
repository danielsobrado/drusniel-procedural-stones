import data from './cliffs.generated.json';

/** Numbers for mining whole formations; config/cliffs.yaml explains them. */
export const CLIFF_CONFIG = data as unknown as Readonly<Omit<typeof data, 'chunk'>> & {
  readonly chunk: Readonly<Omit<typeof data.chunk, 'size'>> & { readonly size: readonly [number, number] };
};
