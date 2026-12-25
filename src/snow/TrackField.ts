import { valueNoise3 } from '../world/stones/fractured/RidgedNoise';

const NOISE_SEED = 7129;
/** Rows and columns of tiles are named within this many of the centre of the world. */
const KEY_HALF = 32768;
export const KEY_ROW = 65536;
/** Marks shallower than this need no ground of their own, in metres. */
const VISIBLE = 0.002;
/** Height of a rim as a share of the depth beside it. */
const RIM_SHARE = 0.34;
/** Highest that rims pile up, as a multiple of a usual one. */
const RIM_MOST = 1.25;

/** How a mark is cut. Lengths in metres. */
export interface Cut {
  readonly depth: number;
  /** Height of the rim as a multiple of the usual one, and its width. */
  readonly rim: number;
  readonly rimWidth: number;
  /** How far the walls lean. */
  readonly soft: number;
  /** How firmly the bottom is pressed, 0 to 1. */
  readonly press: number;
}

export interface Box {
  readonly minX: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxZ: number;
}

/** Part of the map, in texels; the ends are left out. */
export interface Patch {
  readonly fromX: number;
  readonly toX: number;
  readonly fromZ: number;
  readonly toZ: number;
}

/** Metres to the edge of a mark, negative inside, and the share of its depth it has there. */
export type Outline = (x: number, z: number) => { readonly away: number; readonly strength?: number };

/** How far a cut reaches past its outline. */
export function marginOf({ soft, rimWidth }: Cut): number {
  return soft + rimWidth * 3;
}

function smooth(from: number, to: number, value: number): number {
  const share = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return share * share * (3 - 2 * share);
}

/** What a tile held when the window left it. */
interface Kept {
  readonly heights: Float32Array;
  readonly press: Float32Array;
}

/** Heights and pressure of marked snow over a square window, which can follow whoever walks. */
export class TrackField {
  /** Metres above or below untouched snow. */
  public readonly heights: Float32Array;
  /** 0 is loose, 1 pressed firm. */
  public readonly press: Float32Array;
  /** Tiles along one side, and the side of a tile in metres. */
  public readonly tiles: number;
  public readonly tile: number;
  public readonly texel: number;
  /** Texels along the side of a tile. */
  private readonly span: number;
  private middle: readonly [number, number] = [0, 0];
  private readonly kept = new Map<number, Kept>();

  /** `texels` has to be a power of two; the side of a tile is met as nearly as whole texels allow. */
  public constructor(public readonly half: number, public readonly texels: number, tile: number) {
    this.tiles = 2 ** Math.round(Math.log2((2 * half) / tile));
    this.tile = (2 * half) / this.tiles;
    this.span = texels / this.tiles;
    this.texel = (2 * half) / texels;
    this.heights = new Float32Array(texels * texels);
    this.press = new Float32Array(texels * texels);
  }

  /** Middle of the window, always on a corner of tiles. */
  public get origin(): readonly [number, number] {
    return this.middle;
  }

  /** Bring a place to the middle of the window. Marks that leave it come back with it. */
  public moveTo(x: number, z: number): void {
    const { tile, tiles, kept } = this;
    for (let index = 0; index < tiles ** 2; index += 1) {
      const key = this.keyOf(index);
      if (this.isMarked(index)) {
        kept.set(key, this.copyTile(index));
      } else {
        kept.delete(key);
      }
    }
    this.heights.fill(0);
    this.press.fill(0);
    this.middle = [Math.round(x / tile) * tile, Math.round(z / tile) * tile];
    for (let index = 0; index < tiles ** 2; index += 1) {
      const held = kept.get(this.keyOf(index));
      if (held !== undefined) {
        this.eachRow(index, (row, at) => {
          this.heights.set(held.heights.subarray(row * this.span, (row + 1) * this.span), at);
          this.press.set(held.press.subarray(row * this.span, (row + 1) * this.span), at);
        });
      }
    }
  }

  /** Name of a tile that stays the same wherever the window is. */
  public keyOf(index: number): number {
    const { tile, tiles, middle } = this;
    const column = Math.round(middle[0] / tile) - tiles / 2 + (index % tiles);
    const row = Math.round(middle[1] / tile) - tiles / 2 + Math.floor(index / tiles);
    return (row + KEY_HALF) * KEY_ROW + column + KEY_HALF;
  }

  /** Least corner of the tile with this name, in metres. */
  public cornerOf(key: number): readonly [number, number] {
    return [((key % KEY_ROW) - KEY_HALF) * this.tile, (Math.floor(key / KEY_ROW) - KEY_HALF) * this.tile];
  }

  private copyTile(index: number): Kept {
    const { span } = this;
    const kept = { heights: new Float32Array(span * span), press: new Float32Array(span * span) };
    this.eachRow(index, (row, at) => {
      kept.heights.set(this.heights.subarray(at, at + span), row * span);
      kept.press.set(this.press.subarray(at, at + span), row * span);
    });
    return kept;
  }

  private eachRow(index: number, visit: (row: number, at: number) => void): void {
    const { fromX, fromZ } = this.texelsOf(index);
    for (let row = 0; row < this.span; row += 1) {
      visit(row, (fromZ + row) * this.texels + fromX);
    }
  }

  /** Cut a mark that lies within a box, and return the box with its rim. */
  public cut({ minX, minZ, maxX, maxZ }: Box, outline: Outline, cut: Cut): Box {
    const margin = marginOf(cut);
    const box = { minX: minX - margin, minZ: minZ - margin, maxX: maxX + margin, maxZ: maxZ + margin };
    const at = (value: number, axis: 0 | 1): number =>
      Math.min(this.texels, Math.max(0, Math.round((value - this.middle[axis] + this.half) / this.texel)));
    this.carve({ fromX: at(box.minX, 0), toX: at(box.maxX, 0), fromZ: at(box.minZ, 1), toZ: at(box.maxZ, 1) }, outline, cut);
    return box;
  }

