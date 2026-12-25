import data from './pack.generated.json';

type Span = readonly [number, number];

/** Rocks built ahead of time; config/pack.yaml explains it. */
export interface PackConfig {
  readonly version: number;
  readonly defaults: { readonly simplify: number; readonly rays: number; readonly walkable: boolean; readonly maxSlope: number };
  readonly spans: { readonly growth: Span; readonly moss: Span; readonly bedding: Span };
  readonly field: { readonly hold: number; readonly margin: number };
  readonly nodes: {
    readonly roughness: number;
    readonly wetDarken: number;
    readonly wetRoughness: number;
    readonly moss: Span;
    readonly snow: number;
    readonly dryShine: number;
    readonly leastSky: number;
  };
  readonly cache: string;
}

export const PACK_CONFIG = data as unknown as PackConfig;
