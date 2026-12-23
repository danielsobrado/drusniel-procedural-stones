import * as THREE from 'three';
import { isFracturedRockId } from '../config/fracturedRockConfig';
import { PERFORMANCE_CONFIG } from '../config/performanceConfig';
import { LAB_TEXTURES } from '../stones/SurfaceMaps';
import { createStoneMaterial, type StoneAppearance } from '../stones/StoneMaterial';
import type { StoneStyle } from '../world/stones/StoneLayerShader';
import { buildStoneGeometry, type StoneBuildSettings } from '../stones/StonePipeline';
import { generateStoneFormMesh } from '../stones/StoneGeneration';
import type { StoneStageKind } from '../stones/StoneStages';

const FILL_DISTANCE = 1.5;
const SPREAD = 2.6;
const COPIES_DISTANCE = 1.9;

export interface BenchmarkRow {
  readonly group: 'detail' | 'layers' | 'copies';
  readonly label: string;
  readonly frameMs: number;
  readonly triangles: number;
  readonly buildMs?: number;
}

export interface BenchmarkInput {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly settings: StoneBuildSettings;
  readonly appearance: StoneAppearance;
}

interface LayerCase {
  readonly label: string;
  readonly style: StoneStyle;
  readonly stages: readonly StoneStageKind[];
  readonly floor: boolean;
}

/** Each case adds one feature to the case before it. */
const LAYER_CASES: readonly LayerCase[] = [
  { label: 'Stylised, palette only', style: 'stylised', stages: [], floor: false },
  { label: 'Physical shading', style: 'realistic', stages: [], floor: false },
  { label: '+ Texture', style: 'realistic', stages: ['texture'], floor: false },
  { label: '+ Moss and grain', style: 'realistic', stages: ['texture', 'grain'], floor: false },
  { label: '+ Cracks', style: 'realistic', stages: ['texture', 'grain', 'fissures'], floor: false },
  {
    label: '+ Veins',
    style: 'realistic',
    stages: ['texture', 'grain', 'fissures', 'minerals'],
    floor: false
  },
  {
    label: '+ Dust and snow',
    style: 'realistic',
    stages: ['texture', 'grain', 'fissures', 'minerals', 'dust', 'snow'],
    floor: false
  },
  {
    label: '+ Floor contact',
    style: 'realistic',
    stages: ['texture', 'grain', 'fissures', 'minerals', 'dust', 'snow'],
    floor: true
  }
];

const SURFACE_KINDS = new Set<StoneStageKind>([
  'texture',
  'patina',
  'grain',
  'minerals',
  'dust',
  'snow',
  'fissures',
  'paint'
]);

function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

/** Renders controlled cases off screen and times each one to completion. */
export class Benchmark {
  private readonly target = new THREE.WebGLRenderTarget(
    PERFORMANCE_CONFIG.benchmark.width,
    PERFORMANCE_CONFIG.benchmark.height,
    { samples: 4 }
  );
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(
    45,
    PERFORMANCE_CONFIG.benchmark.width / PERFORMANCE_CONFIG.benchmark.height,
    0.05,
    500
  );
  private readonly pixel = new Uint8Array(4);

  public constructor(private readonly input: BenchmarkInput) {
    const { environment, environmentIntensity } = input.scene;
    this.scene.environment = environment;
    this.scene.environmentIntensity = environmentIntensity;
    const sun = new THREE.DirectionalLight('#ffffff', 3);
    sun.position.set(3, 5, 4);
    this.scene.add(sun, new THREE.HemisphereLight('#ffffff', '#777777', 1));
  }

  /** Resolves with the rows measured so far when the signal aborts. */
  public async run(
    onProgress: (rows: readonly BenchmarkRow[]) => void,
    signal: AbortSignal
  ): Promise<BenchmarkRow[]> {
    const rows: BenchmarkRow[] = [];
    const record = async (row: BenchmarkRow): Promise<void> => {
      // A case cut short has no fair time.
      if (signal.aborted) {
        return;
      }
      rows.push(row);
      onProgress(rows);
      await nextFrame();
    };
    try {
      for (const detail of this.detailLevels()) {
        if (!signal.aborted) {
          await record(await this.measureDetail(detail, signal));
        }
      }
      for (const layerCase of LAYER_CASES) {
        if (!signal.aborted) {
          await record(await this.measureLayers(layerCase, signal));
        }
      }
      for (const count of PERFORMANCE_CONFIG.benchmark.instanceCounts) {
        if (!signal.aborted) {
          await record(await this.measureCopies(count, signal));
        }
      }
    } finally {
      this.target.dispose();
    }
    return rows;
  }

