import * as THREE from 'three';
import { DRESSING_CONFIG } from '../config/dressingConfig';
import { FORMATION_CONFIG, isFormationId, torLayoutOf, type FormationControls } from '../config/formationConfig';
import { torSheeting } from '../world/stones/formation/TorLayout';
import { hostOf, materialOf, type MaterialSettings } from '../mining/MaterialSettings';
import { veinShape } from '../mining/VeinField';
import type { StoneOre } from '../world/stones/StoneOreShader';
import type { StoneFormId } from './StoneForm';
import type { StoneSheeting } from '../world/stones/StoneSheeting';
import type { StoneCarpet } from '../world/stones/StonePatinaShader';
import {
  isPhysicalStyle,
  type StoneDebugView,
  type StoneLayers,
  type StoneSnow,
  type StoneStyle
} from '../world/stones/StoneLayerShader';
import { findStage } from './StoneGeneration';
import { stageParam, type StoneStage, type StoneStageKind } from './StoneStages';

const DEGREE = Math.PI / 180;

export interface LayerContext {
  readonly style: StoneStyle;
  readonly bands: number;
  readonly debugView: StoneDebugView;
  readonly maxSlope: number;
  /** Joints the shown rock was stepped along. */
  readonly sheets?: StoneSheeting;
  /** Compile the finest surface layers. */
  readonly rich?: boolean;
  readonly floor?: Readonly<Record<string, THREE.IUniform>>;
  /** Uniforms of snow with a light of its own. */
  readonly snowLight?: Readonly<Record<string, THREE.IUniform>>;
  /** What the rock is made of; plain rock when absent. */
  readonly material?: MaterialSettings | null;
}

function reader(
  stages: readonly StoneStage[],
  kind: StoneStageKind
): ((key: string) => number) | undefined {
  const stage = findStage(stages, kind);
  return stage?.enabled ? (key) => stageParam(stage, key, kind) : undefined;
}

export function resolveSnow(stages: readonly StoneStage[]): StoneSnow | undefined {
  const snow = reader(stages, 'snow');
  if (snow === undefined || snow('amount') === 0) {
    return undefined;
  }
  // The bearing names where the wind comes from; drifts build on the far side.
  const towards = snow('wind') * DEGREE + Math.PI;
  return {
    amount: snow('amount'),
    skirt: snow('skirt'),
    thickness: snow('thickness'),
    tatter: snow('tatter'),
    patchSize: snow('patchSize'),
    cling: snow('cling'),
    dust: snow('dust'),
    wind: new THREE.Vector2(Math.sin(towards), Math.cos(towards))
  };
}

/** Styles whose moss is a carpet with height rather than flat colonies. */
const CARPET_STYLES: ReadonlySet<StoneStyle> = new Set(['realistic', 'stylised', 'clay']);

export function resolveCarpet(
  stages: readonly StoneStage[],
  style: StoneStyle
): StoneCarpet | undefined {
  const growth = reader(stages, 'moss-lichen');
  if (growth === undefined || !CARPET_STYLES.has(style)) {
    return undefined;
  }
  const { colors } = DRESSING_CONFIG.moss;
  const { pale, grey, ochre, dark } = DRESSING_CONFIG.lichen;
  const freshness = growth('freshness');
  const dry = new THREE.Color(colors.dry);
  const aged = (color: string, share: number): THREE.Color =>
    new THREE.Color(color).lerp(dry, (1 - freshness) * share).multiplyScalar(growth('brightness'));
  return {
    cover: growth('moss') * (0.45 + 0.55 * growth('mossCoverage')),
    patchiness: growth('patchiness'),
    patchSize: growth('patchSize'),
    ledges: growth('ledges'),
    layered: growth('layered'),
    thickness: growth('thickness'),
    frondScale: isPhysicalStyle(style) ? 1 : DRESSING_CONFIG.moss.drawnScale,
    mossColors: {
      deep: aged(colors.deep, 0.35),
      mid: aged(colors.mid, 0.8),
      fresh: aged(colors.fresh, 1),
      dry
    },
    lichen: growth('lichen'),
    rosetteSize: growth('rosetteSize'),
    lichenColors: [pale, grey, ochre, dark].map((color) => new THREE.Color(color))
  };
}

/** Joints the material draws, for the formations that are cut along them. */
export function resolveSheeting(
  archetype: StoneFormId,
  formation: FormationControls
): StoneSheeting | undefined {
  return isFormationId(archetype) && FORMATION_CONFIG.kinds[archetype].columnStyle === 'massive'
    ? torSheeting(formation, torLayoutOf(archetype))
    : undefined;
}

export function resolveOre(settings: MaterialSettings | null | undefined): StoneOre | undefined {
  if (settings === null || settings === undefined) {
    return undefined;
  }
  const material = materialOf(settings);
  const host = hostOf(material);
  return {
    look: material.look,
    host: host === material ? undefined : host.look,
    vein: veinShape(settings),
    tarnish: settings.tarnish
  };
}

/** Translate the enabled stages into shader layers. */
export function resolveStoneLayers(
  stages: readonly StoneStage[],
  context: LayerContext
): StoneLayers {
  const fissures = reader(stages, 'fissures');
  const paint = reader(stages, 'paint');
  const patina = reader(stages, 'patina');
  const veins = reader(stages, 'minerals');
  const ice = reader(stages, 'ice');
  const dust = reader(stages, 'dust');
  return {
    ...context,
    carpet: resolveCarpet(stages, context.style),
    patina: patina && {
      stain: patina('stain'),
      iron: patina('iron'),
      streaks: patina('streaks'),
      crust: patina('crust'),
      cavity: patina('cavity'),
      zones: patina('zones'),
      grit: patina('grit'),
      cracks: patina('cracks'),
      scale: patina('scale')
    },
    fissures: fissures && {
      count: Math.round(fissures('count')),
      width: fissures('width'),
      depth: fissures('depth'),
      length: fissures('length'),
      wander: fissures('wander'),
      branches: fissures('branches'),
      pits: fissures('pits')
    },
    paint: paint && {
      gradient: paint('gradient'),
      warmth: paint('warmth'),
      brush: paint('brush'),
      facets: paint('facets'),
      edges: paint('edges'),
      mottle: paint('mottle'),
      chips: paint('chips'),
      scratches: paint('scratches'),
      breaks: paint('breaks'),
      tooling: paint('tooling')
    },
    veins: veins && {
      amount: veins('amount'),
      scale: veins('scale'),
      width: veins('width'),
      glow: veins('glow'),
      color: new THREE.Color().setHSL(
        veins('hue') / 360,
        veins('saturation'),
        veins('lightness'),
        THREE.SRGBColorSpace
      )
    },
    ice: ice && {
      amount: ice('amount'),
      depth: ice('depth'),
      cracks: ice('cracks'),
      rim: ice('rim'),
      rock: ice('rock'),
      color: new THREE.Color().setHSL(ice('hue') / 360, 0.75, 0.42)
    },
    dust: dust && { amount: dust('amount'), coverage: dust('coverage') },
    snow: resolveSnow(stages),
    ore: resolveOre(context.material)
  };
}
