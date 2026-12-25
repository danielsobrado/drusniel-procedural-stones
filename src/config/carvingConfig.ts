import data from './carving.generated.json';

export type CarveKind = 'crack' | 'opening' | 'ledge' | 'plateau';
export type CarveNumber = 'width' | 'height' | 'depth' | 'turn';

export interface CarveKindConfig {
  readonly label: string;
  readonly hint: string;
  readonly start: Readonly<Record<CarveNumber, number>>;
  /** Numbers that mean something for the kind, with the words for them. */
  readonly sliders: Readonly<Partial<Record<CarveNumber, string>>>;
}

type Span = readonly [number, number];

export interface CarvingConfig {
  /** Most carvings in one scene. */
  readonly most: number;
  readonly kinds: Readonly<Record<CarveKind, CarveKindConfig>>;
  readonly walls: { readonly ragged: number; readonly limits: Span; readonly periods: Span; readonly zigzag: number };
  readonly lead: number;
  readonly round: number;
  readonly fall: number;
  readonly suggest: {
    readonly rays: number;
    readonly top: number;
    readonly climb: Readonly<Record<'rise' | 'headroom' | 'width' | 'depth' | 'most' | 'inset' | 'behind' | 'starts' | 'seen', number>> & { readonly step: Span };
    readonly crack: { readonly count: number; readonly apart: number };
    readonly opening: { readonly longest: number; readonly beyond: number };
  };
}

/** Everything about carving formations; config/carving.yaml explains it. */
export const CARVING_CONFIG = data as unknown as CarvingConfig;

export const CARVE_KINDS = Object.keys(CARVING_CONFIG.kinds) as CarveKind[];
