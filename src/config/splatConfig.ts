import data from './splats.generated.json';

export const SPLAT_LOOKS = ['shader', 'splats', 'hybrid'] as const;
/** What draws the scene: its shader, splats made of it, or both together. */
export type SplatLook = (typeof SPLAT_LOOKS)[number];

type Tier = 'low' | 'medium' | 'high';

interface SplatConfig {
  readonly looks: Readonly<Record<SplatLook, { readonly label: string; readonly note: string }>>;
  readonly counts: readonly number[];
  readonly automatic: Readonly<Record<Tier, number>>;
  readonly levels: readonly number[];
  readonly capture: Readonly<Record<Tier, { readonly size: number; readonly views: number }>> & {
    readonly fov: number;
    readonly rings: readonly (readonly [number, number])[];
    /** Turns and rises of the larger views beside the first one. */
    readonly front: readonly (readonly [number, number])[];
    /** Turns and rises in degrees of the views from inside a cave. */
    readonly about: readonly (readonly [number, number])[];
    readonly distance: number;
    readonly probes: number;
    readonly ground: number;
  };
  readonly draw: { readonly pull: number; readonly reach: number; readonly soften: number };
  readonly solid: { readonly cells: number; readonly solidity: number };
  readonly files: { readonly accept: string; readonly most: number; readonly rights: string; readonly missing: string };
  readonly settle: number;
}

export const SPLAT_CONFIG = data as unknown as SplatConfig;
