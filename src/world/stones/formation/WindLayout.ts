import {
  FORMATION_CONFIG,
  type FormationControls,
  type FormationSpec,
  type WindHoleSpec,
  type WindMassSpec
} from '../../../config/formationConfig';
import type { StoneRandom } from '../StoneRandom';
import type { CrownCut, FormationBody, Relief, Shaft, WindWaist } from './FormationField';
import type { PlanSide } from './PlanCells';
import type { FractureRelief } from './Fracture';
import type { WindHole, WindRelief } from './WindRelief';

const RADIANS = Math.PI / 180;
const SEED_LIMIT = 0x7fffffff;
/** Control value at which authored tapers apply unchanged. */
const NEUTRAL = 0.5;
/** Slim shafts lose no more than this share of their half width to the wind. */
const MOST_EATEN = 0.62;

/** Bedding and wind pockets asked for by the controls, or nothing when both are off. */
export function windRelief(controls: FormationControls, random: StoneRandom): WindRelief | undefined {
  const { bedding, bedThickness, bedRound, pockets } = controls;
  if (bedding <= 0 && pockets <= 0) {
    return undefined;
  }
  const { dip, pocketSize } = FORMATION_CONFIG.layout.wind;
  return {
    seed: random.integer(0, SEED_LIMIT),
    bedding,
    bedThickness,
    round: bedRound,
    dipX: random.signed(dip),
    dipZ: random.signed(dip),
    pockets,
    pocketSize
  };
}

/** Upright joints asked for by the controls, or nothing when they are off. */
export function fractureRelief({ fracture, jointSpacing, jointHeight, cracks, calm }: FormationControls, random: StoneRandom): FractureRelief | undefined {
  if (fracture <= 0) {
    return undefined;
  }
  const { patch, crown, foot, fade } = FORMATION_CONFIG.layout.wind.calm;
  return {
    seed: random.integer(0, SEED_LIMIT),
    depth: fracture * FORMATION_CONFIG.layout.wind.fracture.depth,
    spacing: jointSpacing,
    height: jointHeight,
    turn: fracture,
    calm: calm > 0 ? { amount: calm, patch, crown, foot, fade } : undefined,
    firm: FORMATION_CONFIG.layout.wind.fracture.firm * (1 - cracks)
  };
}

/** Undercut and overhang of a shaft of a given half width. */
export function windWaist(controls: FormationControls, top: number, width: number, head = 0): WindWaist | undefined {
  const { undercut, overhang } = controls;
  const { undercutHeight } = FORMATION_CONFIG.layout.wind;
  if (undercut <= 0 && (overhang <= 0 || head <= 0)) {
    return undefined;
  }
  const most = width * MOST_EATEN;
  return {
    undercut: Math.min(undercut, most),
    undercutTo: Math.min(undercutHeight, top * NEUTRAL),
    overhang: head > 0 ? Math.min(overhang, most) : 0,
    headFrom: top - head
  };
}

/** Sides of a rough oval, turned by `yaw`. */
function ovalSides(random: StoneRandom, count: number, [wide, deep]: readonly [number, number], yaw: number): PlanSide[] {
  const { sideJitter } = FORMATION_CONFIG.layout.wind;
  const turn = random.range(0, Math.PI * 2);
  return Array.from({ length: count }, (_, index) => {
    const angle = turn + ((index + random.signed(0.28)) / count) * Math.PI * 2;
    const reach = Math.hypot(Math.cos(angle) * wide, Math.sin(angle) * deep) * random.range(1 - sideJitter, 1);
    return { nx: Math.cos(angle + yaw), nz: Math.sin(angle + yaw), reach };
  });
}

/** How far the controls stretch the authored scene. */
interface Stretch {
  readonly wide: number;
  readonly high: number;
  readonly apart: number;
  readonly lean: number;
}

function stretchOf(controls: FormationControls, defaults: FormationControls): Stretch {
  const { jitter } = FORMATION_CONFIG.layout.wind;
  const ratio = (key: 'columnWidth' | 'height' | 'spread'): number => controls[key] / defaults[key];
  const wide = ratio('columnWidth');
  return { wide, high: ratio('height'), apart: wide * ratio('spread'), lean: controls.lean * jitter };
}

/** Slanting breaks that keep a crown from ending flat. */
function crownBreaks(random: StoneRandom, width: number): CrownCut[] {
  const { count, rise, reach } = FORMATION_CONFIG.layout.wind.crownBreaks;
  return Array.from({ length: random.integer(...count) }, () => {
    const angle = random.range(0, Math.PI * 2);
    const up = random.range(...rise);
    const length = Math.hypot(1, up);
    return {
      nx: Math.cos(angle) / length,
      ny: up / length,
      nz: Math.sin(angle) / length,
      reach: (width * random.range(...reach)) / length
    };
  });
}

