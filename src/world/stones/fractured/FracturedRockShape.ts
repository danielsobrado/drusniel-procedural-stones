import {
  FRACTURED_ROCK_CONFIG,
  type CleavagePlane,
  type FracturedRockId,
  type FracturedRockSpec
} from '../../../config/fracturedRockConfig';
import { StoneRandom } from '../StoneRandom';

const TWO_PI = Math.PI * 2;
const EXTRA_PLANE_ELEVATION = [0.1, 0.6] as const;
const EXTRA_PLANE_DISTANCE = [0.8, 0.9] as const;
const EXTRA_CRACK_WIDTH = 0.055;
const EXTRA_CRACK_DEPTH = 0.085;
const CHIP_COUNT_WEIGHT = 0.25;
const MINIMUM_PLANE_DISTANCE = 0.45;

/** Authoring controls layered over an authored rock; the defaults leave it untouched. */
export interface FracturedRockControls {
  readonly heightScale: number;
  readonly depthScale: number;
  readonly taperScale: number;
  readonly topScale: number;
  readonly topTiltScale: number;
  readonly leanScale: number;
  readonly embedScale: number;
  readonly extraPlanes: number;
  readonly planeDepthScale: number;
  readonly extraChips: number;
  readonly chipDepthScale: number;
  readonly crackChance: number;
  readonly crackDepthScale: number;
  readonly reliefScale: number;
  readonly edgeWearScale: number;
  readonly strataFrequencyScale: number;
  readonly strataDepthScale: number;
  readonly softnessScale: number;
  readonly footScale: number;
  /** Edge subdivisions; undefined keeps the near level of detail. */
  readonly detail?: number;
}

export const NEUTRAL_FRACTURED_ROCK_CONTROLS: FracturedRockControls = {
  heightScale: 1,
  depthScale: 1,
  taperScale: 1,
  topScale: 1,
  topTiltScale: 1,
  leanScale: 1,
  embedScale: 1,
  extraPlanes: 0,
  planeDepthScale: 1,
  extraChips: 0,
  chipDepthScale: 1,
  crackChance: 0,
  crackDepthScale: 1,
  reliefScale: 1,
  edgeWearScale: 1,
  strataFrequencyScale: 1,
  strataDepthScale: 1,
  softnessScale: 1,
  footScale: 1
};

/** Move an authored rock to a seeded sibling. Seed 0 returns the authored form. */
export function varyFracturedRock(id: FracturedRockId, seed: number): FracturedRockSpec {
  const spec = FRACTURED_ROCK_CONFIG.rocks[id];
  if (seed === 0) {
    return spec;
  }
  const { variation } = FRACTURED_ROCK_CONFIG;
  const random = StoneRandom.fromSeed(seed).fork(id);
  const planes = random.fork('planes');
  const cracks = random.fork('cracks');
  const mass = random.fork('mass');
  return {
    ...spec,
    seed: spec.seed + random.fork('noise').integer(1, 9973),
    size: [
      spec.size[0] * (1 + mass.signed(variation.size)),
      spec.size[1] * (1 + mass.signed(variation.size)),
      spec.size[2] * (1 + mass.signed(variation.size))
    ],
    lobeShift: [
      spec.lobeShift[0] + mass.signed(variation.lobe),
      spec.lobeShift[1] + mass.signed(variation.lobe),
      spec.lobeShift[2] + mass.signed(variation.lobe)
    ],
    strataTilt: [
      spec.strataTilt[0] + mass.signed(variation.strataTilt),
      spec.strataTilt[1] + mass.signed(variation.strataTilt)
    ],
    planes: spec.planes.map((plane) => [
      plane[0] + planes.signed(variation.planeNormal),
      plane[1] + planes.signed(variation.planeNormal),
      plane[2] + planes.signed(variation.planeNormal),
      plane[3] + planes.signed(variation.planeDistance)
    ]),
    cracks: spec.cracks.map((crack) => [
      crack[0],
      crack[1],
      crack[2],
      crack[3] + cracks.signed(variation.crackOffset),
      crack[4],
      crack[5]
    ])
  };
}

function extraPlane(random: StoneRandom): CleavagePlane {
  const elevation = random.range(...EXTRA_PLANE_ELEVATION);
  const azimuth = random.range(0, TWO_PI);
  const horizontal = Math.sqrt(1 - elevation * elevation);
  return [
    Math.cos(azimuth) * horizontal,
    elevation,
    Math.sin(azimuth) * horizontal,
    random.range(...EXTRA_PLANE_DISTANCE)
  ];
}

/** Resolve the controls that act on the authored numbers rather than on the mesh. */
export function applyFracturedRockControls(
  spec: FracturedRockSpec,
  controls: FracturedRockControls,
  seed: number
): FracturedRockSpec {
  const random = StoneRandom.fromSeed(seed).fork('fractured-controls');
  const planeCount = Math.max(0, spec.planes.length + controls.extraPlanes);
  const planes = [
    ...spec.planes,
    ...Array.from({ length: Math.max(0, controls.extraPlanes) }, (_, index) =>
      extraPlane(random.fork(`plane:${index}`))
    )
  ].slice(0, planeCount);

  const crackRandom = random.fork('crack');
  const cracks = [...spec.cracks];
  if (crackRandom.chance(controls.crackChance)) {
    const [x, y, z] = extraPlane(crackRandom);
    const { crackOffset } = FRACTURED_ROCK_CONFIG.variation;
    cracks.push([
      x, y, z, crackRandom.signed(crackOffset), EXTRA_CRACK_WIDTH, EXTRA_CRACK_DEPTH
    ]);
  }

  return {
    ...spec,
    size: [
      spec.size[0],
      spec.size[1] * controls.heightScale,
      spec.size[2] * controls.depthScale
    ],
    shatter: spec.shatter * controls.reliefScale,
    strataFreq: spec.strataFreq * controls.strataFrequencyScale,
    ...(spec.sheets && {
      sheets: {
        ...spec.sheets,
        thickness: spec.sheets.thickness / controls.strataFrequencyScale,
        width: spec.sheets.width * controls.softnessScale,
        depth: spec.sheets.depth * controls.strataDepthScale,
        shift: spec.sheets.shift * controls.strataDepthScale
      }
    }),
    strataDepth: spec.strataDepth * controls.reliefScale * controls.strataDepthScale,
    cleaveSmooth: spec.cleaveSmooth * controls.softnessScale,
    baseFlare: spec.baseFlare * controls.footScale,
    strataTilt: [
      spec.strataTilt[0] * controls.topTiltScale,
      spec.strataTilt[1] * controls.topTiltScale
    ],
    chipDepth:
      spec.chipDepth *
      controls.chipDepthScale *
      Math.max(0, 1 + controls.extraChips * CHIP_COUNT_WEIGHT),
    planes: planes.map(([x, y, z, distance]) => [
      x, y, z, Math.max(MINIMUM_PLANE_DISTANCE, 1 - (1 - distance) * controls.planeDepthScale)
    ]),
    cracks: cracks.map(([x, y, z, offset, width, depth]) => [
      x, y, z, offset, width, depth * controls.crackDepthScale
    ])
  };
}