  private detailLevels(): readonly (number | undefined)[] {
    return !isFracturedRockId(this.input.settings.archetype)
      ? [undefined]
      : PERFORMANCE_CONFIG.benchmark.detailLevels;
  }

  private withDetail(detail: number | undefined): StoneBuildSettings {
    const { settings } = this.input;
    return detail === undefined
      ? settings
      : {
          ...settings,
          stages: settings.stages.map((stage) =>
            stage.kind === 'strata' ? { ...stage, params: { ...stage.params, detail } } : stage
          )
        };
  }

  private async measureDetail(
    detail: number | undefined,
    signal: AbortSignal
  ): Promise<BenchmarkRow> {
    const settings = this.withDetail(detail);
    const started = performance.now();
    const mesh = generateStoneFormMesh(settings);
    const buildMs = performance.now() - started;
    const triangles = mesh.metrics.triangleCount;
    const frameMs = await this.time(
      buildStoneGeometry(mesh, settings),
      this.input.appearance,
      mesh.metrics,
      1,
      signal
    );
    return {
      group: 'detail',
      label: detail === undefined ? 'Current stone' : `Detail ${detail}`,
      frameMs,
      triangles,
      buildMs
    };
  }

  private async measureLayers(
    { label, style, stages, floor }: LayerCase,
    signal: AbortSignal
  ): Promise<BenchmarkRow> {
    const { settings, appearance } = this.input;
    const mesh = generateStoneFormMesh(settings);
    const frameMs = await this.time(
      buildStoneGeometry(mesh, settings),
      {
        ...appearance,
        style,
        debugView: 'none',
        floor: floor ? appearance.floor : undefined,
        stages: appearance.stages.map((stage) =>
          SURFACE_KINDS.has(stage.kind) ? { ...stage, enabled: stages.includes(stage.kind) } : stage
        )
      },
      mesh.metrics,
      1,
      signal
    );
    return { group: 'layers', label, frameMs, triangles: mesh.metrics.triangleCount };
  }

  private async measureCopies(count: number, signal: AbortSignal): Promise<BenchmarkRow> {
    const { settings, appearance } = this.input;
    const mesh = generateStoneFormMesh(settings);
    const frameMs = await this.time(
      buildStoneGeometry(mesh, settings),
      appearance,
      mesh.metrics,
      count,
      signal
    );
    return {
      group: 'copies',
      label: `${count} ${count === 1 ? 'stone' : 'stones'}`,
      frameMs,
      triangles: mesh.metrics.triangleCount * count
    };
  }

  private async time(
    geometry: THREE.BufferGeometry,
    appearance: StoneAppearance,
    { height, footprintRadius }: { readonly height: number; readonly footprintRadius: number },
    count: number,
    signal: AbortSignal
  ): Promise<number> {
    const { renderer } = this.input;
    const { warmupFrames, frames } = PERFORMANCE_CONFIG.benchmark;
    const material = createStoneMaterial(appearance, LAB_TEXTURES);
    const side = Math.ceil(Math.sqrt(count));
    const meshes = Array.from({ length: count }, (_, index) => {
      const mesh = new THREE.Mesh(geometry, material);
      const spacing = footprintRadius * SPREAD;
      mesh.position.set(
        ((index % side) - (side - 1) / 2) * spacing,
        0,
        (Math.floor(index / side) - (side - 1) / 2) * spacing
      );
      return mesh;
    });
    this.scene.add(...meshes);
    const reach =
      count === 1
        ? Math.max(height, footprintRadius) * FILL_DISTANCE
        : side * footprintRadius * COPIES_DISTANCE;
    this.camera.position.set(0.5, 0.55, 1).normalize().multiplyScalar(reach);
    this.camera.position.y += height / 2;
    this.camera.lookAt(0, height / 2, 0);

    const draw = (): void => {
      renderer.setRenderTarget(this.target);
      renderer.render(this.scene, this.camera);
      // Reading a pixel back forces the GPU to finish the frame.
      renderer.readRenderTargetPixels(this.target, 0, 0, 1, 1, this.pixel);
      renderer.setRenderTarget(null);
    };
    let elapsed = 0;
    let measured = 0;
    let resumed = performance.now();
    for (let frame = 0; frame < warmupFrames + frames && !signal.aborted; frame += 1) {
      const started = performance.now();
      draw();
      const finished = performance.now();
      if (frame >= warmupFrames) {
        elapsed += finished - started;
        measured += 1;
      }
      if (finished - resumed > PERFORMANCE_CONFIG.benchmark.sliceMs) {
        await nextFrame();
        resumed = performance.now();
      }
    }
    this.scene.remove(...meshes);
    geometry.dispose();
    material.dispose();
    return elapsed / Math.max(1, measured);
  }
}
