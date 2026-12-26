import * as THREE from 'three';
import { DRESSING_CONFIG, GROUND_GROWTH, type CoverLayer, type QualityTier } from '../config/dressingConfig';
import type { StoneSheeting } from '../world/stones/StoneSheeting';
import type { StoneCarpet } from '../world/stones/StonePatinaShader';
import { scatterCover, type CoverGround } from './GroundScatter';
import { scatterMoss } from './MossScatter';
import { holdsSnow } from './SprigTexture';
import { scatterFront, type FrontSettings } from './FrontScatter';
import { scatterTrees, type TreeSettings } from './TreeScatter';
import { bakeOcclusion } from './RockOcclusion';
import { createSprigMesh, DRESSING_NAME, SprigList, type SprigStyle } from './SprigMesh';

const SLICE_MS = 7;
/** Share of the time between slices to work for, so slow frames do not starve it. */
const SLICE_SHARE = 0.4;
const SETTLE_MS = 90;

export interface DressingPlan {
  readonly stones: readonly THREE.Mesh[];
  readonly ground: CoverGround;
  readonly groundKey: string;
  /** Kind of plants; those that suit the ground when absent. */
  readonly growth?: string;
  readonly groundUniforms: Readonly<Record<string, THREE.IUniform>>;
  readonly cover: number;
  readonly coverSize: number;
  readonly trees?: TreeSettings;
  readonly front?: FrontSettings;
  readonly carpet: StoneCarpet | undefined;
  readonly sheets: StoneSheeting | undefined;
  readonly physical: boolean;
  readonly tier: QualityTier;
}

/** Identity of a placed scene: where it stands and a sample of its shape. */
function sceneKey({ stones, ground, tier }: DressingPlan): string {
  let hash = 2166136261;
  for (const { geometry, matrixWorld } of stones) {
    const { array } = geometry.getAttribute('position');
    for (let index = 0; index < array.length; index += 1) {
      hash = Math.imul(hash ^ Math.round(array[index] * 1e4), 16777619);
    }
    for (const value of matrixWorld.elements) {
      hash = Math.imul(hash ^ Math.round(value * 1e4), 16777619);
    }
  }
  return `${hash >>> 0}:${stones.length}:${tier.rays}:${ground.heightAt(1.7, 0.9).toFixed(4)}`;
}

/**
 * Bakes occlusion and plants moss and ground cover after a stone is rebuilt.
 * The work runs in short slices, so dragging a control stays smooth.
 */
export class StageDressing {
  /** Moss, which turns with the stones. */
  public readonly growth = new THREE.Group();
  /** Plants and litter, which stay with the floor. */
  public readonly cover = new THREE.Group();
  private timer = 0;
  private readonly waiting: (() => void)[] = [];
  private occlusion: { key: string; values: Float32Array[] } | null = null;

  public constructor() {
    this.growth.name = DRESSING_NAME;
    this.cover.name = DRESSING_NAME;
  }

  public dress(plan: DressingPlan): void {
    this.cancel();
    const key = sceneKey(plan);
    const ready = this.occlusion?.key === key;
    if (ready) {
      this.applyOcclusion(plan.stones);
    } else {
      this.clear();
    }
    const work = this.work(plan, key);
    this.timer = globalThis.setTimeout(() => this.run(work), ready ? 0 : SETTLE_MS);
  }

  /** Whether everything asked for is on stage. */
  public get settled(): boolean {
    return this.timer === 0;
  }

  /** Resolves when the work under way is done or cancelled. */
  public whenSettled(): Promise<void> {
    return this.settled ? Promise.resolve() : new Promise((resolve) => this.waiting.push(resolve));
  }

  public cancel(): void {
    clearTimeout(this.timer);
    this.finish();
  }

