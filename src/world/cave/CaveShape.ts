import { CAVE_PLAN } from '../../config/caveConfig';
import { fieldNoise } from '../stones/formation/FieldNoise';
import { raise } from '../raise';
import { offWay, planCave, type Arch, type CavePlan } from './CavePlan';

/** Everything that shapes an ice cave. Lengths are in metres. */
export interface CaveControls {
  readonly length: number;
  readonly width: number;
  readonly height: number;
  /** How far the tunnel swings to either side. */
  readonly bend: number;
  /** Side rooms melted out of the walls. */
  readonly chambers: number;
  /** Width of the opening to the outside. */
  readonly mouth: number;
  /** Width of a shaft in the roof. */
  readonly skylight: number;
  /** Mean size and depth of the cups that running air has melted. */
  readonly scallopSize: number;
  readonly scallopDepth: number;
  /** Depth between the sharp hoops that sweep round the vault. */
  readonly ribs: number;
  /** Relief and darkness of the dirty beds near the floor. */
  readonly layers: number;
  readonly icicles: number;
  readonly pillars: number;
  /** Masses of ice that bulge from the walls. */
  readonly bulges: number;
  /** Fallen blocks of ice. */
  readonly blocks: number;
  /** Ice over the vault. */
  readonly roof: number;
  readonly stream: number;
  readonly stones: number;
  readonly spires: number;
  readonly teeth: number;
  /** Steps of ice that climb towards the mouth. */
  readonly steps: number;
  readonly snow: number;
  readonly frozen: number;
  /** Scallops, ledges and ridges of uneven size instead of even cups, 0 to 1. */
  readonly sculpt: number;
  readonly shelf: number;
  /** 1 for walls of broken rock instead of ice. */
  readonly rock: number;
  readonly crystals: number;
  readonly crystalSize: number;
  readonly crystalRoof: number;
  readonly crystalMix: number;
  readonly coat: number;
  readonly beams: number;
  /** Ribs of flowstone on pillars, 0 to 1. */
  readonly pillarRibs: number;
  /** Curtains of flowstone down the walls, 0 to 1, and stone that hangs from the roof with stumps under it. */
  readonly folds: number;
  readonly drips: number;
  /** Broken rock round the roots of great crystals. */
  readonly sockets: number;
  /** Archways across the hollow. */
  readonly arches: number;
  readonly crystalGirth: number;
  /** Width of the way that is kept free, or 0, and lamps along it. */
  readonly route: number;
  readonly lamps: number;
  /** Share of the lamps that are of the second species. */
  readonly lampMix: number;
}

/** Cross-sections from the mouth (0) to the back (1): half width and height, as shares. */
const PROFILE: readonly (readonly [number, number, number])[] = [
  [-0.2, 1.4, 0.95], [0, 0.66, 0.62], [0.07, 0.6, 0.57], [0.15, 0.84, 0.7], [0.3, 0.98, 0.86], [0.42, 0.74, 0.74], [0.45, 0.76, 0.76],
  [0.56, 1.06, 1], [0.78, 1, 0.96], [0.92, 0.7, 0.66], [1, 0.34, 0.36], [1.2, 0.1, 0.1]
];

const smooth = (t: number): number => t * t * (3 - 2 * t);
const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

export function smoothMin(a: number, b: number, reach: number): number {
  const h = Math.max(reach - Math.abs(a - b), 0) / reach;
  return Math.min(a, b) - h * h * reach * 0.25;
}

function hash(x: number, y: number, seed: number): number {
  let value = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ seed;
  value = Math.imul(value ^ (value >>> 13), 1274126177);
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
  return ((value ^ (value >>> 15)) >>> 0) / 4294967296;
}

/** Squared distance to the nearest middle of a cup: parabolas that meet in crisp cusps, steep on one side and gentle on the other. */
export function cups(u: number, v: number, seed: number): number {
  const iu = Math.floor(u);
  const iv = Math.floor(v);
  let least = 9;
  for (let dv = -2; dv <= 1; dv += 1) {
    for (let du = -1; du <= 1; du += 1) {
      const [cu, cv] = [iu + du, iv + dv];
      const x = cu + 0.08 + 0.84 * hash(cu, cv, seed) - u;
      // Every other row is shifted, as cups pack.
      const y = cv + (cu & 1) * 0.5 + 0.12 + 0.76 * hash(cu, cv, seed + 17) - v;
      const wide = 0.75 + 0.6 * hash(cu, cv, seed + 29);
      const lean = x * (x > 0 ? 1.32 : 0.8);
      least = Math.min(least, (lean * lean + y * y) * wide);
    }
  }
  return least;
}

/** The same along one line. */
function hoops(u: number, seed: number): number {
  const at = Math.floor(u);
  let least = 9;
  for (let step = -1; step <= 1; step += 1) {
    const away = at + step + 0.12 + 0.76 * hash(at + step, 3, seed) - u;
    least = Math.min(least, away * away);
  }
  return least;
}

interface Bulb {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly rx: number;
  readonly ry: number;
  readonly rz: number;
}

interface Pillar {
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly middle: number;
  readonly lean: number;
}