  /**
   * Cut the part of a mark that lies in a rectangle of the map. Snow pushed out of
   * the mark piles up in a rim; where marks cross, the deeper one stays.
   */
  public carve({ fromX, toX, fromZ, toZ }: Patch, outline: Outline, cut: Cut): void {
    const { heights, press, texels, texel, half, middle } = this;
    const margin = marginOf(cut);
    const rimAt = cut.soft + cut.rimWidth * 0.55;
    for (let row = fromZ; row < toZ; row += 1) {
      const z = (row + 0.5) * texel - half + middle[1];
      for (let column = fromX; column < toX; column += 1) {
        const x = (column + 0.5) * texel - half + middle[0];
        const { away, strength = 1 } = outline(x, z);
        if (away > margin) {
          continue;
        }
        const depth = cut.depth * strength;
        const index = row * texels + column;
        const uneven = valueNoise3(x * 11, 0.5, z * 11, NOISE_SEED) * 0.65 + valueNoise3(x * 29, 1.5, z * 29, NOISE_SEED) * 0.35;
        const inside = 1 - smooth(-cut.soft, cut.soft, away + (uneven - 0.5) * cut.soft * 0.7);
        const bottom = -depth * (0.86 + 0.28 * uneven);
        const sunk = depth > 0 ? Math.min(1, Math.max(0, -heights[index] / depth)) : 0;
        const pile = Math.exp(-(((away - rimAt) / cut.rimWidth) ** 2)) * (0.3 + 1.6 * uneven);
        // Marks close together push up one rim, not one on top of the other.
        const highest = Math.max(heights[index], depth * RIM_SHARE * cut.rim * RIM_MOST);
        const raised = Math.min(highest, heights[index] + depth * RIM_SHARE * cut.rim * pile * (1 - inside) * (1 - sunk));
        heights[index] = raised + (Math.min(bottom, heights[index]) - raised) * inside;
        press[index] = Math.max(press[index], inside * cut.press * strength);
      }
    }
  }

  /** Let whatever stands steeper than a slope slide down once; nothing is lost on the way. */
  public slide({ minX, minZ, maxX, maxZ }: Box, repose: number): void {
    const { heights, press, texels, texel, half, middle } = this;
    const at = (value: number, axis: 0 | 1): number => Math.min(texels - 2, Math.max(1, Math.round((value - middle[axis] + half) / texel)));
    const [fromX, toX, fromZ, toZ] = [at(minX, 0), at(maxX, 0), at(minZ, 1), at(maxZ, 1)];
    const most = repose * texel;
    for (let row = fromZ; row < toZ; row += 1) {
      for (let column = fromX; column < toX; column += 1) {
        const here = row * texels + column;
        for (const there of [here + 1, here + texels]) {
          const over = heights[here] - heights[there];
          if (Math.abs(over) > most) {
            const moved = (over - Math.sign(over) * most) * 0.4;
            heights[here] -= moved;
            heights[there] += moved;
            // What has slid lies loose.
            const lower = moved > 0 ? there : here;
            press[lower] *= 0.93;
          }
        }
      }
    }
  }

  /** Tiles that a box touches. */
  public tilesIn({ minX, minZ, maxX, maxZ }: Box): number[] {
    const at = (value: number, axis: 0 | 1): number =>
      Math.min(this.tiles - 1, Math.max(0, Math.floor((value - this.middle[axis] + this.half) / this.tile)));
    const found: number[] = [];
    for (let row = at(minZ, 1); row <= at(maxZ, 1); row += 1) {
      for (let column = at(minX, 0); column <= at(maxX, 0); column += 1) {
        found.push(row * this.tiles + column);
      }
    }
    return found;
  }

  /** Rows and columns of the map under a tile. */
  public texelsOf(tile: number): Patch {
    const { span } = this;
    const [column, row] = [tile % this.tiles, Math.floor(tile / this.tiles)];
    return {
      fromX: column * span, toX: (column + 1) * span,
      fromZ: row * span, toZ: (row + 1) * span
    };
  }

  /** Whether a tile holds marks deep enough to shape the ground. */
  public isMarked(tile: number): boolean {
    const { fromX, toX, fromZ, toZ } = this.texelsOf(tile);
    for (let row = fromZ; row < toZ; row += 1) {
      for (let column = fromX; column < toX; column += 1) {
        if (Math.abs(this.heights[row * this.texels + column]) > VISIBLE) {
          return true;
        }
      }
    }
    return false;
  }

  /** Height between texels, 0 outside. */
  public heightAt(x: number, z: number): number {
    return this.read(this.heights, x, z);
  }

  /** How firmly the snow is pressed at a place. */
  public pressAt(x: number, z: number): number {
    return this.read(this.press, x, z);
  }

  private read(values: Float32Array, x: number, z: number): number {
    const { texels, middle } = this;
    const column = (x - middle[0] + this.half) / this.texel - 0.5;
    const row = (z - middle[1] + this.half) / this.texel - 0.5;
    if (column < 0 || row < 0 || column >= texels - 1 || row >= texels - 1) {
      return 0;
    }
    const at = Math.floor(row) * texels + Math.floor(column);
    const [u, v] = [column % 1, row % 1];
    return (values[at] * (1 - u) + values[at + 1] * u) * (1 - v) + (values[at + texels] * (1 - u) + values[at + texels + 1] * u) * v;
  }
}
