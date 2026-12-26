import type { Carve } from '../world/stones/carve/Carve';
import type { StonePaletteKey } from '../world/stones/StonePalette';
import type { StoneSheeting } from '../world/stones/StoneSheeting';
import type { MantleForm, BankForm, PillowForm } from '../world/stones/formation/MantleField';
import type { BenchShape } from '../world/stones/formation/BenchRelief';
import type { TorRelief } from '../world/stones/formation/TorField';
import type { RockTextureKey } from './rockTextureConfig';
import data from './formations.generated.json';
import massings from './massings.generated.json';

export const FORMATION_IDS = [
  'hero-cliff',
  'spire-group',
  'basalt-columns',
  'mossy-ledges',
  'granite-tor',
  'red-basin',
  'desert-pillars',
  'wind-arches',
  'canyon-wall',
  'mushroom-rocks',
  'cleft-crag',
  'leaning-stack',
  'stepped-blocks',
  'snowy-knolls',
  'ice-blocks',
  'ice-cave',
  'crystal-cave'
] as const;

export type FormationId = (typeof FORMATION_IDS)[number];

export const FORMATION_PARTS = ['stack', 'block', 'ledge', 'paving', 'prism', 'rubble'] as const;

/** Towers, side blocks, terraces, floor slabs, polygonal columns and loose rock. */
export type FormationPart = (typeof FORMATION_PARTS)[number];

/** Soft layers that lie on rock with a thickness of their own. */
export type MantleKind = 'moss' | 'snow';

type Range = readonly [number, number];
type Vector = readonly [number, number, number];