const bulbDistance = ({ x, y, z, rx, ry, rz }: Bulb, px: number, py: number, pz: number): number => {
  const [dx, dy, dz] = [px - x, py - y, pz - z];
  const k0 = Math.hypot(dx / rx, dy / ry, dz / rz);
  const k1 = Math.hypot(dx / (rx * rx), dy / (ry * ry), dz / (rz * rz));
  return k1 < 1e-6 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
};

/** Side rooms, by share of the length, side, how far out, height and radii. */
const ROOMS = [
  [0.475, 1, 1.75, 0.26, 1.9, 1.5, 1.8], [0.72, -1, 1.12, 0.3, 1.7, 1.5, 2.1], [0.25, -1, 1.2, 0.3, 1.3, 1.2, 1.7], [0.86, 1, 1.2, 0.3, 1.6, 1.5, 1.8]
] as const;
/** Bulging masses, by share of the length, side, how far out, height and radii. */
const MASSES = [
  [0.645, 1, 0.74, 0.1, 1.35, 1.5, 1.5], [0.4, 1, 0.92, 0.35, 0.6, 2.6, 0.62], [0.5, -1, 1.12, 0.2, 1.3, 1, 2.2], [0.8, -1, 1.05, 0.3, 1.2, 1.4, 1.5]
] as const;
/** The first room and the first two masses of a carved cave stand elsewhere. */
const CARVED_ROOM = [0.455, 1, 1.85, 0.3, 1.9, 1.7, 1.7] as const;
const CARVED_MASSES = [[0.575, 1, 0.68, 0.04, 1.25, 1.05, 1.2], [0.36, 1, 1.12, 0.35, 1.05, 2.4, 1]] as const;
const COLUMNS = [[0.52, -0.32, 0.42], [0.42, 0.28, 0.5], [0.62, 0.42, 0.36], [0.33, -0.2, 0.34], [0.72, -0.5, 0.45], [0.27, 0.3, 0.3]] as const;

/** Spires on the ground and teeth from the vault: share of the length, across, height and foot radius. */
const SPIRES = [[0.58, -0.52, 0.62, 0.42], [0.55, 0.72, 0.36, 0.3], [0.64, 0.8, 0.3, 0.26], [0.45, -0.7, 0.42, 0.34], [0.46, 0.42, 0.24, 0.2], [0.69, -0.8, 0.34, 0.3], [0.38, 0.66, 0.4, 0.3], [0.61, 0.62, 0.2, 0.2]] as const;
const TEETH = [
  [0.52, 0.22, 0.42, 0.5], [0.57, -0.38, 0.34, 0.42], [0.44, 0.5, 0.5, 0.46], [0.6, 0.55, 0.5, 0.6], [0.4, -0.52, 0.42, 0.4],
  [0.49, -0.1, 0.22, 0.34], [0.63, 0.05, 0.2, 0.4], [0.35, 0.3, 0.34, 0.36], [0.66, -0.66, 0.5, 0.5], [0.3, -0.4, 0.3, 0.3]
] as const;
/** Archways: share of the length, middle, half width and height as shares of the hollow, and thickness in metres. */
const ARCHES = [[0.3, 0.1, 0.62, 0.72, 1.5], [0.5, -0.12, 0.72, 0.8, 1.1], [0.13, -0.05, 0.5, 0.6, 1.8], [0.7, 0.08, 0.74, 0.84, 1]] as const;

/** Room for the relief of the walls beside the way. */
const WAY_ROOM = 0.45;
/** Height and depth of a step. */
const STEP_RISE = 0.29;
const STEP_RUN = 0.72;
/** Half width of the steps. */
const STEP_REACH = 1.45;

export interface Cone {
  readonly x: number;
  readonly z: number;
  /** Where it is thickest, and where it ends. */
  readonly foot: number;
  readonly tip: number;
  readonly radius: number;
}

/** Surfaces and spaces of one cave: air is negative for `air`, ice is negative for `ice`. */
export class CaveShape {
  public readonly half: number;
  private readonly rooms: readonly Bulb[];
  /** Ways through the wall into the rooms. */
  private readonly doors: readonly Bulb[];
  private readonly masses: readonly Bulb[];
  private readonly columns: readonly Pillar[];
  private readonly arches: readonly Arch[];
  /** How the cave is laid out along its way, where it has one. */
  public readonly plan?: CavePlan;
  private readonly cones: readonly Cone[];
  /** Free spires on the ground, which are bodies of their own. */
  public readonly spires: readonly Cone[];
  /** z of the lowest step. */
  public readonly stairs: number;
  /** Middle of the shaft in the roof. */
  public readonly shaft: { readonly x: number; readonly z: number; readonly radius: number };

