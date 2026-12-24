import { MATERIAL_CONFIG } from '../config/materialConfig';
import type { RockDamage, RockShard, Solid, Strike, StrikeResult } from '../mining/MiningTypes';
import { breakSolid } from '../mining/breakSolid';
import { NO_DAMAGE, strikeRock, workToBreak, yieldOf } from '../mining/strikeRock';

/** One thing the player did, enough to do it again. */
export type MineEvent = { readonly strike: Strike; readonly on: string } | { readonly collect: string } | { readonly loosen: string; readonly from: string };

export interface MineEntry {
  readonly solid: Solid;
  readonly damage: RockDamage;
  /** Absent for rocks that are still whole. */
  readonly shard?: RockShard;
  /** Pieces that have dropped off already. */
  readonly loosened?: ReadonlySet<string>;
}

/** What a piece is worth, by material. */
export type Worth = (piece: RockShard) => Tally;

export type Tally = Readonly<Record<string, number>>;

/** Name of a piece among all rocks of the scene: the rock, then the path of breaks. */
export function pieceKey(rock: string, id: string): string {
  return `${rock}:${id}`;
}

export function rockOf(key: string): string {
  return key.split(':')[0];
}

function added(tally: Tally, yields: Tally): Tally {
  const sum: Record<string, number> = { ...tally };
  for (const [material, amount] of Object.entries(yields)) {
    sum[material] = (sum[material] ?? 0) + amount;
  }
  return sum;
}

/**
 * What is left of the rocks, what has been won, and every blow in order.
 * Nothing here depends on time or physics, so the same events give the same rubble.
 */
export class MineLedger {
  private readonly entries = new Map<string, MineEntry>();
  /** Pieces no longer on the ground, kept for the export. */
  private readonly taken = new Map<string, RockShard>();
  private readonly worths = new Map<string, Worth>();
  private readonly history: MineEvent[] = [];
  private won: Tally = {};

  public constructor(rocks: ReadonlyMap<string, Solid> = new Map()) {
    rocks.forEach((solid, key) => this.add(key, solid));
  }

  /** Take on a whole rock, with what its pieces are worth when they bear ore. */
  public add(key: string, solid: Solid, worth?: Worth): void {
    if (worth !== undefined) {
      this.worths.set(key, worth);
    }
    this.entries.set(key, { solid, damage: NO_DAMAGE });
  }

  public get tally(): Tally {
    return this.won;
  }

  public get events(): readonly MineEvent[] {
    return this.history;
  }

  public entry(key: string): MineEntry | undefined {
    return this.entries.get(key);
  }

  public keys(): string[] {
    return [...this.entries.keys()];
  }

  /** Share of the work done on a rock or piece, from 0 to 1. */
  public progress(key: string): number {
    const entry = this.entries.get(key);
    return entry === undefined ? 1 : Math.min(1, entry.damage.work / workToBreak(entry.solid));
  }

  /** Whether a blow would leave pieces, which take a while to work out. */
  public breaks(key: string, strike: Strike): boolean {
    const entry = this.entries.get(key);
    return entry !== undefined && strikeRock(entry.solid, entry.damage, strike, []).shards !== undefined;
  }

  /** Land a blow. The solid gives way to its pieces when it breaks. */
  public strike(key: string, strike: Strike, pieces?: readonly RockShard[]): StrikeResult | undefined {
    const entry = this.entries.get(key);
    if (entry === undefined) {
      return undefined;
    }
    const { loosened } = entry;
    const struck = strikeRock(entry.solid, entry.damage, strike, pieces);
    const result = loosened === undefined ? struck : { ...struck, shards: struck.shards?.filter(({ id }) => !loosened.has(id)) };
    if (result.glanced) {
      return result;
    }
    this.history.push({ strike, on: key });
    this.won = added(this.won, result.yields);
    if (result.shards === undefined) {
      this.entries.set(key, { ...entry, damage: result.damage });
      return result;
    }
    this.entries.delete(key);
    if (result.shards.length === 0 && entry.shard !== undefined) {
      this.taken.set(key, entry.shard);
    }
    for (const shard of result.shards) {
      this.entries.set(pieceKey(rockOf(key), shard.id), { solid: shard, damage: NO_DAMAGE, shard });
    }
    return result;
  }

  /** Take on pieces that came out of a cliff. */
  public takeOn(rock: string, shards: readonly RockShard[], worth?: Worth): void {
    if (worth !== undefined) {
      this.worths.set(rock, worth);
    }
    for (const shard of shards) {
      this.entries.set(pieceKey(rock, shard.id), { solid: shard, damage: NO_DAMAGE, shard });
    }
  }

  /** Let one of the pieces a rock is about to break into drop off early. */
  public loosen(key: string, piece: RockShard): void {
    const entry = this.entries.get(key);
    if (entry === undefined || entry.loosened?.has(piece.id)) {
      return;
    }
    this.history.push({ loosen: piece.id, from: key });
    this.entries.set(key, { ...entry, loosened: new Set([...(entry.loosened ?? []), piece.id]) });
    this.entries.set(pieceKey(rockOf(key), piece.id), { solid: piece, damage: NO_DAMAGE, shard: piece });
  }

  /** Pick a piece up; gives what it was worth. */
  public collect(key: string): Tally | undefined {
    const shard = this.entries.get(key)?.shard;
    if (shard === undefined || !shard.pickup) {
      return undefined;
    }
    this.history.push({ collect: key });
    this.entries.delete(key);
    this.taken.set(key, shard);
    const worth = (this.worths.get(rockOf(key)) ?? yieldOf)(shard);
    this.won = added(this.won, worth);
    return worth;
  }

  /** Every last piece of the broken rocks, on the ground or picked up, by its key. */
  public pieces(): ReadonlyMap<string, RockShard> {
    const all = new Map(this.taken);
    this.entries.forEach(({ shard }, key) => {
      if (shard !== undefined) {
        all.set(key, shard);
      }
    });
    return new Map([...all].sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true })));
  }
}

/** Do everything again on the same rocks. */
export function replay(rocks: ReadonlyMap<string, Solid>, events: readonly MineEvent[]): MineLedger {
  const ledger = new MineLedger(rocks);
  for (const event of events) {
    if ('collect' in event) {
      ledger.collect(event.collect);
    } else if ('loosen' in event) {
      const { solid, damage } = ledger.entry(event.from)!;
      ledger.loosen(event.from, breakSolid(solid, { damage }).find(({ id }) => id === event.loosen)!);
    } else {
      ledger.strike(event.on, event.strike);
    }
  }
  return ledger;
}

/** The tally in whole pickups, as it is shown. */
export function counted(tally: Tally): { readonly material: string; readonly label: string; readonly count: number }[] {
  return Object.entries(tally).map(([material, amount]) => ({
    material,
    label: MATERIAL_CONFIG.materials[material]?.label ?? material,
    count: Math.floor(amount + 1e-6)
  }));
}
