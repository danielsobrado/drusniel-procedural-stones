import data from './crystals.generated.json';

type Colour = readonly [number, number, number];
type Span = readonly [number, number];

/** Shape shared by crystals of one kind, as shares of their length. */
export interface CrystalHabit {
  readonly forms: number;
  readonly sides: number;
  readonly slim: Span;
  readonly taper: number;
  readonly tip: number;
  readonly flat: number;
  readonly uneven: number;
}

/** How light passes through a crystal, and the light it gives off. */
export interface CrystalSpecies {
  readonly label: string;
  readonly habit: string;
  readonly absorb: Colour;
  readonly zone: number;
  readonly milk: number;
  readonly veils: number;
  readonly body: Colour;
  readonly bend: number;
  readonly glow: Colour;
  readonly ember: number;
  /** How far that glow gathers in the middle of a crystal, 0 to 1. */
  readonly core?: number;
  /** Breaks inside, lined faces and a dark root, 0 to 1. */
  readonly breaks?: number;
  readonly crown?: Colour;
}

interface CrystalConfig {
  readonly habits: Readonly<Record<string, CrystalHabit>>;
  readonly species: Readonly<Record<string, CrystalSpecies>>;
  readonly growth: {
    readonly clusters: number;
    readonly length: Span;
    readonly leading: number;
    readonly others: Span;
    readonly lean: Span;
    readonly skirt: number;
    readonly socket: { readonly count: number; readonly away: Span; readonly size: Span; readonly sunk: number };
    readonly sunk: number;
    readonly patches: number;
    readonly patch: Span;
    readonly crowd: number;
    readonly coatLength: Span;
    readonly crust: { readonly reach: number; readonly small: number; readonly full: number };
    readonly beam: { readonly girth: Span; readonly sunk: number; readonly reach: number };
  };
  readonly light: { readonly bin: number; readonly reach: number; readonly span: number; readonly strength: number };
}

export const CRYSTAL_CONFIG = data as unknown as CrystalConfig;
export const USUAL_CRYSTAL = 'amethyst';