  public constructor(public readonly controls: CaveControls, public readonly seed: number) {
    const { length, width, height, chambers, bulges, pillars, skylight, sculpt, shelf } = controls;
    const carved = sculpt > 0;
    this.half = length / 2;
    this.stairs = -this.half + length * 0.47;
    const jitter = (index: number, salt: number): number => hash(index, salt, seed) - 0.5;
    const bulb = ([t, side, out, up, rx, ry, rz]: readonly number[], index: number, salt: number): Bulb => {
      const z = -this.half + t * length + jitter(index, salt);
      const [half, tall] = this.section(z);
      return { x: this.middle(z) + side * half * out, y: tall * up, z, rx: (rx * width) / 10, ry: (ry * height) / 4.6, rz: (rz * length) / 26 };
    };
    this.rooms = (carved ? [CARVED_ROOM, ...ROOMS.slice(1)] : ROOMS).slice(0, Math.round(chambers)).map((room, index) => bulb(room, index, 5));
    this.doors = this.rooms.map(({ x, y, z, rx }) => {
      const wallAt = this.middle(z) + Math.sign(x - this.middle(z)) * this.section(z)[0];
      return { x: (wallAt + x - Math.sign(x) * rx * 0.6) / 2, y: y + 0.05 * height, z: z - 0.1, rx: Math.abs(x - wallAt) * 0.75 + 0.5, ry: 0.3 * height, rz: 1.15 };
    });
    this.masses = (carved ? [...CARVED_MASSES, ...MASSES.slice(2)] : MASSES).slice(0, Math.round(bulges)).map((mass, index) => bulb(mass, index, 9));
    if (controls.route > 0) {
      this.plan = planCave({
        seed, half: this.half, arches: controls.arches, pillars, route: controls.route,
        middle: (z) => this.middle(z), section: (z) => this.section(z)
      });
    }
    this.columns = this.plan?.pillars.map((pillar, index) => ({ ...pillar, middle: this.section(pillar.z)[1] * 0.45, lean: jitter(index, 24) * 0.16 })) ?? COLUMNS.slice(0, Math.round(pillars)).map(([t, across, radius], index) => {
      const z = -this.half + t * length + jitter(index, 21);
      const [half, tall] = this.section(z);
      return { x: this.middle(z) + across * half + jitter(index, 22) * 0.5, z, radius: radius * (1 + jitter(index, 23) * 0.5), middle: tall * 0.45, lean: jitter(index, 24) * 0.22 };
    });
    this.arches = this.plan?.arches ?? ARCHES.slice(0, Math.round(controls.arches)).map(([t, aside, wide, high, thick], index) => {
      const z = -this.half + t * length + jitter(index, 51) * 1.5;
      const [half, tall] = this.section(z);
      return { x: this.middle(z) + aside * half + jitter(index, 52), z, half: half * wide, tall: tall * high, thick };
    });
    const cone = (hanging: boolean) => ([t, across, tall_, radius]: readonly number[], index: number): Cone => {
      const at = -this.half + t * length + jitter(index, hanging ? 41 : 31);
      const [half, tall] = this.section(at);
      const lift = this.lift(at);
      const roofAt = lift + tall * Math.sqrt(Math.max(0.1, 1 - across * across));
      return {
        x: this.middle(at) + across * half, z: at, radius: (hanging ? radius : radius * 0.95) * (1 + jitter(index, 43) * 0.4),
        foot: hanging ? roofAt + 0.3 : lift - 0.25, tip: hanging ? roofAt - tall * tall_ * (shelf > 0 ? 1.25 : 1) : lift + tall * tall_ * (1 + jitter(index, 44) * 0.3)
      };
    };
    this.spires = SPIRES.slice(0, Math.round(controls.spires)).map(cone(false));
    this.cones = [...TEETH.slice(0, Math.round(controls.teeth)).map(cone(true))];
    const z = -this.half + 0.5 * length;
    this.shaft = { x: this.middle(z) + 0.4, z, radius: skylight / 2 };
  }

  /** Middle and mean radius of the mass that stands freest. */
  public get boulder(): readonly [number, number, number, number] {
    const [mass] = this.masses;
    return mass === undefined ? [0, -99, 0, 1] : [mass.x, mass.y, mass.z, (mass.rx + mass.ry + mass.rz) / 3];
  }

  /** Line that the tunnel follows. */
  public middle(z: number): number {
    const t = z / this.half;
    return this.controls.bend * (Math.sin(t * 2.3 + 0.35) - 0.34);
  }

  /** Height of the ground's own level: it climbs with the steps. */
  public lift(z: number): number {
    const { steps } = this.controls;
    return steps === 0 ? 0 : clamp01((this.stairs - z) / (STEP_RUN * steps)) * steps * STEP_RISE;
  }

  /** Place on the steps: how many are below, how far over the tread, and the height of its top. */
  private tread(x: number, z: number): readonly [number, number, number] {
    const { steps } = this.controls;
    const run = (this.stairs - z) / STEP_RUN + (fieldNoise(x * 0.8, 2, z * 0.3, this.seed + 95) - 0.5) * 0.5;
    const at = Math.floor(run);
    const over = run - at;
    // A worn step rises in a soft curve, is hollow in the middle and falls away to the sides.
    const rise = Math.min(steps, Math.max(0, at + smooth(clamp01(over / 0.36)))) * STEP_RISE;
    const aside = Math.abs(x - this.middle(z));
    const worn = 0.05 * smooth(clamp01(1 - aside / 0.9)) + 0.05 * (fieldNoise(x * 1.7, at, z * 1.7, this.seed + 96) - 0.5);
    return [run, over, rise + 0.05 - worn - smooth(clamp01((aside - STEP_REACH + 0.35) / 0.8)) * 0.45];
  }

