import { valueNoise3 } from '../world/stones/fractured/RidgedNoise';

const NOISE_SEED = 7129;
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

/** Heights and pressure of marked snow over a square round the origin. */
export class TrackField {
  /** Metres above or below untouched snow. */
  public readonly heights: Float32Array;
  /** 0 is loose, 1 pressed firm. */
  public readonly press: Float32Array;
  /** Tiles along one side. */
  public readonly tiles: number;
  public readonly half: number;
  public readonly texel: number;

  public constructor(half: number, public readonly texels: number, public readonly tile: number) {
    this.tiles = Math.round((2 * half) / tile);
    this.half = (this.tiles * tile) / 2;
    this.texel = (2 * this.half) / texels;
    this.heights = new Float32Array(texels * texels);
    this.press = new Float32Array(texels * texels);
  }

  /** Cut a mark that lies within a box, and return the box with its rim. */
  public cut({ minX, minZ, maxX, maxZ }: Box, outline: Outline, cut: Cut): Box {
    const margin = marginOf(cut);
    const box = { minX: minX - margin, minZ: minZ - margin, maxX: maxX + margin, maxZ: maxZ + margin };
    const at = (value: number): number => Math.min(this.texels, Math.max(0, Math.round((value + this.half) / this.texel)));
    this.carve({ fromX: at(box.minX), toX: at(box.maxX), fromZ: at(box.minZ), toZ: at(box.maxZ) }, outline, cut);
    return box;
  }

  /**
   * Cut the part of a mark that lies in a rectangle of the map. Snow pushed out of
   * the mark piles up in a rim; where marks cross, the deeper one stays.
   */
  public carve({ fromX, toX, fromZ, toZ }: Patch, outline: Outline, cut: Cut): void {
    const { heights, press, texels, texel, half } = this;
    const margin = marginOf(cut);
    const rimAt = cut.soft + cut.rimWidth * 0.55;
    for (let row = fromZ; row < toZ; row += 1) {
      const z = (row + 0.5) * texel - half;
      for (let column = fromX; column < toX; column += 1) {
        const x = (column + 0.5) * texel - half;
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

  /** Tiles that a box touches. */
  public tilesIn({ minX, minZ, maxX, maxZ }: Box): number[] {
    const at = (value: number): number => Math.min(this.tiles - 1, Math.max(0, Math.floor((value + this.half) / this.tile)));
    const found: number[] = [];
    for (let row = at(minZ); row <= at(maxZ); row += 1) {
      for (let column = at(minX); column <= at(maxX); column += 1) {
        found.push(row * this.tiles + column);
      }
    }
    return found;
  }

  /** Rows and columns of the map under a tile. */
  public texelsOf(tile: number): Patch {
    const span = this.texels / this.tiles;
    const [column, row] = [tile % this.tiles, Math.floor(tile / this.tiles)];
    return {
      fromX: Math.floor(column * span), toX: Math.ceil((column + 1) * span),
      fromZ: Math.floor(row * span), toZ: Math.ceil((row + 1) * span)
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
    const { texels, heights } = this;
    const column = (x + this.half) / this.texel - 0.5;
    const row = (z + this.half) / this.texel - 0.5;
    if (column < 0 || row < 0 || column >= texels - 1 || row >= texels - 1) {
      return 0;
    }
    const at = Math.floor(row) * texels + Math.floor(column);
    const [u, v] = [column % 1, row % 1];
    return (heights[at] * (1 - u) + heights[at + 1] * u) * (1 - v) + (heights[at + texels] * (1 - u) + heights[at + texels + 1] * u) * v;
  }
}
