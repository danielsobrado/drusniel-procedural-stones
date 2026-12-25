import { StoneRandom } from '../world/stones/StoneRandom';
import { topsOf, type PowderStage } from './powderSources';

/** An edge that loose sand or snow pours off: its lip, the way out from the rock, and how far it is to the ground below. */
export interface Ledge {
  readonly lip: readonly [number, number, number];
  readonly out: readonly [number, number];
  readonly drop: number;
}

const SEED = 4409;
const WAYS = 8;
/** Distances at which the ground beside an edge is looked at, and the least drop worth a fall, in metres. */
const LOOK = [0.6, 1.1] as const;
const LEAST = 1.2;
const SPACING = 1.4;

/** Pick edges with a free drop beside them, spread over the rocks; those in the lee of the wind come first. */
export function findLedges(stage: PowderStage, count: number): Ledge[] {
  const { tops, heightAt } = topsOf(stage);
  const random = StoneRandom.fromSeed(SEED);
  const open = tops.flatMap(([x, y, z]) => {
    let [outX, outZ, drop] = [0, 0, 0];
    for (let way = 0; way < WAYS; way += 1) {
      const [wx, wz] = [Math.sin((way / WAYS) * Math.PI * 2), Math.cos((way / WAYS) * Math.PI * 2)];
      const down = y - Math.max(...LOOK.map((far) => heightAt(x + wx * far, z + wz * far)));
      if (down > LEAST) {
        outX += wx;
        outZ += wz;
        drop = Math.max(drop, down);
      }
    }
    // It pours out between all the open sides; a free-standing tip has no side of its own.
    const length = Math.hypot(outX, outZ);
    if (length < 0.5) {
      return [];
    }
    const out = [outX / length, outZ / length] as const;
    return [{ ledge: { lip: [x, y, z] as const, out, drop }, rank: random.next() - (out[0] * stage.wind[0] + out[1] * stage.wind[1]) * 0.35 }];
  }).sort((a, b) => a.rank - b.rank);
  const chosen: Ledge[] = [];
  for (const { ledge } of open) {
    if (chosen.length >= count) {
      break;
    }
    if (chosen.every(({ lip }) => Math.hypot(lip[0] - ledge.lip[0], (lip[1] - ledge.lip[1]) * 0.5, lip[2] - ledge.lip[2]) > SPACING)) {
      chosen.push(ledge);
    }
  }
  return chosen;
}