  /** Tops of the steps, where there are any. */
  private step(x: number, y: number, z: number): number {
    const { steps } = this.controls;
    if (steps === 0) {
      return 9;
    }
    const [run, , top] = this.tread(x, z);
    return run < -1 || run > steps + 1 ? 9 : Math.max((y - top) * 0.75, Math.abs(x - this.middle(z)) - STEP_REACH - 0.6, run - steps - 0.4);
  }

  /** Snow on the steps, just above 0 to 1: it gathers in the corners and at the sides; 0 away from them. */
  public snowOnSteps(x: number, y: number, z: number): number {
    const { steps, snow } = this.controls;
    if (steps === 0 || snow === 0) {
      return 0;
    }
    const [run, over, top] = this.tread(x, z);
    if (run < -0.3 || run > steps + 0.3 || Math.abs(y - top) > 0.2) {
      return 0;
    }
    const corner = smooth(clamp01((over - 0.5) / 0.4)) + smooth(clamp01((0.12 - over) / 0.12)) * 0.9;
    const aside = smooth(clamp01((Math.abs(x - this.middle(z)) - 0.45 - 0.9 * hash(Math.floor(run), x < this.middle(z) ? 71 : 72, this.seed) - (fieldNoise(x * 2.5, y * 2, z * 2.5, this.seed + 104) - 0.5) * 0.5) / 0.7));
    return Math.min(0.98, 0.02 + snow * (0.95 * Math.min(1, corner) + aside));
  }

  /** Half width and height of the vault. */
  public section(z: number): readonly [number, number] {
    const { length, width, height, mouth: wanted, sculpt } = this.controls;
    // A cave without a mouth ends in a wall, as wide as the rest.
    const mouth = wanted > 0 ? wanted : width * 0.8;
    const t = (z + this.half) / length;
    let at = 0;
    while (at < PROFILE.length - 2 && t > PROFILE[at + 1][0]) {
      at += 1;
    }
    const [from, to] = [PROFILE[at], PROFILE[at + 1]];
    const share = smooth(clamp01((t - from[0]) / (to[0] - from[0])));
    // The mouth has its own width, which fades into the tunnel.
    const open = 1 + ((mouth / (width * 0.6)) - 1) * (1 - smooth(clamp01((t - 0.05) / 0.3)));
    return [
      ((from[1] + (to[1] - from[1]) * share) * width * open) / 2,
      (from[2] + (to[2] - from[2]) * share) * height * (sculpt > 0 ? 0.35 + 0.65 * Math.min(1, open) - 0.3 * Math.max(0, open - 1) : 0.35 + 0.65 * open)
    ];
  }

  /** Outside of the glacier. */
  public outer(x: number, y: number, z: number): number {
    const { width, height, roof } = this.controls;
    const swell = fieldNoise(x * 0.16 + 9, 0.5, z * 0.16, this.seed + 71);
    const crevasse = Math.abs(fieldNoise(x * 0.12 + 3, 1.5, z * 0.3 + x * 0.1, this.seed + 73) - 0.5);
    // Thinner to the right, where more daylight comes through.
    const slant = Math.max(-1, Math.min(1, (x - this.middle(z)) / (width / 2)));
    const over = height + Math.max(0.3 * roof, roof * (0.3 + 1.6 * swell - 0.62 * slant) - Math.max(0, 0.05 - crevasse) * 14 * roof);
    // Little ice is left over the rooms, which fill with daylight.
    const top = this.rooms.reduce((least, room) => {
      const away = Math.hypot((x - room.x) / room.rx, (z - room.z) / room.rz);
      return away > 2 ? least : Math.min(least, room.y + room.ry + 0.55 + Math.max(0, away - 0.75) ** 2 * 5);
    }, over);
    const side = Math.abs(x - this.middle(z)) - width / 2 - roof * 1.3;
    const front = -this.half - z + y * 0.16 - swell * 0.7;
    return Math.max((y - top) * 0.92, side, front, z - this.half - roof);
  }