/** Everything that shapes a formation. Lengths are in metres. */
export interface FormationControls {
  /** What has been carved out by hand; absent while the rock is as it grew. */
  readonly carves?: readonly Carve[];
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
  /** How far broken blocks and beds are set back. */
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
  /** Amount of loose rock in the joints and below drops. */
  readonly rubble: number;
  /** Depth to which soft beds are eaten back, and the mean thickness of a bed. */
  readonly bedding: number;
  readonly bedThickness: number;
  /** Depth eaten out of the foot, and from below jutting heads. */
  readonly undercut: number;
  readonly overhang: number;
  /** Depth of rounded wind hollows. */
  readonly pockets: number;
  /** How sharply upright joints part the rock into blocks, and the mean width and height of a block. */
  readonly fracture: number;
  readonly jointSpacing: number;
  readonly jointHeight: number;
  /** 0 breaks every face alike; 1 keeps faces whole and gathers the breaks at crowns, feet and in patches. */
  readonly calm: number;
  /** 0 parts beds by steps, 1 wears them into bulges with grooves between. */
  readonly bedRound: number;
  /** Contrast of colour from bed to bed. */
  readonly bedTint: number;
  /** Openings worn right through the rock. */
  readonly arches: number;
  /** How far a massive cliff rises in walls with shoulders between them, and gullies that run down it. */
  readonly terraces: number;
  readonly gullies: number;
  /** How far large blocks of a massive cliff stand back from each other. */
  readonly benches: number;
  /** Depth of a moss cushion, and of snow, that lies on the rock as a body of its own. */
  readonly cushion: number;
  readonly snowpack: number;
  /** 0 leaves snow in wind-torn patches, 1 lets it settle into rounded pillows that overhang edges. */
  readonly snowPillow: number;
  /** How much less steep rock must be before snow stays on it. */
  readonly snowSlip: number;
  /** How far snow drops its loose scraps and keeps fine edges on coarse rock. */
  readonly snowTidy: number;
  /** 0 lets patches of snow lie by chance, 1 banks it in the corners between ledges and walls. */
  readonly snowBank: number;
  /** Tunnel in a glacier: length, width, and how far it swings sideways. */
  readonly caveLength: number;
  readonly caveWidth: number;
  readonly caveBend: number;
  /** Side rooms, width of the opening, and width of a shaft in the roof. */
  readonly caveChambers: number;
  readonly caveMouth: number;
  readonly caveSkylight: number;
  /** Size and depth of the cups that air has melted, and depth between the hoops round the vault. */
  readonly caveScallops: number;
  readonly caveScallopDepth: number;
  readonly caveRibs: number;
  /** Relief of dirty beds near the floor. */
  readonly caveLayers: number;
  readonly caveIcicles: number;
  readonly cavePillars: number;
  readonly caveBulges: number;
  readonly caveBlocks: number;
  /** Ice over the vault. */
  readonly caveRoof: number;
  readonly caveStream: number;
  readonly caveStones: number;
  /** Spires that stand on the ground, thick teeth that hang from the vault, and steps of ice up to the mouth. */
  readonly caveSpires: number;
  readonly caveTeeth: number;
  readonly caveSteps: number;
  /** Snow blown in on ground and ledges, and how far the stream is frozen. */
  readonly caveSnow: number;
  readonly caveFrozen: number;
  /** 0 covers the walls in even cups; 1 carves scallops, ledges and long ridges of uneven size, lit from the openings. */
  readonly caveSculpt: number;
  /** Width of a shelf of ice that lies along the walls at the water, in metres. */
  readonly caveShelf: number;
  /** 1 makes walls of broken rock instead of ice. */
  readonly caveRock: number;
  /** Clusters of crystals, their size, the share that hangs from the roof, and the share of the second species. */
  readonly caveCrystals: number;
  readonly caveCrystalSize: number;
  readonly caveCrystalRoof: number;
  readonly caveCrystalMix: number;
  /** Small crystals that coat patches of the wall. */
  readonly caveCoat: number;
  /** Great crystals that lie across the cave from wall to wall. */
  readonly caveBeams: number;
  /** Flowstone that ribs pillars and teeth, and broken rock round the roots of great crystals. */
  readonly cavePillarRibs: number;
  readonly caveSockets: number;
  readonly caveFolds: number;
  readonly caveDrips: number;
  /** Archways of rock or ice across the hollow, and the width of great crystals against the usual. */
  readonly caveArches: number;
  readonly caveCrystalGirth: number;
  /** Width of a way that is kept free from end to end; with one, rules lay the cave out along it. */
  readonly caveRoute: number;
  /** Crystals that serve as lamps along that way. */
  readonly caveLamps: number;
  readonly caveLampMix: number;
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
  readonly columnStyle: 'fluted' | 'prismatic' | 'massive' | 'weathered' | 'cave';
  readonly defaults: FormationControls;
  readonly view: FormationView;
  /** Masses and openings of a weathered scene, in metres at the default size, front towards +z. */
  readonly masses?: readonly WindMassSpec[];
  readonly holes?: readonly WindHoleSpec[];
}

/** One rounded mass worn by wind. */
export interface WindMassSpec {
  readonly at: Range;
  /** Foot and top; a foot above 0 leaves open air below. */
  readonly rise: Range;
  readonly radii: Range;
  /** Degrees. */
  readonly yaw?: number;
  /** Share of the width lost towards the top; negative values widen it. */
  readonly taper?: number;
  /** Drift per metre of height. */
  readonly lean?: Range;
  readonly tilt?: Range;
  /** Thickness of the head that juts out over the waist. */
  readonly head?: number;
  readonly flare?: number;
  /** Extra width where the mass runs into the rock it carries. */
  readonly bloom?: number;
  /** Height over which the crown is broken into splinters. */
  readonly crest?: number;
  /** Share of the bedding that shows; 0 leaves sheer walls. */
  readonly bedded?: number;
  readonly sides?: number;
  /** Break across the crown: normal, and distance from the middle of the top. */
  readonly cut?: readonly [number, number, number, number];
  /** Share of the calm that the mass keeps; 0 breaks it all over. */
  readonly calm?: number;
  /** Mesh cells this many times larger for the whole body, for rock seen from afar. */
  readonly coarse?: number;
  /** Masses with the same number melt together. */
  readonly body?: number;
}

