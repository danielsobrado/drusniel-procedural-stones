import creditsData from './credits.generated.json';
import interfaceData from './interface.generated.json';

import type { PieceScope, SourceKind } from '../stones/RockSource';

export type InspectorTab = 'look' | 'shape' | 'surface' | 'material' | 'floor' | 'light' | 'scene';

export type StoneFamily = 'clipped' | 'fractured' | 'faceted' | 'formation' | 'model';

interface TabConfig {
  readonly id: InspectorTab;
  readonly label: string;
  readonly stages?: readonly string[];
}

/** Colours and line widths in pixels of the outlines round rocks. */
export interface HighlightStyle {
  readonly picked: string;
  readonly own: string;
  readonly halo: string;
  readonly width: number;
  readonly ownWidth: number;
  readonly tint: number;
}

interface InterfaceConfig {
  readonly starter: string;
  readonly sculpting: {
    readonly lumps: number;
    readonly dot: number;
    readonly gravity: number;
    readonly touch: number;
    readonly wheel: number;
    readonly settle: number;
    readonly colors: Readonly<Record<'lump' | 'gravity' | 'held' | 'ring', string>>;
  };
  readonly limits: {
    readonly snapshotLongEdge: number;
    readonly shareLink: number;
    readonly cameraViews: number;
    readonly ownMaterials: number;
    readonly randomSpread: number;
    readonly tapTravel: number;
  };
  readonly sources: Readonly<Record<SourceKind, { readonly label: string; readonly note: string }>>;
  readonly pieceScopes: Readonly<Record<PieceScope, string>>;
  readonly pieceNotes: Readonly<Record<'field' | 'course' | 'sculpt' | 'walk' | 'pick', string>>;
  readonly highlight: HighlightStyle;
  readonly tabs: readonly TabConfig[];
  readonly stageFamilies: Readonly<Record<string, readonly StoneFamily[]>>;
  readonly palettes: Readonly<Record<string, string>>;
  readonly environments: Readonly<Record<string, string>>;
  readonly walkPlaces: Readonly<Record<string, string>>;
  readonly labels: Readonly<Record<string, Readonly<Record<string, string>>>>;
  readonly help: readonly {
    readonly title: string;
    readonly rows: readonly (readonly string[])[];
  }[];
}

export interface ModelCredit {
  readonly title: string;
  readonly author: string;
  readonly url: string;
}

interface CreditsConfig {
  readonly licence: { readonly label: string; readonly url: string };
  readonly changes: string;
  readonly models: Readonly<Record<string, ModelCredit>>;
  /** Scans behind the detail pieces, keyed as in pieces.yaml. */
  readonly scans: {
    readonly by: string;
    readonly licence: { readonly label: string; readonly url: string };
    readonly works: Readonly<Record<string, ModelCredit>>;
  };
  readonly others: readonly {
    readonly label: string;
    readonly by: string;
    readonly licence: string;
  }[];
}

export const INTERFACE_CONFIG = interfaceData as unknown as InterfaceConfig;
export const CREDITS_CONFIG = creditsData as unknown as CreditsConfig;

/** `edgeWearScale` becomes `Edge wear scale`. */
export function humanise(key: string): string {
  const words = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[-_]/g, ' ').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function settingLabel(section: string, key: string): string {
  return INTERFACE_CONFIG.labels[section]?.[key] ?? humanise(key);
}