  /** The hollow without its relief. */
  public hollow(x: number, y: number, z: number): number {
    const [half, tall] = this.section(z);
    const dx = x - this.middle(z);
    const base = tall * 0.24;
    const dy = y - this.lift(z) - base;
    const up = dy > 0 ? tall - base : tall * 1.15;
    const k0 = Math.hypot(dx / half, dy / up);
    const k1 = Math.hypot(dx / (half * half), dy / (up * up));
    let air = k1 < 1e-6 ? -Math.min(half, up) : (k0 * (k0 - 1)) / k1;
    for (const room of this.rooms) {
      air = smoothMin(air, bulbDistance(room, x, y, z), 0.5);
    }
    const [lit] = this.controls.rock > 0 ? [] : this.rooms;
    if (lit !== undefined) {
      // The first room has fallen in at the top.
      air = smoothMin(air, Math.max(Math.hypot(x - lit.x + 0.2, (z - lit.z) * 0.8) - lit.rx * 0.5 - (y - lit.y) * 0.08, lit.y + 0.4 - y), 0.5);
    }
    for (const door of this.doors) {
      air = smoothMin(air, bulbDistance(door, x, y, z), 0.35);
    }
    if (this.shaft.radius > 0) {
      const wander = (fieldNoise(x * 0.5, y * 0.6, z * 0.5, this.seed + 81) - 0.5) * 0.9;
      const pipe = Math.hypot(x - this.shaft.x - y * 0.12, (z - this.shaft.z) * 0.72) - this.shaft.radius * (0.8 + Math.max(0, y - tall) * 0.06) + wander * 0.6;
      air = smoothMin(air, Math.max(pipe, tall * 0.55 - y), 1.1);
    }
    for (const mass of this.masses) {
      // Broad hollows and planes keep a carved mass from being round.
      const worn = this.controls.sculpt === 0 ? 0 : (fieldNoise(x * 0.75, y * 0.6, z * 0.75, this.seed + 97) - 0.5) * 1.3 + (fieldNoise(x * 1.7, y * 1.3, z * 1.7, this.seed + 98) - 0.5) * 0.35;
      let body = bulbDistance(mass, x, y, z) + worn;
      // Slabs have broken off a carved mass and left tilted faces.
      for (let cut = 0; this.controls.sculpt > 0 && cut < 5; cut += 1) {
        const turn = hash(cut, 61, this.seed) * Math.PI * 2;
        const up = 0.15 + 0.6 * hash(cut, 62, this.seed);
        const ring = Math.sqrt(1 - up * up);
        const far = Math.min(mass.rx, mass.ry, mass.rz) * (0.84 + 0.35 * hash(cut, 63, this.seed));
        body = Math.max(body, (x - mass.x) * Math.cos(turn) * ring + (y - mass.y) * up + (z - mass.z) * Math.sin(turn) * ring - far);
      }
      air = -smoothMin(-air, body, this.controls.sculpt > 0 ? 0.35 : 0.7);
    }
    for (const { x: px, z: pz, foot, tip, radius } of this.cones) {
      const share = (y - foot) / (tip - foot);
      if (share < 1.2 && Math.abs(x - px) < 2.5 && Math.abs(z - pz) < 2.5) {
        const bumps = (fieldNoise(px * 3 + 1, y * 2.2, pz, this.seed + 92) - 0.5) * 0.3 + (fieldNoise(x * 1.7, y * 1.9, z * 1.7, this.seed + 93) - 0.5) * 0.22;
        const along = clamp01(share);
        const wide = radius * (raise(1 - along, 0.72) * (1 + 1.5 * Math.exp(-along * 5)) + 0.05);
        // Water has run down it in flutes, deeper on one side.
        const turn = Math.atan2(z - pz, x - px) + (fieldNoise(px * 2, y * 0.8, pz, this.seed + 99) - 0.5) * 2;
        const fluted = 0.2 * raise(Math.abs(Math.sin(turn * 2.5 + px * 3)), 0.7) + 0.1 * Math.abs(Math.sin(turn * 5.5 + pz * 2));
        const bent = (fieldNoise(px, y * 0.7, pz + 4, this.seed + 94) - 0.5) * 0.3 * share;
        const cone = Math.max(Math.hypot(x - px - bent, z - pz) - wide * (0.86 + bumps + fluted), (share - 1) * Math.abs(tip - foot));
        air = -smoothMin(-air, cone * 0.8, 0.28 + 0.5 * Math.max(0, 1 - along * 2.2));
      }
    }
    for (const arch of this.arches) {
      air = -smoothMin(-air, this.webOf(arch, x, y, z), 0.9);
    }
    air = -smoothMin(-air, this.step(x, y, z), 0.12);
    if (this.controls.shelf > 0 && y < 1.6) {
      // Ice has grown out from the walls over the water, wide in some places and gone in others.
      const side = dx < 0 ? 0 : 7;
      const wide = this.controls.shelf * (2.1 * fieldNoise(side, 1.5, z * 0.42, this.seed + 101) - 0.35 + 0.35 * fieldNoise(side, 5.5, z * 1.6, this.seed + 102));
      const top = 0.2 + 0.3 * fieldNoise(x * 0.8, side, z * 0.7, this.seed + 103) + 0.35 * clamp01((Math.abs(dx) - half + wide) / 1.6);
      air = -smoothMin(-air, Math.max((y - top) * 0.8, half - wide - Math.abs(dx) + Math.max(0, y) * 0.5), 0.3);
    }
    const { rock, pillarRibs } = this.controls;
    for (const { x: px, z: pz, radius, middle, lean } of this.columns) {
      const away = (y - middle) / Math.max(middle, 0.5);
      // Pillars of rock have grown from drips: fluted, and spread out at foot and head.
      const flutes = rock > 0 ? 0.13 * Math.abs(Math.sin(Math.atan2(z - pz, x - px) * 3.5 + fieldNoise(px, y * 0.5, pz, this.seed + 115) * 5)) + 0.5 * raise(Math.abs(away), 5) + pillarRibs * this.flowstone(x - px, y, z - pz) : 0;
      const wide = radius * (0.72 + 0.6 * away * away + flutes);
      const bent = (fieldNoise(px + 5, y * 0.6, pz, this.seed + 91) - 0.5) * 0.5;
      air = -smoothMin(-air, Math.hypot(x - px - lean * (y - middle) - bent, z - pz) - wide, 0.55);
    }
    // The tunnel is choked at its back.
    let shut = -smoothMin(-air, this.half - 0.6 - z, 0.8);
    shut = this.controls.mouth > 0 ? shut : -smoothMin(-shut, z + this.half - 1.4, 0.8);
    // Nothing stands in the way.
    return this.plan === undefined ? shut : smoothMin(shut, offWay(this.plan, x, y - this.lift(z), z) - WAY_ROOM, 0.5);
  }

