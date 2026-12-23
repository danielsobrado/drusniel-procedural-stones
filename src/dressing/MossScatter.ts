import * as THREE from 'three';
import { DRESSING_CONFIG } from '../config/dressingConfig';
import { mossAmount, stoneNoise } from '../world/stones/StoneMossField';
import { sampleSheets, type SheetSample, type StoneSheeting } from '../world/stones/StoneSheeting';
import { StoneRandom } from '../world/stones/StoneRandom';
import type { StoneCarpet } from '../world/stones/StonePatinaShader';
import { SprigList } from './SprigMesh';

const SEED = 7331;
/** Matches how the surface shader shifts its noise per stone. */
const SEED_SHIFT = new THREE.Vector3(17.3, 9.1, 23.7);
const TRIES_PER_FROND = 3;
/** Fronds stand in their own shade, so their colours are lifted. */
const FROND_GAIN = 1.1;
/** Fronds of a nap stay off the underside of its lip. */
const NAP_LEAST_UP = 0.05;
const SURVEY = 1500;
/** Upward tilt between shaded flanks and the sunlit crown. */
const CROWN_TILT = [-0.1, 0.95] as const;

interface MossSource {
  readonly geometry: THREE.BufferGeometry;
  readonly matrix: THREE.Matrix4;
}

/** Triangles of the scene, addressable by a share of their total area. */
class SurfaceSampler {
  public readonly area: number;
  public readonly point = new THREE.Vector3();
  public readonly normal = new THREE.Vector3();
  /** Position on the stone in metres, as the surface shader sees it. */
  public readonly texturePoint = new THREE.Vector3();
  public occlusion = 0;
  public moss = 0;
  public seed = 0;

  private readonly ends: number[] = [];
  private readonly owners: { source: MossSource; triangle: number }[] = [];
  private readonly corner = new THREE.Vector3();

  public constructor(sources: readonly MossSource[]) {
    const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    let total = 0;
    for (const source of sources) {
      const position = source.geometry.getAttribute('position');
      const index = source.geometry.getIndex();
      const count = (index?.count ?? position.count) / 3;
      for (let triangle = 0; triangle < count; triangle += 1) {
        [a, b, c].forEach((corner, offset) =>
          corner
            .fromBufferAttribute(position, index?.getX(triangle * 3 + offset) ?? triangle * 3 + offset)
            .applyMatrix4(source.matrix)
        );
        b.sub(a);
        c.sub(a);
        const cross = b.cross(c);
        const size = cross.length() / 2;
        // Fronds hang from overhangs at most a little; skip what faces down.
        if (size === 0 || cross.y / (size * 2) < -0.6) {
          continue;
        }
        total += size;
        this.ends.push(total);
        this.owners.push({ source, triangle });
      }
    }
    this.area = total;
  }

  public pick(share: number, u: number, v: number): void {
    const target = share * this.area;
    let low = 0;
    let high = this.ends.length - 1;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (this.ends[middle] < target) {
        low = middle + 1;
      } else {
        high = middle;
      }
    }
    const { source, triangle } = this.owners[low];
    const { geometry, matrix } = source;
    const index = geometry.getIndex();
    const root = Math.sqrt(u);
    const weights = [1 - root, root * (1 - v), root * v];
    const position = geometry.getAttribute('position');
    const normal = geometry.getAttribute('normal');
    const occlusion = geometry.getAttribute('stoneOcclusion');
    const moss = geometry.getAttribute('stoneMoss');
    this.point.set(0, 0, 0);
    this.normal.set(0, 0, 0);
    this.occlusion = 0;
    this.moss = 0;
    weights.forEach((weight, offset) => {
      const vertex = index?.getX(triangle * 3 + offset) ?? triangle * 3 + offset;
      this.point.addScaledVector(this.corner.fromBufferAttribute(position, vertex), weight);
      this.normal.addScaledVector(this.corner.fromBufferAttribute(normal, vertex), weight);
      this.occlusion += (occlusion?.getX(vertex) ?? 0) * weight;
      this.moss += moss.getX(vertex) * weight;
    });
    const scale = this.corner.setFromMatrixColumn(matrix, 0).length();
    this.seed = geometry.getAttribute('stoneGrowthSeed').getX(0);
    this.texturePoint
      .copy(this.point)
      .multiplyScalar(scale)
      .addScaledVector(SEED_SHIFT, this.seed);
    this.point.applyMatrix4(matrix);
    this.normal.transformDirection(matrix);
  }
}

export interface MossPlanting {
  /** Short fronds packed into cushions. */
  readonly cushion: SprigList;
  /** Longer fronds hanging over the lower edge of the moss. */
  readonly fringe: SprigList;
  readonly leaves: SprigList;
  readonly twigs: SprigList;
}

function smoothstep(from: number, to: number, value: number): number {
  return THREE.MathUtils.smoothstep(value, from, to);
}

