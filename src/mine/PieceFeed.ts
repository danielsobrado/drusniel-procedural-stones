import type * as THREE from 'three';
import type { RockBuilder } from '../library/three/RockBuilder';
import type { CrackField } from '../mining/crackField';
import { hullCorners } from '../mining/hullCorners';
import type { RockDamage, RockShard, Solid } from '../mining/MiningTypes';
import { rimCracks, stageGeometry, type RockLook } from './StageSolid';

/** Time in milliseconds that a frame may spend on pieces that are not needed yet. */
const SLICE = 3;

/** Pieces and cracks of one solid, worked out on another thread and made ready a few at a time. */
export class PieceFeed {
  public shards: readonly RockShard[] | undefined;
  public failed: Error | null = null;
  public cracked = false;
  private readonly built: THREE.BufferGeometry[] = [];
  private cracks: CrackField | undefined;
  private lines: CrackField | undefined;
  private asked = 0;
  private answered = 0;
  private waiting: RockDamage | null = null;
  private disposed = false;

  public constructor(private readonly builder: RockBuilder, private readonly solid: Solid, private readonly look: RockLook) {}

  /** Ask for the cracks of the damage so far. The pieces stay those of the first blow. */
  public ask(damage: RockDamage): void {
    if (this.asked > this.answered) {
      this.waiting = damage;
      return;
    }
    this.asked += 1;
    this.builder
      .break(this.solid, damage)
      .then(({ shards, cracks }) => {
        this.answered += 1;
        if (!this.disposed) {
          this.shards ??= shards;
          this.cracks = cracks;
          this.lines ??= cracks;
          const { waiting } = this;
          this.waiting = null;
          if (waiting !== null) {
            this.ask(waiting);
          }
        }
      })
      .catch((error: unknown) => {
        this.answered += 1;
        this.failed = this.disposed ? null : error instanceof Error ? error : new Error(String(error));
      });
  }

  public get ready(): boolean {
    return this.shards !== undefined;
  }

  public get busy(): boolean {
    return this.asked > this.answered || this.cracks !== undefined || (this.shards !== undefined && this.built.length < this.shards.length);
  }

  /** Make some of the pieces that are still missing. */
  public advance(slice = SLICE): void {
    const { shards } = this;
    const start = performance.now();
    while (shards !== undefined && this.built.length < shards.length && performance.now() - start < slice) {
      const shard = shards[this.built.length];
      // Asked for again when the pieces are let go, and ready by then.
      hullCorners(shard.mesh.positions);
      this.built.push(stageGeometry(shard, this.look, this.lines && rimCracks(shard, this.lines)));
    }
  }

  public takeCracks(): CrackField | undefined {
    const { cracks } = this;
    this.cracks = undefined;
    this.cracked ||= cracks !== undefined;
    return cracks;
  }

  /** The geometry made so far; the caller owns it from here on. */
  public take(): THREE.BufferGeometry[] {
    this.advance(Infinity);
    return this.built.splice(0);
  }

  public dispose(): void {
    this.disposed = true;
    this.built.splice(0).forEach((geometry) => geometry.dispose());
  }
}
