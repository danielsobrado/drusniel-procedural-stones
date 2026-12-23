import * as THREE from 'three';
import { DRESSING_CONFIG } from '../config/dressingConfig';
import { mossAmount, stoneNoise } from '../world/stones/StoneMossField';
import { StoneRandom } from '../world/stones/StoneRandom';
import type { StoneCarpet } from '../world/stones/StonePatinaShader';
import { SprigList } from './SprigMesh';

const SEED = 7331;
/** Matches how the surface shader shifts its noise per stone. */
const SEED_SHIFT = new THREE.Vector3(17.3, 9.1, 23.7);
const TRIES_PER_FROND = 3;
const SURVEY = 1500;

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
    this.texturePoint
      .copy(this.point)
      .multiplyScalar(scale)
      .addScaledVector(SEED_SHIFT, geometry.getAttribute('stoneGrowthSeed').getX(0));
    this.point.applyMatrix4(matrix);
    this.normal.transformDirection(matrix);
  }
}

/** Plant fronds wherever the moss carpet grows, dense enough to hide it. */
export function* scatterMoss(
  sources: readonly MossSource[],
  carpet: StoneCarpet,
  budget: number
): Generator<void, SprigList> {
  const { frondLength, spacing, maxGrowth } = DRESSING_CONFIG.moss;
  const list = new SprigList();
  const surface = new SurfaceSampler(sources);
  if (surface.area === 0) {
    return list;
  }
  const random = StoneRandom.fromSeed(SEED);
  const growth = (): number => {
    surface.pick(random.next(), random.next(), random.next());
    if (surface.moss < 0.001) {
      return 0;
    }
    const { x, y, z } = surface.texturePoint;
    return mossAmount({ x, y, z, up: surface.normal.y, occlusion: surface.occlusion }, carpet);
  };

  let covered = 0;
  for (let sample = 0; sample < SURVEY; sample += 1) {
    covered += growth() / SURVEY;
  }
  yield;
  if (covered === 0) {
    return list;
  }
  const mossArea = covered * surface.area;
  const natural = carpet.thickness * frondLength;
  const length = THREE.MathUtils.clamp(
    Math.sqrt(mossArea / budget) / spacing,
    natural,
    natural * maxGrowth
  );
  const count = Math.min(budget, Math.ceil(mossArea / (length * spacing) ** 2));

  const { deep, mid, fresh } = carpet.mossColors;
  const direction = new THREE.Vector3();
  const color = new THREE.Color();
  const tries = Math.min(count / covered, count * TRIES_PER_FROND * 8);
  for (let attempt = 0; attempt < tries && list.count < count; attempt += 1) {
    if (attempt % 1000 === 999) {
      yield;
    }
    const amount = growth();
    const roll = random.next();
    if (amount < 0.05 + roll * 0.7) {
      continue;
    }
    const { normal, point, texturePoint: t } = surface;
    // Shingle downhill, with enough scatter that no rows appear.
    const turn = random.next() * Math.PI * 2;
    direction.set(Math.cos(turn), -1.1 * (1 - normal.y * normal.y), Math.sin(turn));
    direction.addScaledVector(normal, -direction.dot(normal)).normalize();
    const patch =
      (stoneNoise(t.x * 2.3 + 9, t.y * 2.3, t.z * 2.3) - 0.5) * 0.9 +
      (stoneNoise(t.x * 7.7, t.y * 7.7 + 5, t.z * 7.7) - 0.5) * 0.5;
    const light = Math.min(
      1,
      Math.max(0, 0.3 + patch + normal.y * 0.2 - surface.occlusion * 0.4 + (random.next() - 0.5) * 0.6)
    );
    color.copy(deep).lerp(mid, Math.min(1, light * 1.8)).lerp(fresh, Math.max(0, light - 0.4) * 1.5);
    point.addScaledVector(normal, carpet.thickness * 0.12);
    list.plant(
      point,
      length * (0.35 + 0.65 * amount) * (0.75 + random.next() * 0.55),
      normal,
      1 - surface.occlusion,
      direction,
      roll,
      color
    );
  }
  return list;
}
