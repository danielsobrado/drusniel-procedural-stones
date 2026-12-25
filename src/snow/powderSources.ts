import { StoneRandom } from '../world/stones/StoneRandom';

/** A mesh in the scene: positions and its column-major world matrix. */
export interface PowderRock {
  readonly positions: ArrayLike<number>;
  readonly matrix: ArrayLike<number>;
}

export interface PowderStage {
  readonly rocks: readonly PowderRock[];
  readonly landAt: (x: number, z: number) => number;
  /** Direction the wind blows towards, on the ground. */
  readonly wind: readonly [number, number];
  readonly reach: number;
}

/** Where loose snow leaves the ground: x, y, z, and 1 on a crest or 0 on open ground. */
export type PowderSources = Float32Array;

const SEED = 6151;
const CELL = 0.5;
/** Rock has to drop by this much within this distance down the wind to throw a plume, in metres. */
const EDGE = { away: 1.4, drop: 0.7 } as const;
const CREST_SHARE = 0.6;
/** Open ground gives powder out to this many scene radii. */
const GROUND_REACH = 1.1;

/** Highest point of the rocks in every cell, and the height of rock or ground at any place. */
export function topsOf({ rocks, landAt }: PowderStage): { readonly tops: [number, number, number][]; readonly heightAt: (x: number, z: number) => number } {
  const tops = new Map<string, [number, number, number]>();
  const key = (x: number, z: number): string => `${Math.floor(x / CELL)}:${Math.floor(z / CELL)}`;
  for (const { positions, matrix: m } of rocks) {
    for (let at = 0; at < positions.length; at += 3) {
      const [px, py, pz] = [positions[at], positions[at + 1], positions[at + 2]];
      const x = m[0] * px + m[4] * py + m[8] * pz + m[12];
      const y = m[1] * px + m[5] * py + m[9] * pz + m[13];
      const z = m[2] * px + m[6] * py + m[10] * pz + m[14];
      const place = key(x, z);
      const top = tops.get(place);
      if (top === undefined || y > top[1]) {
        tops.set(place, [x, y, z]);
      }
    }
  }
  return { tops: [...tops.values()], heightAt: (x, z) => tops.get(key(x, z))?.[1] ?? landAt(x, z) };
}

/** Edges that the wind blows over. */
function crests(stage: PowderStage): [number, number, number][] {
  const { tops, heightAt } = topsOf(stage);
  const [windX, windZ] = stage.wind;
  return tops.filter(([x, y, z]) => y - heightAt(x + windX * EDGE.away, z + windZ * EDGE.away) > EDGE.drop);
}

/** Pick places that give powder: edges the wind blows over, higher ones more often, and open ground. */
export function powderSources(stage: PowderStage, count: number): PowderSources {
  const random = StoneRandom.fromSeed(SEED);
  const edges = crests(stage).sort((a, b) => b[1] - a[1]);
  const sources = new Float32Array(count * 4);
  for (let index = 0; index < count; index += 1) {
    if (edges.length > 0 && random.next() < CREST_SHARE) {
      const [x, y, z] = edges[Math.floor(random.next() ** 2.6 * edges.length)];
      sources.set([x, y, z, 1], index * 4);
    } else {
      const angle = random.next() * Math.PI * 2;
      const away = Math.sqrt(random.next()) * stage.reach * GROUND_REACH;
      const [x, z] = [Math.sin(angle) * away, Math.cos(angle) * away];
      sources.set([x, stage.landAt(x, z), z, 0], index * 4);
    }
  }
  return sources;
}
