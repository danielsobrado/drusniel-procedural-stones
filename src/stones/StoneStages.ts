import { LAB_CONFIG, type ControlRange } from '../config/labConfig';

/**
 * The stone pipeline expressed as a fixed-order stack of stages.
 *
 * Unlike the texture lab's freely ordered material layers, a stone's stages
 * have an inherent order (a chip is cut out of a shape that already exists),
 * so the dock toggles and parametrizes them without reordering.
 */
export type StoneStageKind =
  | 'shape'
  | 'cuts'
  | 'chips'
  | 'indentation'
  | 'fracture-relief'
  | 'facets'
  | 'fissures'
  | 'strata'
  | 'texture'
  | 'patina'
  | 'weathering'
  | 'moss-lichen'
  | 'wetness'
  | 'minerals'
  | 'ice'
  | 'dust'
  | 'snow'
  | 'paint'
  | 'grain';

export const STONE_STAGE_ORDER: readonly StoneStageKind[] = [
  'shape',
  'cuts',
  'chips',
  'indentation',
  'fracture-relief',
  'facets',
  'strata',
  'fissures',
  'texture',
  'patina',
  'weathering',
  'moss-lichen',
  'wetness',
  'minerals',
  'ice',
  'dust',
  'snow',
  'paint',
  'grain'
];

export interface StoneStageDefinition {
  readonly kind: StoneStageKind;
  readonly label: string;
  readonly icon: string;
  readonly description: string;
  /** Parameter keys in display order; ranges come from config/lab.yaml. */
  readonly params: readonly { key: string; label: string }[];
  /** Stages that cannot be disabled (a stone always has a shape). */
  readonly locked?: boolean;
  /** Enabled state for a fresh project. */
  readonly defaultEnabled: boolean;
}