  /** Distance to the rock round an archway: negative inside it. */
  private webOf({ x: ax, z: az, half, tall, thick }: Arch, x: number, y: number, z: number): number {
    const bow = (fieldNoise(x * 0.24, y * 0.24, az, this.seed + 121) - 0.5) * 3.2;
    const across = Math.abs(z - az - bow) - thick * (0.55 + 0.45 * fieldNoise(x * 0.5, y * 0.5, az + 3, this.seed + 122));
    if (across > 2) {
      return across;
    }
    // The way through leans and is wider at its foot than a round arch.
    const ragged = (fieldNoise(x * 0.7, y * 0.7, z * 0.5, this.seed + 123) - 0.5) * 0.9;
    const up = Math.max(0, y - this.lift(z) - tall * 0.35) / (tall * 0.65);
    const beside = (x - ax - y * 0.08) / half;
    const open = (Math.hypot(beside, up) - 1) * Math.min(half, tall) * 0.8 + ragged;
    return Math.max(across, -open);
  }

  /** Place on the wall: along the flow, and round the vault from the floor on the right. */
  public wall(x: number, y: number, z: number): readonly [number, number] {
    const [half, tall] = this.section(z);
    const angle = Math.atan2((y - tall * 0.2) * (half / tall), x - this.middle(z));
    const sway = fieldNoise(x * 0.35, y * 0.35, z * 0.35, this.seed + 31) - 0.5;
    const away = Math.hypot(x - this.middle(z), y);
    return [z - y * 0.3 + away * 0.6 + sway * 1.7, angle * (half + tall) * 0.52 + sway * 0.8];
  }

  /** What drips have added to a pillar, as a share of its radius: lobes with sharp folds between, laid down in curtains. */
  private flowstone(x: number, y: number, z: number): number {
    const turn = Math.atan2(z, x) + (fieldNoise(1.5, y * 0.55, 4.5, this.seed + 117) - 0.5) * 1.2;
    const lobes = raise(Math.abs(Math.sin(turn * 2.5)), 0.6) * 0.42;
    const curtain = y / 0.95 + fieldNoise(x * 1.4, 2.5, z * 1.4, this.seed + 118) * 1.8;
    const hem = 1 - (curtain - Math.floor(curtain));
    return lobes + 0.3 * hem * hem - 0.24;
  }

  /** 1 on a pillar, 0 a little beside it. */
  public onPillar(x: number, y: number, z: number): number {
    const near = this.columns.reduce((least, { x: px, z: pz, radius, middle, lean }) => {
      const away = (y - middle) / Math.max(middle, 0.5);
      return Math.min(least, Math.hypot(x - px - lean * (y - middle), z - pz) - radius * (1 + 0.7 * away * away));
    }, Infinity);
    return 1 - smooth(clamp01(near / 0.5 + 0.2));
  }

  /** 1 on masses that stand in the stream of air, which wears them smooth. */
  private stillness(x: number, y: number, z: number): number {
    let near = 1;
    for (const mass of this.masses) {
      near = Math.min(near, bulbDistance(mass, x, y, z));
    }
    for (const { x: px, z: pz, radius } of this.columns) {
      near = Math.min(near, Math.hypot(x - px, z - pz) - radius * 1.2);
    }
    for (const { x: px, z: pz, foot, tip, radius } of this.cones) {
      near = Math.min(near, Math.max(Math.hypot(x - px, z - pz) - radius, (y - Math.max(foot, tip)) * 0.5, (Math.min(foot, tip) - y) * 0.5));
    }
    near = Math.min(near, this.step(x, y, z));
    return 1 - smooth(clamp01(near / 0.6));
  }

