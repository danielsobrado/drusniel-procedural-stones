import type { BenchShape } from '../world/stones/formation/BenchRelief';
import data from './massif.generated.json';

type Pair = readonly [number, number];

interface MassifConfig {
  readonly slope: {
    readonly foot: number;
    readonly rise: number;
    readonly gathered: number;
    readonly ridge: number;
    /** Period and share by which the foot comes nearer and falls back. */
    readonly wander: Pair;
    /** Period and depth of the spurs between its valleys. */
    readonly spurs: Pair;
    /** Period and share by which the crest rises and falls. */
    readonly crest: Pair;
  };
  readonly ends: { readonly over: number; readonly back: number; readonly least: number };
  readonly summit: { readonly aside: number; readonly wide: number; readonly rise: number; readonly pass: number };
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
  readonly benches: Omit<BenchShape, 'seed'>;
  readonly gathers: { readonly below: number; readonly over: number };
  /** `soft` is how often the mesh is evened out, `crease` the angle in degrees from which a fold stays hard. */
  readonly mesh: { readonly cell: number; readonly buried: number; readonly soft: number; readonly crease: number };
}

export const MASSIF_CONFIG = data as unknown as MassifConfig;
