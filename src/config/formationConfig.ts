import type { StonePaletteKey } from '../world/stones/StonePalette';
import type { RockTextureKey } from './rockTextureConfig';
import data from './formations.generated.json';

export const FORMATION_IDS = [
  'hero-cliff',
  'spire-group',
  'basalt-columns',
  'mossy-ledges'
] as const;

export type FormationId = (typeof FORMATION_IDS)[number];

export const FORMATION_PARTS = ['stack', 'block', 'ledge', 'paving', 'prism'] as const;

/** Columns, side blocks, terraces, floor slabs and polygonal columns. */
export type FormationPart = (typeof FORMATION_PARTS)[number];

type Range = readonly [number, number];
type Vector = readonly [number, number, number];

/** Everything that shapes a formation. Lengths are in metres. */
export interface FormationControls {
  readonly columns: number;
  readonly height: number;
  readonly heightVariation: number;
  readonly columnWidth: number;
  /** Distance between columns in column widths. */
  readonly spread: number;
  readonly fluting: number;
  /** Flutes per metre. */
  readonly fluteFrequency: number;
  /** 0 melts neighbouring shafts together, 1 parts them with sharp clefts. */
  readonly cleft: number;
  readonly crown: number;
  readonly taper: number;
  readonly lean: number;
  readonly erosion: number;
  readonly shoulders: number;
  readonly ledgeLevels: number;
  readonly ledgeHeight: number;
  readonly ledgeDepth: number;
  /** 0 leaves tops tilted and uneven, 1 makes them level. */
  readonly walkability: number;
  /** Width of the paved band around the foot. */
  readonly paving: number;
  readonly cracks: number;
  readonly moss: number;
  /** Mesh density: 1 for near views, less for distant ones. */
  readonly detail: number;
}

/** Where a camera shows the formation best. Angles are in degrees. */
export interface FormationView {
  readonly azimuth: number;
  readonly elevation: number;
  readonly distance: number;
  readonly target: Vector;
  readonly fov: number;
}

export interface FormationSpec {
  readonly label: string;
  readonly glyph: string;
  readonly paletteKey: StonePaletteKey;
  readonly textureKey: RockTextureKey;
  readonly columnStyle: 'fluted' | 'prismatic';
  readonly defaults: FormationControls;
  readonly view: FormationView;
}

export interface FormationConfig {
  readonly mesh: {
    readonly cells: Readonly<Record<FormationPart, number>>;
    readonly farDetail: number;
    readonly growOnOverflow: number;
    readonly buriedDepth: number;
    readonly root: number;
  };
  readonly surface: {
    readonly creaseStart: number;
    readonly creaseEnd: number;
    readonly ridgeStart: number;
    readonly ridgeEnd: number;
    readonly edgeWear: number;
    readonly occlusion: readonly Range[];
    readonly occlusionStrength: number;
    readonly mossSlope: Range;
    readonly mossPatchSize: number;
    readonly mossFrayed: number;
    readonly mossShare: Readonly<Record<FormationPart, number>>;
  };
  readonly layout: {
    readonly companions: {
      readonly count: Range;
      readonly reach: Range;
      readonly radius: Range;
      readonly height: Range;
    };
    readonly backRow: { readonly share: number; readonly offset: number; readonly height: number };
    readonly stackSides: Range;
    readonly shoulder: {
      readonly height: number;
      readonly width: number;
      readonly depth: number;
      readonly step: number;
    };
    readonly ledge: {
      readonly width: number;
      readonly jitter: number;
      readonly gap: number;
      readonly seal: number;
      readonly heightJitter: number;
      readonly tilt: number;
      readonly round: number;
    };
    readonly paving: {
      readonly size: number;
      readonly jitter: number;
      readonly gap: number;
      readonly seal: number;
      readonly height: Range;
      readonly layer: number;
      readonly tilt: number;
      readonly round: number;
    };
    readonly prism: {
      readonly jitter: number;
      readonly gap: number;
      readonly seal: number;
      readonly round: number;
      readonly perColumn: number;
      readonly fall: number;
      readonly step: number;
    };
  };
  readonly kinds: Readonly<Record<FormationId, FormationSpec>>;
}

export const FORMATION_CONFIG = data as unknown as FormationConfig;

export function isFormationId(value: unknown): value is FormationId {
  return (FORMATION_IDS as readonly unknown[]).includes(value);
}