export const STONE_STAGE_DEFINITIONS: Record<StoneStageKind, StoneStageDefinition> = {
  shape: {
    kind: 'shape',
    label: 'Shape',
    icon: '⬠',
    description: 'Archetype profile: footprint, belly, crown, lean and embed.',
    locked: true,
    defaultEnabled: true,
    params: [
      { key: 'heightScale', label: 'Height' },
      { key: 'depthScale', label: 'Depth' },
      { key: 'taperScale', label: 'Taper' },
      { key: 'topScale', label: 'Crown width' },
      { key: 'topTiltScale', label: 'Crown tilt' },
      { key: 'leanScale', label: 'Lean' },
      { key: 'embedScale', label: 'Embed' }
    ]
  },
  cuts: {
    kind: 'cuts',
    label: 'Cuts',
    icon: '◪',
    description: 'Broad structural fracture planes clipped from the body.',
    defaultEnabled: true,
    params: [
      { key: 'extraCuts', label: 'Extra cuts' },
      { key: 'depthScale', label: 'Cut depth' }
    ]
  },
  chips: {
    kind: 'chips',
    label: 'Chips',
    icon: '◬',
    description: 'Sparse corner breaks carried by close-range geometry.',
    defaultEnabled: true,
    params: [
      { key: 'extraChips', label: 'Extra chips' },
      { key: 'depthScale', label: 'Chip depth' }
    ]
  },
  indentation: {
    kind: 'indentation',
    label: 'Indent',
    icon: '◔',
    description: 'Occasional shallow fracture scar on a broad side face.',
    defaultEnabled: true,
    params: [
      { key: 'chance', label: 'Chance' },
      { key: 'depthScale', label: 'Depth' }
    ]
  },
  'fracture-relief': {
    kind: 'fracture-relief',
    label: 'Relief',
    icon: '〰',
    description: 'Wavy rims along cut and fracture edges.',
    defaultEnabled: true,
    params: [{ key: 'strength', label: 'Strength' }]
  },
  facets: {
    kind: 'facets',
    label: 'Facets',
    icon: '◈',
    description: 'Cutting planes, rounded bevels, stance, merged masses, levels and split blocks. Faceted rocks only.',
    defaultEnabled: true,
    params: [
      { key: 'planes', label: 'Extra planes' },
      { key: 'bevel', label: 'Bevel' },
      { key: 'irregularity', label: 'Irregularity' },
      { key: 'masses', label: 'Extra masses' },
      { key: 'levels', label: 'Extra levels' },
      { key: 'levelHeight', label: 'Level height' },
      { key: 'walkability', label: 'Walkable tops' },
      { key: 'curvature', label: 'Plane bulge' },
      { key: 'waist', label: 'Waist' },
      { key: 'kink', label: 'Kinked stance' },
      { key: 'damage', label: 'Broken corners' },
      { key: 'steps', label: 'Ledges and notches' },
      { key: 'rubble', label: 'Fallen pieces' },
      { key: 'blocks', label: 'Extra blocks' },
      { key: 'blockGap', label: 'Block gap' },
      { key: 'blockOffset', label: 'Block slip' },
      { key: 'detail', label: 'Mesh detail' }
    ]
  },
  fissures: {
    kind: 'fissures',
    label: 'Cracks',
    icon: '⚟',
    description: 'Crack lines with forks and small pits; cut into the mesh of faceted rocks, drawn on the others.',
    defaultEnabled: false,
    params: [
      { key: 'count', label: 'Cracks' },
      { key: 'width', label: 'Width (m)' },
      { key: 'depth', label: 'Depth' },
      { key: 'length', label: 'Length' },
      { key: 'wander', label: 'Wander' },
      { key: 'branches', label: 'Forks' },
      { key: 'pits', label: 'Pits' },
      { key: 'rings', label: 'Run-round share' }
    ]
  },
  strata: {
    kind: 'strata',
    label: 'Strata',
    icon: '≡',
    description: 'Bedding shelves, cleavage softness, foot flare and mesh detail. Fractured rocks only.',
    defaultEnabled: true,
    params: [
      { key: 'frequency', label: 'Beds' },
      { key: 'depth', label: 'Bed depth' },
      { key: 'softness', label: 'Edge softness' },
      { key: 'foot', label: 'Foot flare' },
      { key: 'detail', label: 'Mesh detail' }
    ]
  },
  texture: {
    kind: 'texture',
    label: 'Texture',
    icon: '▩',
    description: 'Scanned rock projected over the palette, with its own relief.',
    defaultEnabled: false,
    params: [
      { key: 'strength', label: 'Detail' },
      { key: 'tint', label: 'Scan colour' },
      { key: 'normalStrength', label: 'Relief' },
      { key: 'size', label: 'Repeat (m)' },
      { key: 'detail', label: 'Fine relief' }
    ]
  },
  patina: {
    kind: 'patina',
    label: 'Patina',
    icon: '◍',
    description: 'Broad stains, rust, drip lines under ledges, weathered crust and dark cavities.',
    defaultEnabled: false,
    params: [
      { key: 'stain', label: 'Stains' },
      { key: 'iron', label: 'Rust' },
      { key: 'streaks', label: 'Drip lines' },
      { key: 'crust', label: 'Pale crust' },
      { key: 'cavity', label: 'Cavities' },
      { key: 'zones', label: 'Tonal zones' },
      { key: 'grit', label: 'Grit' },
      { key: 'cracks', label: 'Hairline cracks' },
      { key: 'scale', label: 'Stain size' }
    ]
  },
  weathering: {
    kind: 'weathering',
    label: 'Weathering',
    icon: '▒',
    description: 'Crust, stain and edge wear across the surface.',
    defaultEnabled: true,
    params: [
      { key: 'strength', label: 'Strength' },
      { key: 'edgeWearScale', label: 'Edge wear' },
      { key: 'bias', label: 'Age bias' }
    ]
  },
  'moss-lichen': {
    kind: 'moss-lichen',
    label: 'Moss',
    icon: '❦',
    description: 'Moss that creeps from ledges and hollows with real thickness, and lichen rosettes.',
    defaultEnabled: true,
    params: [
      { key: 'moss', label: 'Moss' },
      { key: 'mossCoverage', label: 'Coverage' },
      { key: 'lichen', label: 'Lichen' },
      { key: 'thickness', label: 'Thickness (m)' },
      { key: 'patchiness', label: 'Patchiness' },
      { key: 'patchSize', label: 'Patch size (m)' },
      { key: 'ledges', label: 'Follows joints' },
      { key: 'layered', label: 'Level bands' },
      { key: 'freshness', label: 'Freshness' },
      { key: 'brightness', label: 'Moss brightness' },
      { key: 'rosetteSize', label: 'Lichen size (m)' }
    ]
  },
  wetness: {
    kind: 'wetness',
    label: 'Wetness',
    icon: '≈',
    description: 'Waterline sheen and darkening up the body.',
    defaultEnabled: false,
    params: [
      { key: 'waterline', label: 'Waterline' },
      { key: 'strength', label: 'Strength' }
    ]
  },
  minerals: {
    kind: 'minerals',
    label: 'Veins',
    icon: '⚡',
    description: 'Mineral veins running through the body, from pale quartz to glowing crystal.',
    defaultEnabled: false,
    params: [
      { key: 'amount', label: 'Amount' },
      { key: 'scale', label: 'Frequency' },
      { key: 'width', label: 'Width' },
      { key: 'hue', label: 'Hue' },
      { key: 'saturation', label: 'Saturation' },
      { key: 'lightness', label: 'Lightness' },
      { key: 'glow', label: 'Glow' }
    ]
  },
  ice: {
    kind: 'ice',
    label: 'Ice',
    icon: '◇',
    description: 'Glacier ice: deep colour behind clear faces, cracks inside the block, pale thin edges and rock frozen in.',
    defaultEnabled: false,
    params: [
      { key: 'amount', label: 'Amount' },
      { key: 'depth', label: 'Seen depth' },
      { key: 'cracks', label: 'Inner cracks' },
      { key: 'rim', label: 'Pale edges' },
      { key: 'rock', label: 'Rock frozen in' },
      { key: 'hue', label: 'Hue' }
    ]
  },
  dust: {
    kind: 'dust',
    label: 'Dust',
    icon: '∴',
    description: 'Floor material settled on ledges and in hollows.',
    defaultEnabled: false,
    params: [
      { key: 'amount', label: 'Amount' },
      { key: 'coverage', label: 'Coverage' }
    ]
  },
  snow: {
    kind: 'snow',
    label: 'Snow',
    icon: '❄',
    description: 'Caps, crack fill and wind drifts, on the stone and on the floor.',
    defaultEnabled: false,
    params: [
      { key: 'amount', label: 'Amount' },
      { key: 'skirt', label: 'Drift skirt' },
      { key: 'wind', label: 'Wind from' },
      { key: 'thickness', label: 'Thickness' },
      { key: 'tatter', label: 'Torn by wind' },
      { key: 'patchSize', label: 'Patch size (m)' },
      { key: 'cling', label: 'Holds in cracks' },
      { key: 'dust', label: 'Fine snow on slopes' }
    ]
  },
  paint: {
    kind: 'paint',
    label: 'Paint',
    icon: '✎',
    description: 'Hand-painted finish: bright edges, a warm dark foot and brush variation.',
    defaultEnabled: false,
    params: [
      { key: 'edges', label: 'Edge light' },
      { key: 'gradient', label: 'Dark foot' },
      { key: 'warmth', label: 'Warm shade' },
      { key: 'brush', label: 'Brushwork' },
      { key: 'facets', label: 'Facet tones' },
      { key: 'mottle', label: 'Painted values' },
      { key: 'chips', label: 'Chipped edges' },
      { key: 'scratches', label: 'Scratches and pits' },
      { key: 'breaks', label: 'Broken edge light' },
      { key: 'tooling', label: 'Upright tool marks' }
    ]
  },
  grain: {
    kind: 'grain',
    label: 'Grain',
    icon: '▦',
    description: 'Triplanar surface grain and close-range growth detail.',
    defaultEnabled: true,
    params: [
      { key: 'strength', label: 'Albedo grain' },
      { key: 'normalStrength', label: 'Normal grain' },
      { key: 'size', label: 'Grain size' },
      { key: 'growthDetail', label: 'Growth detail' }
    ]
  }
};

export interface StoneStage {
  readonly kind: StoneStageKind;
  enabled: boolean;
  params: Record<string, number>;
}

export function stageParamRange(kind: StoneStageKind, key: string): ControlRange {
  const range = LAB_CONFIG.stages[kind]?.[key];
  if (range === undefined) {
    throw new Error(`Missing control range for stage "${kind}" param "${key}".`);
  }
  return range;
}

export function createDefaultStage(kind: StoneStageKind): StoneStage {
  const definition = STONE_STAGE_DEFINITIONS[kind];
  const params: Record<string, number> = {};
  for (const param of definition.params) {
    params[param.key] = stageParamRange(kind, param.key).default;
  }
  return { kind, enabled: definition.defaultEnabled, params };
}

export function createDefaultStages(): StoneStage[] {
  return STONE_STAGE_ORDER.map(createDefaultStage);
}

/** Read a stage param with its configured default as fallback. */
export function stageParam(stage: StoneStage | undefined, key: string, kind: StoneStageKind): number {
  const value = stage?.params[key];
  if (value !== undefined && Number.isFinite(value)) {
    return value;
  }
  return stageParamRange(kind, key).default;
}