  /** Carved walls: ledges of uneven width with one steep side, scallops of many sizes on them, and calm stretches. */
  private carving(x: number, y: number, z: number): number {
    const { seed, controls: { scallopSize, scallopDepth, ribs, layers } } = this;
    const [s, a] = this.wall(x, y, z);
    const warp = (fieldNoise(s * 0.28, a * 0.3, 8.5, seed + 15) - 0.5) * 2.6 + (fieldNoise(s * 0.9, a * 0.8, 3.5, seed + 17) - 0.5) * 0.7;
    const u = (s - a * 0.22 + warp) / 0.85;
    let least = 9;
    for (let at = Math.floor(u) - 3; at <= Math.floor(u) + 3; at += 1) {
      if (hash(at, 11, seed) > 0.42) {
        const off = at + 0.1 + 0.8 * hash(at, 12, seed) - u;
        least = Math.min(least, (off * (off > 0 ? 1.7 : 0.72)) ** 2);
      }
    }
    const run = smooth(clamp01((fieldNoise(s * 0.3 + 3, a * 0.42, 6.5, seed + 14) - (x < this.middle(z) ? 0.3 : 0.42)) * 3.6));
    const ledge = (0.5 - Math.min(1.6, least)) * run * ribs * 1.7;
    const broad = cups((s + a * 0.35) / 2.9, (a - s * 0.45) / 3.5, seed + 1);
    const small = cups((s + a * 0.3) / (scallopSize * 0.5), (a - s * 0.2) / (scallopSize * 1.05), seed + 2);
    const large = cups((s - a * 0.2) / (scallopSize * 1.25), (a + s * 0.3) / (scallopSize * 2.7), seed + 12);
    const size = smooth(clamp01((fieldNoise(s * 0.36 + 7, a * 0.36, 4.5, seed + 13) - 0.42) * 5));
    const lively = 0.25 + 0.95 * smooth(clamp01((fieldNoise(s * 0.24 + 1, a * 0.26, 2.5, seed + 21) - 0.33) * 3.5));
    const scallop = ((0.3 - small) * 0.8 * (1 - size) + (0.42 - large) * 1.9 * size) * scallopDepth * lively;
    let back = (0.32 - broad) * scallopDepth * 2 + ledge + scallop;
    const still = this.stillness(x, y, z);
    back *= 1 - 0.55 * still;
    const low = smooth(clamp01(1.5 - y + this.lift(z)));
    if (layers > 0 && low > 0) {
      const bed = (y + (fieldNoise(x * 0.3, y * 0.4, z * 0.3, seed + 6) - 0.5) * 0.5) / 0.19;
      const at = Math.floor(bed);
      const lens = smooth(clamp01((fieldNoise(z * 0.45, at * 0.7, x * 0.3, seed + 19) - 0.42) * 5));
      back -= low * lens * Math.min(1.35, layers) * ((hash(at, 7, seed) - 0.45) * 0.3 * Math.min(1, Math.min(bed - at, 1 - bed + at) * 5) - 0.02);
    }
    // Meltwater eats a notch along the foot.
    const foot = clamp01(1 - Math.abs(y - this.lift(z) - 0.14) / 0.32);
    return back + smooth(foot) * (0.12 + 0.3 * fieldNoise(z * 0.7, 1.5, x * 0.4, seed + 20)) * (1 - 0.6 * still);
  }

  /** How far the wall is melted back, in metres; negative where it stands proud. */
  public relief(x: number, y: number, z: number): number {
    return this.walls(x, y, z) + this.ends(x, y, z);
  }

  /** Scallops on walls that stand across the tunnel, where those along it run out into flat patches. */
  private ends(x: number, y: number, z: number): number {
    const { sculpt, shelf, scallopSize, scallopDepth } = this.controls;
    if (sculpt === 0 && shelf === 0) {
      return 0;
    }
    const across = smooth(clamp01((Math.abs(this.hollow(x, y, z + 0.25) - this.hollow(x, y, z - 0.25)) / 0.5 - 0.55) * 2.6)) * (1 - this.stillness(x, y, z));
    if (across === 0) {
      return 0;
    }
    const [u, v] = [x + fieldNoise(x, y * 0.7, 3, this.seed + 105) * 0.8, y + x * 0.35];
    return across * scallopDepth * ((0.36 - cups(u / (scallopSize * 1.2), v / (scallopSize * 1.5), this.seed + 41)) * 1.7 + (0.36 - cups(u / (scallopSize * 0.55), v / (scallopSize * 0.8), this.seed + 42)) * 0.6);
  }

  /** Share of a place on the wall that flowstone covers: it comes down in broad curtains with broken rock between them. */
  public folded(x: number, y: number, z: number): number {
    const { folds } = this.controls;
    const { period, cover } = CAVE_PLAN.folds;
    return folds === 0 ? 0 : folds * smooth(clamp01((fieldNoise(x / period, y / (period * 2.2), z / period, this.seed + 131) - 1 + cover) * 5));
  }

  /** How far a curtain stands out: rounded folds with sharp valleys, finer ones on them, each tier widest at its hem. */
  private curtain(x: number, y: number, z: number): number {
    const { width, depth, tier, hem, round, fine, broad } = CAVE_PLAN.folds;
    const { seed } = this;
    const sway = (fieldNoise(x * 0.3, y * 0.42, z * 0.3, seed + 133) - 0.5) * 1.1;
    const [u, v] = [x / width + sway, z / width - sway * 0.6];
    const fold = 0.3 - Math.min(0.9, cups(u, v, seed + 134));
    const small = 0.3 - Math.min(0.9, cups(u * fine, v * fine, seed + 135));
    const fall = y / tier + fieldNoise(x * 0.45, 3.5, z * 0.45, seed + 136) * 2.2;
    const part = fall - Math.floor(fall);
    // The hem rolls under, as an edge on its own would be thinner than any mesh.
    const skirt = part > 1 - round ? smooth((part - 1 + round) / round) : raise(1 - part / (1 - round), 2);
    const mass = 0.32 - Math.min(0.9, cups(x / broad.width + sway * 0.5, z / broad.width - sway * 0.3, seed + 137));
    return depth * (fold * 2 + small * 0.55 + hem * skirt - 0.1) + broad.depth * mass * 2;
  }