export interface WindHoleSpec {
  readonly at: Vector;
  /** Degrees between the tunnel and the view from the front. */
  readonly yaw?: number;
  /** Half width and half height. */
  readonly size: Range;
  readonly body?: number;
  /** How far the opening widens from its middle outwards: share gained per half width of depth. */
  readonly flare?: number;
}

/** Shared form of rock worn by wind. Lengths are in metres. */
export interface WindLayoutConfig {
  readonly cell: number;
  /** Bodies with cells this many times larger are far scenery. */
  readonly distant: number;
  readonly jitter: number;
  /** Steepest that beds dip, per metre. */
  readonly dip: number;
  readonly tilt: number;
  readonly sides: number;
  readonly sideJitter: number;
  /** Farthest corner of a mass, as a share of its longer radius. */
  readonly corner: number;
  readonly edgeRound: number;
  readonly crownRound: number;
  readonly footRound: number;
  /** Most that carving takes off a mass, as a share of its half width. */
  readonly core: number;
  /** Slanting breaks across a crown: how many, their rise per metre, and distance from its middle in half widths. */
  readonly crownBreaks: { readonly count: Range; readonly rise: Range; readonly reach: Range };
  /** Fractured rock: deepest step between blocks, crest of masses without their own, share of edge rounding kept, fillet between masses, and widest angle shaded round, and share of blocks that hold their place without cracks. */
  readonly fracture: {
    readonly firm: number;
    readonly depth: number;
    readonly crest: number;
    readonly round: number;
    readonly merge: number;
    readonly smooth: number;
  };
  readonly undercutHeight: number;
  /** Calm rock: broad bulges, where breaks gather, their softness, and the fillet between masses. */
  readonly calm: {
    readonly swell: number;
    readonly swellPeriod: number;
    readonly patch: number;
    readonly crown: Range;
    readonly foot: Range;
    readonly fade: number;
    readonly merge: number;
    readonly round: number;
  };
  readonly pocketSize: number;
  /** Fillet between masses at cleft 0 and at cleft 1. */
  readonly merge: Range;
  /** Widest angle, in degrees, over which edges are shaded round. */
  readonly smooth: number;
  readonly relief: {
    readonly breaks: number;
    readonly block: Range;
    readonly crack: number;
    readonly top: number;
    readonly warp: number;
    readonly swell: number;
  };
  /** Fallen slabs: thickness and edge wear as shares of their width, how far they lie from the rock, and what differs from other loose rock. */
  readonly slab: {
    readonly flat: Range;
    readonly bevel: number;
    readonly fan: number;
    readonly size: Range;
    readonly bias: number;
    readonly rise: number;
  };
  /** Contrast between beds. */
  readonly shade: number;
}

/** One authored mass of a tor, in metres at the authored size. */
export interface TorMassSpec {
  readonly at: Vector;
  readonly radii: Vector;
  readonly squareness: number;
  /** Degrees. */
  readonly yaw: number;
  /** Normal and distance from the middle of the mass. */
  readonly planes: readonly (readonly [number, number, number, number])[];
  /** Upright fractures: normal x and z, offset, and how far the rock beyond stands back. */
  readonly splits?: readonly (readonly [number, number, number, number])[];
  /** Mesh cells this many times larger, for rock seen from afar. */
  readonly coarse?: number;
}

