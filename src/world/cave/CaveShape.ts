import { fieldNoise } from '../stones/formation/FieldNoise';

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
}

/** Cross-sections from the mouth (0) to the back (1): half width and height, as shares. */
const PROFILE: readonly (readonly [number, number, number])[] = [
  [-0.2, 1.4, 0.95], [0, 0.66, 0.56], [0.07, 0.6, 0.52], [0.15, 0.84, 0.7], [0.3, 0.98, 0.86], [0.42, 0.74, 0.74], [0.45, 0.76, 0.76],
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

/** The same in space, for hollows on faces of any bearing; `w` runs with the air. */
function hollows(u: number, v: number, w: number, seed: number): number {
  const iu = Math.floor(u);
  const iv = Math.floor(v);
  const iw = Math.floor(w);
  let least = 9;
  for (let dw = -1; dw <= 1; dw += 1) {
    for (let dv = -1; dv <= 1; dv += 1) {
      for (let du = -1; du <= 1; du += 1) {
        const [cu, cv, cw] = [iu + du, iv + dv, iw + dw];
        let mixed = Math.imul(cu, 374761393) ^ Math.imul(cv, 1103515245) ^ Math.imul(cw, 668265263) ^ seed;
        mixed = Math.imul(mixed ^ (mixed >>> 13), 1274126177);
        mixed ^= mixed >>> 16;
        const x = cu + 0.1 + ((mixed & 1023) / 1023) * 0.8 - u;
        const y = cv + 0.1 + (((mixed >>> 10) & 1023) / 1023) * 0.8 - v;
        const z = cw + 0.1 + (((mixed >>> 20) & 1023) / 1023) * 0.8 - w;
        const lean = z * (z > 0 ? 1.3 : 0.82);
        least = Math.min(least, x * x + y * y + lean * lean);
      }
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
  [0.41, 1, 1.35, 0.26, 1.9, 1.5, 1.35], [0.72, -1, 1.12, 0.3, 1.7, 1.5, 2.1], [0.25, -1, 1.2, 0.3, 1.3, 1.2, 1.7], [0.86, 1, 1.2, 0.3, 1.6, 1.5, 1.8]
] as const;
/** Bulging masses, by share of the length, side, how far out, height and radii. */
const MASSES = [
  [0.645, 1, 0.74, 0.1, 1.35, 1.5, 1.5], [0.5, 1, 0.86, 0.35, 0.6, 2.6, 0.62], [0.5, -1, 1.12, 0.2, 1.3, 1, 2.2], [0.8, -1, 1.05, 0.3, 1.2, 1.4, 1.5]
] as const;
const COLUMNS = [[0.52, -0.32, 0.42], [0.42, 0.28, 0.5], [0.62, 0.42, 0.36], [0.33, -0.2, 0.34], [0.72, -0.5, 0.45], [0.27, 0.3, 0.3]] as const;

/** Surfaces and spaces of one cave: air is negative for `air`, ice is negative for `ice`. */
export class CaveShape {
  public readonly half: number;
  private readonly rooms: readonly Bulb[];
  private readonly masses: readonly Bulb[];
  private readonly columns: readonly Pillar[];
  /** Middle of the shaft in the roof. */
  public readonly shaft: { readonly x: number; readonly z: number; readonly radius: number };

  public constructor(public readonly controls: CaveControls, public readonly seed: number) {
    const { length, width, height, chambers, bulges, pillars, skylight } = controls;
    this.half = length / 2;
    const jitter = (index: number, salt: number): number => hash(index, salt, seed) - 0.5;
    const bulb = ([t, side, out, up, rx, ry, rz]: readonly number[], index: number, salt: number): Bulb => {
      const z = -this.half + t * length + jitter(index, salt);
      const [half, tall] = this.section(z);
      return { x: this.middle(z) + side * half * out, y: tall * up, z, rx: (rx * width) / 10, ry: (ry * height) / 4.6, rz: (rz * length) / 26 };
    };
    this.rooms = ROOMS.slice(0, Math.round(chambers)).map((room, index) => bulb(room, index, 5));
    this.masses = MASSES.slice(0, Math.round(bulges)).map((mass, index) => bulb(mass, index, 9));
    this.columns = COLUMNS.slice(0, Math.round(pillars)).map(([t, across, radius], index) => {
      const z = -this.half + t * length + jitter(index, 21);
      const [half, tall] = this.section(z);
      return { x: this.middle(z) + across * half + jitter(index, 22) * 0.5, z, radius: radius * (1 + jitter(index, 23) * 0.5), middle: tall * 0.45, lean: jitter(index, 24) * 0.22 };
    });
    const z = -this.half + 0.5 * length;
    this.shaft = { x: this.middle(z) + 0.4, z, radius: skylight / 2 };
  }

  /** Line that the tunnel follows. */
  public middle(z: number): number {
    const t = z / this.half;
    return this.controls.bend * (Math.sin(t * 2.3 + 0.35) - 0.34);
  }

  /** Half width and height of the vault. */
  public section(z: number): readonly [number, number] {
    const { length, width, height, mouth } = this.controls;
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
      (from[2] + (to[2] - from[2]) * share) * height * (0.35 + 0.65 * open)
    ];
  }

  /** Outside of the glacier. */
  public outer(x: number, y: number, z: number): number {
    const { width, height, roof } = this.controls;
    const swell = fieldNoise(x * 0.16 + 9, 0.5, z * 0.16, this.seed + 71);
    const crevasse = Math.abs(fieldNoise(x * 0.12 + 3, 1.5, z * 0.3 + x * 0.1, this.seed + 73) - 0.5);
    // Thinner to the right, where more daylight comes through.
    const slant = Math.max(-1, Math.min(1, (x - this.middle(z)) / (width / 2)));
    const top = height + roof * (0.3 + 1.6 * swell - 0.62 * slant) - Math.max(0, 0.05 - crevasse) * 14 * roof;
    const side = Math.abs(x - this.middle(z)) - width / 2 - roof * 1.3;
    const front = -this.half - z + y * 0.16 - swell * 0.7;
    return Math.max((y - top) * 0.92, side, front, z - this.half - roof);
  }

  /** The hollow without its relief. */
  public hollow(x: number, y: number, z: number): number {
    const [half, tall] = this.section(z);
    const dx = x - this.middle(z);
    const base = tall * 0.24;
    const dy = y - base;
    const up = dy > 0 ? tall - base : tall * 1.15;
    const k0 = Math.hypot(dx / half, dy / up);
    const k1 = Math.hypot(dx / (half * half), dy / (up * up));
    let air = k1 < 1e-6 ? -Math.min(half, up) : (k0 * (k0 - 1)) / k1;
    for (const room of this.rooms) {
      air = smoothMin(air, bulbDistance(room, x, y, z), 0.5);
    }
    if (this.shaft.radius > 0) {
      const wander = (fieldNoise(x * 0.5, y * 0.6, z * 0.5, this.seed + 81) - 0.5) * 0.9;
      const pipe = Math.hypot(x - this.shaft.x - y * 0.12, (z - this.shaft.z) * 0.72) - this.shaft.radius * (0.8 + Math.max(0, y - tall) * 0.06) + wander * 0.6;
      air = smoothMin(air, Math.max(pipe, tall * 0.55 - y), 1.1);
    }
    for (const mass of this.masses) {
      air = -smoothMin(-air, bulbDistance(mass, x, y, z), 0.7);
    }
    for (const { x: px, z: pz, radius, middle, lean } of this.columns) {
      const away = (y - middle) / Math.max(middle, 0.5);
      const wide = radius * (0.72 + 0.6 * away * away);
      const bent = (fieldNoise(px + 5, y * 0.6, pz, this.seed + 91) - 0.5) * 0.5;
      air = -smoothMin(-air, Math.hypot(x - px - lean * (y - middle) - bent, z - pz) - wide, 0.55);
    }
    // The tunnel is choked at its back.
    return -smoothMin(-air, this.half - 0.6 - z, 0.8);
  }

  /** Place on the wall: along the flow, and round the vault from the floor on the right. */
  public wall(x: number, y: number, z: number): readonly [number, number] {
    const [half, tall] = this.section(z);
    const angle = Math.atan2((y - tall * 0.2) * (half / tall), x - this.middle(z));
    const sway = fieldNoise(x * 0.35, y * 0.35, z * 0.35, this.seed + 31) - 0.5;
    const away = Math.hypot(x - this.middle(z), y);
    return [z - y * 0.3 + away * 0.6 + sway * 1.7, angle * (half + tall) * 0.52 + sway * 0.8];
  }

  /** How far the wall is melted back, in metres; negative where it stands proud. */
  public relief(x: number, y: number, z: number): number {
    const { scallopSize, scallopDepth, ribs, layers } = this.controls;
    const [s, a] = this.wall(x, y, z);
    const { seed } = this;
    // The broadest hollows sweep across the vault at an angle.
    const broad = cups((s + a * 0.35) / 2.9, (a - s * 0.45) / 3.5, seed + 1);
    const cup = cups((s + a * 0.2) / scallopSize, a / (scallopSize * 1.25), seed + 2);
    const small = hollows(x / (scallopSize * 0.42), y / (scallopSize * 0.42), z / (scallopSize * 0.36), seed + 3) * 0.85;
    const patch = fieldNoise(s * 0.33, a * 0.3, 2.5, seed + 5);
    // A few long ribs, each sweeping round the vault at its own slant and dying out.
    const hoop = hoops((s - a * 0.24 + Math.sin(a * 0.5 + seed) * 0.7) / 3.4, seed + 4);
    const rib = Math.max(0, hoop - 0.05) * 5;
    const swept = smooth(clamp01((patch - 0.35) * 3));
    const low = smooth(clamp01((1.5 - y) / 1));
    let back =
      (0.32 - broad) * scallopDepth * 2.2 +
      (0.36 - cup) * scallopDepth * (1.5 - 0.4 * swept) +
      (0.3 - small) * scallopDepth * 0.42 +
      (0.25 - Math.min(1.4, rib * rib)) * ribs * swept * (1 - low * 0.6);
    if (layers > 0 && y < 2) {
      const bed = (y + (fieldNoise(x * 0.3, y * 0.4, z * 0.3, seed + 6) - 0.5) * 0.5) / 0.19;
      const at = Math.floor(bed);
      const part = bed - at;
      const hard = hash(at, 7, seed) - 0.45;
      const edge = Math.min(part, 1 - part) * 2;
      back -= low * layers * (hard * 0.3 * Math.min(1, edge * 2.5) - 0.02);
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