/** Plant fronds wherever the moss carpet grows, dense enough to hide it. */
export function* scatterMoss(
  sources: readonly MossSource[],
  carpet: StoneCarpet,
  budget: number,
  sheets?: StoneSheeting
): Generator<void, MossPlanting> {
  const { frondLength, spacing, maxGrowth, sparsest, cushionSize, fringe, caught, litterThickness, litter, nap } =
    DRESSING_CONFIG.moss;
  const planting: MossPlanting = {
    cushion: new SprigList(),
    fringe: new SprigList(),
    leaves: new SprigList(),
    twigs: new SprigList()
  };
  const surface = new SurfaceSampler(sources);
  if (surface.area === 0) {
    return planting;
  }
  const random = StoneRandom.fromSeed(SEED);
  const mantled = sources.some(({ geometry }) => geometry.getAttribute('stoneMoss').getX(0) > 1);
  const sheet: SheetSample = { recess: 0, below: 0, open: 0 };
  const growth = (): number => {
    surface.pick(random.next(), random.next(), random.next());
    if (surface.moss > 1) {
      return surface.normal.y > NAP_LEAST_UP ? 1 : 0;
    }
    // Where moss has a body of its own, the fronds belong to it.
    if (surface.moss < 0.001 || mantled) {
      return 0;
    }
    const { x, y, z } = surface.texturePoint;
    if (sheets !== undefined) {
      const seed = surface.seed;
      sampleSheets(
        x - seed * SEED_SHIFT.x, y - seed * SEED_SHIFT.y, z - seed * SEED_SHIFT.z, sheets, sheet
      );
    }
    const ledge = Math.min(1, sheet.recess * 1.3);
    return mossAmount({ x, y, z, up: surface.normal.y, occlusion: surface.occlusion, ledge }, carpet);
  };

  let covered = 0;
  for (let sample = 0; sample < SURVEY; sample += 1) {
    covered += growth() / SURVEY;
  }
  yield;
  if (covered === 0) {
    return planting;
  }
  const mossArea = covered * surface.area;
  const natural = carpet.thickness * frondLength * carpet.frondScale;
  const length = mantled
    ? natural
    : THREE.MathUtils.clamp(Math.sqrt(mossArea / budget) / spacing, natural, natural * maxGrowth);
  const needed = Math.ceil(mossArea / (length * spacing) ** 2);
  // Too thin a scatter reads as litter; from that far the carpet is enough.
  if (!mantled && budget < needed * sparsest) {
    return planting;
  }
  // A layer with a body needs fronds for its nap only, and its own lip in place of a fringe.
  const count = Math.min(mantled ? budget * nap : budget, needed);
  const { cushion, fringe: edge, leaves, twigs } = planting;
  const edgeLimit = mantled ? 0 : count * fringe.share;

  const { deep, mid, fresh, dry } = carpet.mossColors;
  const litterColors = litter.map((color) => new THREE.Color(color));
  const direction = new THREE.Vector3();
  const color = new THREE.Color();
  const tries = Math.min((count / covered) * 2.4, count * TRIES_PER_FROND * 8);
  for (let attempt = 0; attempt < tries && cushion.count + edge.count < count; attempt += 1) {
    if (attempt % 1000 === 999) {
      yield;
    }
    const amount = growth();
    const roll = random.next();
    if (amount < 0.22 + roll * 0.6) {
      continue;
    }
    const { normal, point, texturePoint: t } = surface;
    const noise = (scale: number, shift: number): number =>
      stoneNoise(t.x / scale + shift, t.y / scale, t.z / scale + shift);
    const swell = smoothstep(
      0.3,
      0.68,
      noise(cushionSize, 3) * 0.62 + noise(cushionSize * 0.37, 11) * 0.38
    );
    const turn = random.next() * Math.PI * 2;
    const steep = 1 - normal.y * normal.y;
    const hanging = amount < fringe.amount && normal.y < fringe.up && edge.count < edgeLimit;
    if (hanging) {
      // The lip leaves the stone and hangs straight down in front of it.
      normal.y = 0;
      normal.normalize();
      direction.set(Math.cos(turn) * 0.3, -1, Math.sin(turn) * 0.3);
    } else {
      // Shingle downhill, with enough scatter that no rows appear.
      direction.set(Math.cos(turn), -3.2 * Math.sqrt(steep), Math.sin(turn));
    }
    direction.addScaledVector(normal, -direction.dot(normal)).normalize();

    const crown = smoothstep(...CROWN_TILT, normal.y) * (1 - surface.occlusion);
    const light = THREE.MathUtils.clamp(
      0.3 + crown * 0.45 + (noise(0.5, 21) - 0.5) * 0.3 + (roll - 0.5) * 0.4,
      0,
      1
    );
    color
      .copy(deep)
      .lerp(mid, Math.min(1, light * 1.7))
      .lerp(fresh, smoothstep(0.42, 1, light))
      .lerp(dry, smoothstep(0.5, 0.8, noise(0.33, 37)) * 0.55 + (random.next() < 0.12 ? 0.4 : 0))
      .multiplyScalar(FROND_GAIN);
    const depth = random.next();
    const open = (1 - surface.occlusion * 0.75) * (0.25 + 0.75 * swell) * (0.55 + 0.45 * depth);
    point.addScaledVector(normal, carpet.thickness * (hanging ? 0.3 + depth * 0.6 : (0.02 + swell * 0.6 + depth * 0.2) * amount));
    if (hanging) {
      edge.plant(
        point,
        length * (1.3 + roll * fringe.length),
        normal,
        open * 0.8,
        direction,
        roll,
        color
      );
      continue;
    }
    cushion.plant(
      point,
      length * (0.55 + 0.65 * swell) * (0.5 + random.next() ** 3 * 1.5),
      normal,
      open,
      direction,
      roll,
      color
    );
    if (carpet.thickness >= litterThickness && normal.y > 0.7 && swell > 0.3 && random.chance(caught / budget)) {
      const twig = random.chance(0.35);
      const size = twig ? random.range(0.08, 0.24) : random.range(0.035, 0.08);
      point.addScaledVector(normal, length * 0.45);
      color.copy(litterColors[random.integer(0, litterColors.length - 1)]);
      (twig ? twigs : leaves).plant(point, size, normal, 1, direction, roll, color);
    }
  }
  return planting;
}