export interface TorLayoutConfig {
  /** Column width and height for which the masses are authored. */
  readonly size: Range;
  readonly cells: readonly [number, number, number];
  /** Depth the masses reach below the floor, for uneven ground. */
  readonly buried: number;
  readonly jitter: number;
  /** Reach over which near masses flow into one body, in metres; they stay apart when absent. */
  readonly blend?: number;
  /** Depth inside lower rock from which an underside is left out. */
  readonly resting?: number;
  readonly sheeting: Omit<StoneSheeting, 'thickness' | 'open'>;
  readonly relief: Omit<TorRelief, 'sheeting' | 'terraces' | 'terraceHeight' | 'gullies' | 'benches'> & {
    /** Ledges that make up one steep wall, and the depth of gullies at 1, in metres. */
    readonly terraceLedges: number;
    readonly gullyDepth: number;
    /** Tilted beds that break into large blocks; their depth is the one at 1. */
    readonly benches: Omit<BenchShape, 'seed'>;
  };
  readonly masses: readonly TorMassSpec[];
  readonly rubble: {
    readonly count: number;
    /** Share of flat slabs. */
    readonly slabs: number;
    readonly size: Range;
    /** Middle and half width of the arc it lies in, in degrees. */
    readonly arc: Range;
    /** Number of rockfalls and how far each spreads sideways, in degrees. */
    readonly falls: number;
    readonly scatter: number;
    readonly start: number;
    readonly spread: number;
  };
}

/** How one bed of rock is split into slabs. */
export interface BedForm {
  readonly area: Range;
  readonly gap: number;
  readonly seal: number;
  readonly round: number;
  readonly tilt: number;
  readonly heightJitter: number;
  /** How far the front runs in and out, in terrace depths. */
  readonly ragged: number;
  /** Thickness of the thinner beds within it, and how deep the weak ones are eaten back. */
  readonly bed: number;
  readonly setback: number;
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
    readonly edgeWear: number;
    readonly occlusion: readonly Range[];
    readonly occlusionStrength: number;
    /** Moss stays off hard edges by this share. */
    readonly mossRim: number;
    /** Contrast of the streaks that water leaves on steep rock. */
    readonly streaks: number;
    /** Amount baked where moss grows; low values fade over a whole facet instead of ending at its edge. */
    readonly mossStrength: number;
    readonly mossSlope: Range;
    readonly mossPatchSize: number;
    readonly mossFrayed: number;
    readonly mossShare: Readonly<Record<FormationPart, number>>;
  };
  /** Carving per part: groove and break shares, block size, crack and top depth in metres. */
  readonly relief: Readonly<
    Record<
      FormationPart,
      {
        readonly flute: number;
        readonly breaks: number;
        readonly block: Range;
        readonly crack: number;
        readonly top: number;
        /** How far outlines wander, in metres. */
        readonly warp: number;
      }
    >
  >;
  readonly layout: {
    readonly tor: TorLayoutConfig;
    readonly wind: WindLayoutConfig;
    readonly companions: {
      readonly count: Range;
      readonly reach: Range;
      readonly radius: Range;
      readonly height: Range;
    };
    /** Slim ribs that split off a buttress: chance, height and size as shares of it, and how far buttresses draw in. */
    readonly rib: {
      /** Size of the tower's own body, as a share of its radius. */
      readonly body: number;
      readonly chance: number;
      readonly height: Range;
      readonly radius: Range;
      readonly offset: number;
      readonly inwards: number;
    };
    readonly backRow: { readonly share: number; readonly offset: number; readonly height: number };
    readonly tower: {
      readonly sides: Range;
      readonly tilt: number;
      readonly cuts: Range;
      readonly segment: Range;
      readonly setback: number;
      readonly shift: number;
      readonly flare: number;
      /** Most that an edge is worn round, as a share of the radius. */
      readonly round: number;
    };
    readonly shoulder: {
      readonly height: number;
      readonly width: number;
      readonly depth: number;
      readonly step: number;
      readonly area: Range;
      readonly round: number;
    };
    readonly ledge: BedForm;
    readonly paving: BedForm & {
      /** Foot, top, reach as a share of the paving and share of slabs kept, per bed. */
      readonly beds: readonly (readonly [number, number, number, number])[];
    };
    readonly prism: {
      readonly jitter: number;
      readonly gap: number;
      readonly round: number;
      readonly perColumn: number;
      readonly plateaus: number;
      readonly fall: number;
      readonly drum: Range;
      readonly slip: number;
      /** Height step between neighbouring tops, and how steeply a cluster climbs. */
      readonly step: number;
      readonly slope: number;
      readonly jointTilt: number;
      readonly jointWidth: number;
      /** Most that a worn top is domed or dished. */
      readonly dome: number;
    };
    readonly scree: {
      readonly count: number;
      readonly size: Range;
      readonly probe: number;
      /** Larger values favour small blocks. */
      readonly bias: number;
      /** Height of a block's middle over the ground, as a share of its size; low values bury it. */
      readonly rise: number;
      readonly minimumDrop: number;
      readonly fullDrop: number;
    };
  };
  readonly kinds: Readonly<Record<FormationId, FormationSpec>>;
}

