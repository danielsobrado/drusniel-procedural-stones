import data from './carving.generated.json';

export type CarveKind = keyof typeof data.kinds;
export type CarveNumber = 'width' | 'height' | 'depth' | 'turn';

export interface CarveKindConfig {
  readonly label: string;
  readonly hint: string;
  readonly start: Readonly<Record<CarveNumber, number>>;
  /** Numbers that mean something for the kind, with the words for them. */
  readonly sliders: Readonly<Partial<Record<CarveNumber, string>>>;
}

type Span = readonly [number, number];

/** Everything about carving formations; config/carving.yaml explains it. */
export const CARVING_CONFIG = data as unknown as Omit<typeof data, 'kinds' | 'walls'> & {
  readonly kinds: Readonly<Record<CarveKind, CarveKindConfig>>;
  readonly walls: Readonly<Omit<typeof data.walls, 'limits' | 'periods'>> & { readonly limits: Span; readonly periods: Span };
};

export const CARVE_KINDS = Object.keys(data.kinds) as CarveKind[];