  /** Broken rock: slanting beds with overhanging lips, blocks parted by joints, and a rough face. */
  private rubbly(x: number, y: number, z: number): number {
    const { seed, controls: { scallopDepth } } = this;
    const warp = (fieldNoise(x * 0.22, y * 0.22, z * 0.22, seed + 111) - 0.5) * 2.4;
    const bed = (y + x * 0.22 + z * 0.13 + warp) / 0.72;
    const at = Math.floor(bed);
    const lip = bed - at;
    const joint = Math.floor(z * 0.62 + x * 0.3 + warp * 0.6 + hash(at, 4, seed) * 3);
    const beds = (hash(at, joint, seed + 7) - 0.5) * 0.85 + (lip - 0.5) * 0.5;
    const crag = Math.abs(fieldNoise(x * 0.8, y * 0.8, z * 0.8, seed + 112) - 0.5) * 2.4 - 0.4;
    const grain = (fieldNoise(x * 2.7, y * 2.7, z * 2.7, seed + 113) - 0.5) * 0.45 + (fieldNoise(x * 6.1, y * 6.1, z * 6.1, seed + 114) - 0.5) * 0.18;
    return (beds + crag + grain) * scallopDepth * 1.5 * (1 - 0.8 * this.stillness(x, y, z));
  }

  private walls(x: number, y: number, z: number): number {
    if (this.controls.rock > 0) {
      const folded = this.folded(x, y, z);
      return folded === 0 ? this.rubbly(x, y, z) : this.rubbly(x, y, z) * (1 - 0.85 * folded) - this.curtain(x, y, z) * folded;
    }
    if (this.controls.sculpt > 0) {
      return this.carving(x, y, z);
    }
    const { scallopSize, scallopDepth, ribs, layers } = this.controls;
    const [s, a] = this.wall(x, y, z);
    const { seed } = this;
    // The broadest hollows sweep across the vault at an angle.
    const broad = cups((s + a * 0.35) / 2.9, (a - s * 0.45) / 3.5, seed + 1);
    // Large cups in some stretches and small ones in others.
    const small = cups((s + a * 0.2) / (scallopSize * 0.8), a / scallopSize, seed + 2);
    const large = cups((s - a * 0.1) / (scallopSize * 1.7), (a + s * 0.2) / (scallopSize * 2), seed + 12) * 1.25;
    const size = smooth(clamp01((fieldNoise(s * 0.42 + 7, a * 0.42, 4.5, seed + 13) - 0.4) * 5));
    const cup = small + (large - small) * size;
    const patch = fieldNoise(s * 0.33, a * 0.3, 2.5, seed + 5);
    // A few long ribs, each sweeping round the vault at its own slant and dying out.
    const hoop = hoops((s - a * 0.24 + Math.sin(a * 0.5 + seed) * 0.7) / 3.4, seed + 4);
    const rib = Math.max(0, hoop - 0.05) * 5;
    const swept = smooth(clamp01((patch - 0.35) * 3));
    // Strong beds reach high up the walls.
    const reach = Math.max(1, layers * 1.6 - 1.4);
    const low = smooth(clamp01((1.5 * reach - y + this.lift(z)) / reach));
    const still = this.stillness(x, y, z);
    // Masses beside a shelf of ice keep more of their cups.
    let back = (1 - (this.controls.shelf > 0 ? 0.25 : 0.8) * still) * (
      (0.32 - broad) * scallopDepth * 2.2 +
      (0.36 - cup) * scallopDepth * (1.5 - 0.4 * swept) +
      (0.25 - Math.min(1.4, rib * rib)) * ribs * swept * (1 - low * 0.6));
    if (layers > 0 && low > 0) {
      const bed = (y + (fieldNoise(x * 0.3, y * 0.4, z * 0.3, seed + 6) - 0.5) * 0.5) / 0.19;
      const at = Math.floor(bed);
      const part = bed - at;
      const hard = hash(at, 7, seed) - 0.45;
      const edge = Math.min(part, 1 - part) * 2;
      // Under snow the beds end here and there, or it would lie on them in straight shelves.
      const lens = this.controls.snow > 0 ? smooth(clamp01((fieldNoise(z * 0.5, at * 0.8, x * 0.4, seed + 19) - 0.6) * 7)) : 1;
      back -= low * lens * (1 - 0.8 * still) * Math.min(1.35, layers) * (hard * 0.3 * Math.min(1, edge * 2.5) - 0.02);
    }
    return back;
  }

  /** Signed distance to the ice, relief included. */
  public ice(x: number, y: number, z: number): number {
    const outer = this.outer(x, y, z);
    const air = this.hollow(x, y, z);
    if (outer > 1 || air > 1.6 || air < -1.6) {
      return Math.max(outer, -air);
    }
    return Math.max(outer, (this.relief(x, y, z) - air) * 0.86);
  }

  /** The same without relief, for coarse questions. */
  public plain(x: number, y: number, z: number): number {
    return Math.max(this.outer(x, y, z), -this.hollow(x, y, z));
  }
}
