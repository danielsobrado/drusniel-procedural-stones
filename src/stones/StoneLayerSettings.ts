import * as THREE from 'three';
import type { StoneDebugView, StoneLayers, StoneSnow, StoneStyle } from '../world/stones/StoneLayerShader';
import { findStage } from './StoneGeneration';
import { stageParam, type StoneStage, type StoneStageKind } from './StoneStages';

const DEGREE = Math.PI / 180;

export interface LayerContext {
  readonly style: StoneStyle;
  readonly bands: number;
  readonly debugView: StoneDebugView;
  readonly maxSlope: number;
  readonly floor?: Readonly<Record<string, THREE.IUniform>>;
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
    wind: new THREE.Vector2(Math.sin(towards), Math.cos(towards))
  };
}

/** Translate the enabled stages into shader layers. */
export function resolveStoneLayers(
  stages: readonly StoneStage[],
  context: LayerContext
): StoneLayers {
  const fissures = reader(stages, 'fissures');
  const paint = reader(stages, 'paint');
  const veins = reader(stages, 'minerals');
  const dust = reader(stages, 'dust');
  return {
    ...context,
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
      facets: paint('facets')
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
    dust: dust && { amount: dust('amount'), coverage: dust('coverage') },
    snow: resolveSnow(stages)
  };
}