const authored = data as unknown as FormationConfig;
const { layouts, mantles, pillow, bank, tidy, fringe, kinds: massed } = massings as unknown as {
  readonly mantles: Readonly<Record<MantleKind, MantleForm>>;
  readonly pillow: PillowForm;
  readonly bank: BankForm;
  readonly tidy: { readonly detail: number; readonly scrap: number };
  readonly fringe: { readonly reach: number; readonly share: number };
  readonly layouts: Readonly<Partial<Record<FormationId, Partial<TorLayoutConfig>>>>;
  readonly kinds: Readonly<Record<string, FormationSpec>>;
};

/** Only a cave has a hollow; the shape controls of a cave and of other rock never meet. */
const SOLID = {
  caveLength: 0, caveWidth: 0, caveBend: 0, caveChambers: 0, caveMouth: 0, caveSkylight: 0, caveScallops: 0, caveScallopDepth: 0, caveRibs: 0,
  caveLayers: 0, caveIcicles: 0, cavePillars: 0, caveBulges: 0, caveBlocks: 0, caveRoof: 0, caveStream: 0, caveStones: 0,
  caveSpires: 0, caveTeeth: 0, caveSteps: 0, caveSnow: 0, caveFrozen: 0, caveSculpt: 0, caveShelf: 0,
  caveRock: 0, caveCrystals: 0, caveCrystalSize: 0, caveCrystalRoof: 0, caveCrystalMix: 0, caveCoat: 0, caveBeams: 0,
  cavePillarRibs: 0, caveSockets: 0, caveFolds: 0, caveDrips: 0, caveArches: 0, caveCrystalGirth: 0, caveRoute: 0, caveLamps: 0, caveLampMix: 0
} as const;

export const CAVE_KEYS = Object.keys(SOLID) as readonly (keyof typeof SOLID)[];

/** Rock is bare and evenly broken unless its kind says otherwise. */
const BARE = { cushion: 0, snowpack: 0, snowPillow: 0, snowSlip: 0, snowTidy: 0, snowBank: 0, calm: 0, bedRound: 0, bedTint: 0, terraces: 0, gullies: 0, benches: 0 } as const;

const kinds = Object.fromEntries(
  Object.entries({ ...authored.kinds, ...massed }).map(([id, spec]) => [
    id, { ...spec, defaults: { ...BARE, ...SOLID, ...spec.defaults } }
  ])
) as Record<FormationId, FormationSpec>;

export const FORMATION_CONFIG: FormationConfig = { ...authored, kinds };

export const MANTLES: Readonly<Record<MantleKind, MantleForm>> = mantles;

export const SNOW_PILLOW: PillowForm = pillow;

export const SNOW_BANK: BankForm = bank;

export const SNOW_TIDY = tidy;
export const SNOW_FRINGE = fringe;

/** Masses of a massive kind: the tor's layout with whatever the kind replaces. */
export function torLayoutOf(id: FormationId): TorLayoutConfig {
  return { ...authored.layout.tor, ...layouts[id] };
}

/** Whether a form is a hollow that is seen from within. */
export function isCaveId(value: unknown): boolean {
  return isFormationId(value) && FORMATION_CONFIG.kinds[value].columnStyle === 'cave';
}

export function isFormationId(value: unknown): value is FormationId {
  return (FORMATION_IDS as readonly unknown[]).includes(value);
}