  public clear(): void {
    for (const child of [...this.growth.children, ...this.cover.children]) {
      child.removeFromParent();
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
        (child.material as THREE.Material).dispose();
        child.customDepthMaterial?.dispose();
      }
    }
  }

  public dispose(): void {
    this.cancel();
    this.clear();
  }

  private finish(): void {
    this.timer = 0;
    for (const resolve of this.waiting.splice(0)) {
      resolve();
    }
  }

  private run(work: Generator<void, void>, waited = 0): void {
    const end = performance.now() + Math.max(SLICE_MS, waited * SLICE_SHARE);
    while (performance.now() < end) {
      if (work.next().done) {
        this.finish();
        return;
      }
    }
    const paused = performance.now();
    this.timer = globalThis.setTimeout(() => this.run(work, performance.now() - paused), 0);
  }

  private *work(plan: DressingPlan, key: string): Generator<void, void> {
    const { stones, ground, carpet, tier, physical } = plan;
    if (this.occlusion?.key !== key) {
      const { reach, reachLimits } = DRESSING_CONFIG.occlusion;
      const placed = stones.map(({ geometry, matrixWorld }) => ({ geometry, matrix: matrixWorld }));
      const values = yield* bakeOcclusion(placed, {
        rays: tier.rays,
        reach: THREE.MathUtils.clamp(ground.reach * reach, ...reachLimits),
        groundAt: (x, z) => ground.heightAt(x, z)
      });
      this.occlusion = { key, values };
      this.applyOcclusion(stones);
    }

    const planted: { list: SprigList; style: SprigStyle; parent: THREE.Group }[] = [];
    if (carpet && carpet.cover > 0 && carpet.thickness >= DRESSING_CONFIG.moss.frondThreshold) {
      const bodies = stones.map(({ geometry, matrix }) => ({ geometry, matrix }));
      const { cushion, fringe, leaves, twigs } = yield* scatterMoss(bodies, carpet, tier.fronds, plan.sheets);
      const parent = this.growth;
      planted.push(
        { list: cushion, style: { shape: 'tuft', physical }, parent },
        { list: fringe, style: { shape: 'tuft', physical, castShadow: true }, parent },
        { list: leaves, style: { shape: 'leaf', physical, castShadow: true }, parent },
        { list: twigs, style: { shape: 'twig', physical, castShadow: true }, parent }
      );
    }
    const layers = plan.cover > 0 ? this.layersOf(plan) : [];
    for (const [index, layer] of layers.entries()) {
      const list = yield* scatterCover(
        layer,
        ground,
        { amount: plan.cover * tier.cover, size: plan.coverSize },
        index
      );
      planted.push({
        list,
        parent: this.cover,
        style: {
          shape: layer.shape,
          physical,
          castShadow: layer.castShadow,
          ...(holdsSnow(layer.shape) && { snow: plan.trees?.snow ?? 0 }),
          ground: { uniforms: plan.groundUniforms, tint: layer.tint }
        }
      });
    }
    const { trees, front } = plan;
    if ((trees?.amount ?? 0) > 0 || (front?.amount ?? 0) > 0) {
      const { near, far } = trees === undefined ? { near: new SprigList(), far: new SprigList() } : yield* scatterTrees(ground, trees);
      const shared = { physical, snow: trees?.snow ?? 0, standing: true };
      if (front !== undefined && front.amount > 0) {
        const framing = scatterFront(ground, front);
        planted.push(
          { list: framing.trees, style: { ...shared, shape: 'nearFir', castShadow: true }, parent: this.cover },
          ...[...framing.brush].map(([shape, list]) => ({
            list, style: { shape, physical, castShadow: true, standing: true, ...(holdsSnow(shape) && { snow: shared.snow * DRESSING_CONFIG.front.scrub.snow }) }, parent: this.cover
          }))
        );
      }
      planted.push(
        { list: near, style: { ...shared, shape: 'fir', castShadow: true }, parent: this.cover },
        { list: far, style: { ...shared, shape: 'farFir' }, parent: this.cover }
      );
    }
    this.clear();
    for (const { list, style, parent } of planted) {
      if (list.count > 0) {
        parent.add(createSprigMesh(list, style));
      }
    }
  }

  private layersOf({ growth = GROUND_GROWTH, groundKey }: DressingPlan): readonly CoverLayer[] {
    return growth === GROUND_GROWTH
      ? (DRESSING_CONFIG.cover[groundKey] ?? [])
      : DRESSING_CONFIG.growths[growth].layers;
  }

  private applyOcclusion(stones: readonly THREE.Mesh[]): void {
    stones.forEach(({ geometry }, index) => {
      const values = this.occlusion?.values[index];
      if (values !== undefined) {
        geometry.setAttribute('stoneOcclusion', new THREE.BufferAttribute(values, 1));
      }
    });
  }
}