function massShaft(
  mass: WindMassSpec,
  controls: FormationControls,
  { wide, high, apart, lean }: Stretch,
  random: StoneRandom
): Shaft {
  const { wind } = FORMATION_CONFIG.layout;
  const vary = (reach: number): number => 1 + random.signed(reach);
  const root = -FORMATION_CONFIG.mesh.root;
  const [foot, crown] = mass.rise;
  const hangs = foot > 0;
  const top = crown * high * vary(controls.heightVariation * wind.jitter);
  const radii = mass.radii.map((radius) => radius * wide * vary(wind.jitter)) as [number, number];
  const width = Math.min(...radii);
  const taper = Math.min(0.94, (mass.taper ?? 0) * (controls.taper / NEUTRAL));
  const [leanX, leanZ] = mass.lean ?? [0, 0];
  const [tiltX, tiltZ] = mass.tilt ?? [0, 0];
  const uneven = wind.tilt * (1 - controls.walkability);
  const cut = mass.cut;
  // Fractured rock keeps its corners, except where wind has worn it calm.
  const calm = controls.calm * (mass.calm ?? 1);
  const sharp = 1 - controls.fracture * (1 - wind.fracture.round);
  const kept = sharp + (wind.calm.round - sharp) * calm;
  return {
    x: mass.at[0] * apart,
    z: mass.at[1] * apart,
    foot: hangs ? foot * high : root,
    top,
    sides: ovalSides(random, mass.sides ?? wind.sides, radii, (mass.yaw ?? 0) * RADIANS),
    // An oval of rough sides stays within its corners, a little past the longer radius.
    radius: Math.max(...radii) * wind.corner * (1 + Math.max(0, -taper)) + (mass.bloom ?? 0) * wide,
    taper,
    flare: (mass.flare ?? 0) * wide,
    rootLevel: 0,
    leanX: leanX + random.signed(lean),
    leanZ: leanZ + random.signed(lean),
    tiltX: tiltX + random.signed(uneven),
    tiltZ: tiltZ + random.signed(uneven),
    edgeRound: width * (wind.edgeRound + controls.crown * (1 - wind.edgeRound)) * kept,
    crownRound: Math.min(wind.crownRound, width * 0.5) * (0.5 + controls.crown) * kept,
    segments: [],
    cuts: [
      ...(cut === undefined ? [] : [{ nx: cut[0], ny: cut[1], nz: cut[2], reach: cut[3] * wide }]),
      ...(mass.head === undefined ? crownBreaks(random, width * (1 - Math.max(0, taper))) : [])
    ],
    seal: 0,
    gap: 0,
    waist: hangs ? undefined : windWaist(controls, top, width, (mass.head ?? 0) * high),
    core: width * wind.core,
    footRound: hangs ? Math.min(wind.footRound, (top - foot * high) * 0.45, width) * kept : undefined,
    bloom: mass.bloom === undefined ? undefined : mass.bloom * wide,
    crest: controls.fracture * (mass.crest ?? wind.fracture.crest) * high,
    bedded: mass.bedded,
    calm: mass.calm
  };
}

function windHole({ at, yaw = 0, size, flare }: WindHoleSpec, { wide, high, apart }: Stretch): WindHole {
  const turn = yaw * RADIANS;
  return {
    x: at[0] * apart,
    y: at[1] * high,
    z: at[2] * apart,
    alongX: Math.sin(turn),
    alongZ: Math.cos(turn),
    halfWidth: size[0] * wide,
    halfHeight: size[1] * high,
    flare
  };
}

/** Bodies of an authored desert scene. `relief` carves each of them alike, so beds run on from one to the next. */
export function windBodies(
  { masses = [], holes = [], defaults }: FormationSpec,
  controls: FormationControls,
  relief: Relief,
  random: StoneRandom
): FormationBody[] {
  const { wind } = FORMATION_CONFIG.layout;
  const stretch = stretchOf(controls, defaults);
  const chosen = masses.slice(0, Math.max(1, Math.round((masses.length * controls.columns) / defaults.columns)));
  const open = holes.slice(0, Math.round(controls.arches));
  const [soft, sharp] = wind.merge;
  const melt = soft + (sharp - soft) * controls.cleft;
  const broken = wind.fracture.merge + (wind.calm.merge - wind.fracture.merge) * controls.calm * (1 - controls.cleft);
  return [...new Set(chosen.map(({ body = 0 }) => body))].map((body) => ({
    part: 'stack' as const,
    shafts: chosen
      .map((mass, index) => ({ mass, shaft: massShaft(mass, controls, stretch, random.fork(`mass:${index}`)) }))
      .filter(({ mass }) => (mass.body ?? 0) === body)
      .map(({ shaft }) => shaft),
    merge: melt + (broken - melt) * controls.fracture,
    relief,
    cell: wind.cell * Math.max(...chosen.map(({ body: own = 0, coarse = 1 }) => (own === body ? coarse : 1))),
    distant: chosen.some(({ body: own = 0, coarse = 1 }) => own === body && coarse >= wind.distant),
    holes: open.filter((hole) => (hole.body ?? 0) === body).map((hole) => windHole(hole, stretch))
  }));
}
