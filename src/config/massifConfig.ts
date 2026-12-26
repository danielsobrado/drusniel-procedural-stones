import data from './massif.generated.json';

type Pair = readonly [number, number];

interface MassifConfig {
  readonly slope: {
    readonly foot: number;
    readonly rise: number;
    readonly gathered: number;
    /** Period and share by which the foot comes nearer and falls back. */
    readonly wander: Pair;
    /** Period and depth of the spurs between its valleys. */
    readonly spurs: Pair;
    /** Period and share by which the crest rises and falls. */
    readonly crest: Pair;
  };
  readonly ends: { readonly over: number; readonly back: number };
  readonly slabs: {
    readonly size: Pair;
    readonly stand: number;
    readonly lean: number;
    readonly gully: number;
    /** Share of the slabs that lie buried. */
    readonly missing: number;
  };
  readonly breaks: readonly { readonly size: Pair; readonly depth: number }[];
  readonly beds: { readonly thickness: number; readonly step: number };
  readonly gathers: { readonly below: number; readonly over: number };
  readonly mesh: { readonly cell: number; readonly buried: number };
}

export const MASSIF_CONFIG = data as unknown as MassifConfig;
