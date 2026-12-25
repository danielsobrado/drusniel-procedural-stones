import * as THREE from 'three';
import { PMREMGenerator as WebGPUPMREMGenerator, WebGPURenderer } from 'three/webgpu';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  createPackedRock,
  createRockMaterial,
  loadRockPack,
  UrlTextures,
  type RockPack
} from '/src/library/three/index.ts';
import { createRockNodeMaterial } from '/src/library/webgpu/index.ts';
import type { RockRecipe } from '/src/library/RockRecipe.ts';

interface Stats {
  median: number;
  mean: number;
  p95: number;
  min: number;
  max: number;
  spread: number;
}

function stats(values: readonly number[]): Stats {
  const valid = values.filter((v) => Number.isFinite(v) && v >= 0);
  if (valid.length === 0) return { median: 0, mean: 0, p95: 0, min: 0, max: 0, spread: 0 };
  const s = [...valid].sort((a, b) => a - b);
  const pick = (p: number) => s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))];
  return {
    median: pick(0.5),
    mean: s.reduce((a, b) => a + b, 0) / s.length,
    p95: pick(0.95),
    min: s[0],
    max: s[s.length - 1],
    spread: s[s.length - 1] - s[0]
  };
}

async function progress(msg: string): Promise<void> {
  console.log(msg);
  try {
    await fetch('/__progress', { method: 'POST', body: msg });
  } catch {}
}

function frameCamera(
  camera: THREE.PerspectiveCamera,
  sun: THREE.DirectionalLight,
  radius: number,
  height: number,
  multiplier = 1.65
): void {
  const reach = Math.max(radius, height, 0.5) * multiplier;
  const cy = height * 0.45;
  camera.position.set(0.55, 0.45, 1).normalize().multiplyScalar(reach);
  camera.position.y += cy;
  camera.near = Math.max(0.05, reach * 0.005);
  camera.far = Math.max(200, reach * 20);
  camera.lookAt(0, cy, 0);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);

  const extent = Math.max(radius, height, 2) * 2.2;
  sun.position.set(extent * 0.9, extent * 1.4, extent * 0.8);
  sun.shadow.camera.left = -extent;
  sun.shadow.camera.right = extent;
  sun.shadow.camera.top = extent;
  sun.shadow.camera.bottom = -extent;
  sun.shadow.camera.near = 0.5;
  sun.shadow.camera.far = extent * 5;
  sun.shadow.camera.updateProjectionMatrix();
}

function patchStage(
  recipe: RockRecipe,
  kind: string,
  patch: { enabled?: boolean; params?: Record<string, number> }
): RockRecipe {
  return {
    ...recipe,
    stages: recipe.stages.map((s) =>
      s.kind === kind
        ? {
            ...s,
            enabled: patch.enabled ?? s.enabled,
            params: patch.params ? { ...s.params, ...patch.params } : s.params
          }
        : s
    )
  };
}

async function fetchPack(id: string): Promise<RockPack> {
  const res = await fetch(`/__packs/${id}.glb`);
  if (!res.ok) throw new Error(`Failed to fetch pack ${id}: ${res.status}`);
  return loadRockPack(new Uint8Array(await res.arrayBuffer()));
}

async function runInterleavedWebGPU(rounds: number, frames: number, warmup: number) {
  const rawAdapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
  const adapterInfo = rawAdapter?.info
    ? {
        vendor: rawAdapter.info.vendor,
        architecture: rawAdapter.info.architecture,
        device: rawAdapter.info.device,
        description: rawAdapter.info.description
      }
    : null;

  const renderer = new WebGPURenderer({
    antialias: true,
    powerPreference: 'high-performance',
    trackTimestamp: true
  });
  await renderer.init();
  renderer.info.autoReset = false;
  renderer.setPixelRatio(1);
  renderer.setSize(1280, 720, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.85;
  renderer.shadowMap.enabled = true;
  document.body.appendChild(renderer.domElement);

  const backend = renderer.backend as unknown as { isWebGPUBackend?: boolean; device?: GPUDevice };
  const hasTimestamp = renderer.hasFeature('timestamp-query');
  const uncapturedErrors: string[] = [];
  backend?.device?.addEventListener('uncapturederror', (e: Event) => {
    uncapturedErrors.push(String((e as GPUUncapturedErrorEvent).error?.message ?? e));
  });

  const syncGPU = async () => {
    if (backend?.device) await backend.device.queue.onSubmittedWorkDone();
  };

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#283440');
  const pmrem = new WebGPUPMREMGenerator(renderer as never);
  const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.65;
  pmrem.dispose();

  const hemi = new THREE.HemisphereLight('#dbe9ff', '#6b6350', 1.0);
  const sun = new THREE.DirectionalLight('#fff1d8', 3.0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.normalBias = 0.04;
  scene.add(hemi, sun);

  const camera = new THREE.PerspectiveCamera(45, 1280 / 720, 0.05, 500);
  const textures = new UrlTextures('/');

  interface BenchCase {
    group: string;
    id: string;
    label: string;
    pack: RockPack;
    recipe: RockRecipe;
    multiplier: number;
    material?: THREE.Material;
    rock?: THREE.LOD;
    compileMs?: number;
    triangles?: number;
    drawCalls?: number;
    roundMedians: number[];
    roundP95s: number[];
    roundCpus: number[];
    allGpuSamples: number[];
  }

  async function runGroup(groupName: string, cases: BenchCase[]) {
    await progress(`[${groupName}] Pre-compiling ${cases.length} variants, then running ${rounds} interleaved rounds × ${frames} frames...`);
    // Build & precompile all variants once before interleaved rounds
    for (const c of cases) {
      c.material = createRockNodeMaterial(c.recipe, { textures });
      await textures.ready();
      c.rock = createPackedRock(c.pack, c.material);
      scene.add(c.rock);
      frameCamera(camera, sun, c.pack.info.radius, c.pack.info.height, c.multiplier);
      const tc0 = performance.now();
      await renderer.compileAsync(scene, camera);
      await syncGPU();
      c.compileMs = performance.now() - tc0;
      scene.remove(c.rock);
    }

    for (let r = 0; r < rounds; r++) {
      for (const c of cases) {
        scene.add(c.rock!);
        frameCamera(camera, sun, c.pack.info.radius, c.pack.info.height, c.multiplier);
        for (let i = 0; i < warmup; i++) {
          renderer.info.reset();
          renderer.render(scene, camera);
          if (hasTimestamp) await renderer.resolveTimestampsAsync('render');
          await syncGPU();
        }
        const gpus: number[] = [];
        const cpus: number[] = [];
        let tris = 0;
        let calls = 0;
        for (let i = 0; i < frames; i++) {
          renderer.info.reset();
          const t0 = performance.now();
          renderer.render(scene, camera);
          const tCpu = performance.now();
          tris = renderer.info.render.triangles;
          calls = renderer.info.render.drawCalls;
          const g = hasTimestamp ? ((await renderer.resolveTimestampsAsync('render')) ?? 0) : 0;
          await syncGPU();
          gpus.push(g);
          cpus.push(tCpu - t0);
        }
        scene.remove(c.rock!);
        const st = stats(gpus);
        c.roundMedians.push(st.median);
        c.roundP95s.push(st.p95);
        c.roundCpus.push(stats(cpus).median);
        c.allGpuSamples.push(...gpus);
        c.triangles = tris;
        c.drawCalls = calls;
      }
      await progress(
        `  [${groupName}] round ${r + 1}/${rounds}: ` +
          cases.map((c) => `${c.id}=${c.roundMedians[r].toFixed(3)}ms`).join(', ')
      );
    }

    const summary = cases.map((c) => {
      const roundStats = stats(c.roundMedians);
      const allStats = stats(c.allGpuSamples);
      return {
        group: c.group,
        id: c.id,
        label: c.label,
        compileMs: c.compileMs,
        triangles: c.triangles,
        drawCalls: c.drawCalls,
        roundMedians: c.roundMedians,
        medianMs: roundStats.median,
        roundSpreadMs: roundStats.spread,
        roundMinMs: roundStats.min,
        roundMaxMs: roundStats.max,
        p95Ms: stats(c.roundP95s).median,
        allFramesMedianMs: allStats.median,
        allFramesSpreadMs: allStats.spread,
        cpuMedianMs: stats(c.roundCpus).median
      };
    });

    for (const c of cases) {
      c.material?.dispose();
    }
    return summary;
  }

  // Load packs needed for Part B & Part C
  const [canyonPack, winterPack, mossPack, detail3Pack, detail6Pack, torPack, terracePack, crystalPack, emberPack] =
    await Promise.all([
      fetchPack('canyon-wall'),
      fetchPack('winter-camp'),
      fetchPack('moss-blanket'),
      fetchPack('detail-3'),
      fetchPack('detail-6'),
      fetchPack('moorland-tor'),
      fetchPack('moss-terrace'),
      fetchPack('crystal-hollow'),
      fetchPack('ember-sands')
    ]);

  const makeCase = (
    group: string,
    id: string,
    label: string,
    pack: RockPack,
    recipe: RockRecipe = pack.info.recipe,
    multiplier = 1.65
  ): BenchCase => ({
    group,
    id,
    label,
    pack,
    recipe,
    multiplier,
    roundMedians: [],
    roundP95s: [],
    roundCpus: [],
    allGpuSamples: []
  });

  // PART B: Disagreements from Round 1
  const partBCases = [
    makeCase('partB', 'canyon-wall', 'canyon-wall (1280×720, mult=1.65)', canyonPack, canyonPack.info.recipe, 1.65),
    makeCase('partB', 'canyon-wall-close', 'canyon-wall (1280×720, mult=1.55)', canyonPack, canyonPack.info.recipe, 1.55),
    makeCase('partB', 'winter-camp', 'winter-camp (1280×720, mult=1.65)', winterPack, winterPack.info.recipe, 1.65),
    makeCase('partB', 'winter-camp-close', 'winter-camp (1280×720, mult=1.55)', winterPack, winterPack.info.recipe, 1.55),
    makeCase('partB', 'moss-blanket', 'moss-blanket (1280×720, mult=1.65)', mossPack, mossPack.info.recipe, 1.65),
    makeCase('partB', 'moss-blanket-close', 'moss-blanket (1280×720, mult=1.50)', mossPack, mossPack.info.recipe, 1.50),
    makeCase('partB', 'detail-3', 'alpine-granite-block Detail 3 (320 tris)', detail3Pack, detail3Pack.info.recipe, 1.50),
    makeCase('partB', 'detail-6', 'alpine-granite-block Detail 6 (980 tris)', detail6Pack, detail6Pack.info.recipe, 1.50)
  ];
  const partB = await runGroup('Part B (Interleaved)', partBCases);

  // PART C1: Sheeting joints on identical moorland-tor mesh & camera
  const torRecipe = torPack.info.recipe;
  const partC1Cases = [
    makeCase('partC-joints', 'moorland-tor-full', 'moorland-tor WITH sheeting joints', torPack, torRecipe, 1.65),
    makeCase(
      'partC-joints',
      'moorland-tor-no-joints',
      'moorland-tor WITHOUT sheeting joints (same mesh & camera)',
      torPack,
      { ...torRecipe, archetype: 'cleft-crag' },
      1.65
    )
  ];
  const partCJoints = await runGroup('Part C1 (Joints)', partC1Cases);

  // PART C2: Removal ablation from full look on moss-terrace, crystal-hollow, ember-sands
  const terraceR = terracePack.info.recipe;
  const partCMossTerrace = await runGroup('Part C2 (moss-terrace)', [
    makeCase('moss-terrace', 'full', 'moss-terrace (full look)', terracePack, terraceR, 1.65),
    makeCase(
      'moss-terrace',
      'no-moss',
      'moss-terrace − moss',
      terracePack,
      patchStage(terraceR, 'moss-lichen', { params: { moss: 0, mossCoverage: 0 } }),
      1.65
    ),
    makeCase(
      'moss-terrace',
      'no-lichen',
      'moss-terrace − lichen',
      terracePack,
      patchStage(terraceR, 'moss-lichen', { params: { lichen: 0 } }),
      1.65
    ),
    makeCase(
      'moss-terrace',
      'no-growth',
      'moss-terrace − moss & lichen',
      terracePack,
      patchStage(terraceR, 'moss-lichen', { enabled: false }),
      1.65
    ),
    makeCase(
      'moss-terrace',
      'no-patina',
      'moss-terrace − patina',
      terracePack,
      patchStage(terraceR, 'patina', { enabled: false }),
      1.65
    ),
    makeCase(
      'moss-terrace',
      'no-scan',
      'moss-terrace − triplanar scan',
      terracePack,
      patchStage(terraceR, 'texture', { enabled: false }),
      1.65
    )
  ]);

  const crystalR = crystalPack.info.recipe;
  const partCCrystalHollow = await runGroup('Part C2 (crystal-hollow)', [
    makeCase('crystal-hollow', 'full', 'crystal-hollow (full look)', crystalPack, crystalR, 1.65),
    makeCase('crystal-hollow', 'no-ore', 'crystal-hollow − ore (crystal)', crystalPack, { ...crystalR, material: null }, 1.65),
    makeCase('crystal-hollow', 'no-joints', 'crystal-hollow − sheeting joints', crystalPack, { ...crystalR, archetype: 'cleft-crag' }, 1.65),
    makeCase('crystal-hollow', 'no-patina', 'crystal-hollow − patina', crystalPack, patchStage(crystalR, 'patina', { enabled: false }), 1.65),
    makeCase('crystal-hollow', 'no-scan', 'crystal-hollow − triplanar scan', crystalPack, patchStage(crystalR, 'texture', { enabled: false }), 1.65)
  ]);

  const emberR = emberPack.info.recipe;
  const partCEmberSands = await runGroup('Part C2 (ember-sands)', [
    makeCase('ember-sands', 'full', 'ember-sands (full look)', emberPack, emberR, 1.65),
    makeCase('ember-sands', 'no-ore', 'ember-sands − ore (emberSand)', emberPack, { ...emberR, material: null }, 1.65),
    makeCase('ember-sands', 'no-patina', 'ember-sands − patina', emberPack, patchStage(emberR, 'patina', { enabled: false }), 1.65),
    makeCase('ember-sands', 'no-dust', 'ember-sands − dust', emberPack, patchStage(emberR, 'dust', { enabled: false }), 1.65),
    makeCase('ember-sands', 'no-scan', 'ember-sands − triplanar scan', emberPack, patchStage(emberR, 'texture', { enabled: false }), 1.65)
  ]);

  for (const p of [canyonPack, winterPack, mossPack, detail3Pack, detail6Pack, torPack, terracePack, crystalPack, emberPack]) {
    p.dispose();
  }
  textures.dispose();
  envRT.dispose();
  renderer.dispose();

  return {
    mode: 'interleaved',
    timestamp: new Date().toISOString(),
    environment: {
      userAgent: navigator.userAgent,
      isWebGPU: Boolean(backend?.isWebGPUBackend),
      hasTimestamp,
      adapterInfo,
      rounds,
      framesPerRound: frames,
      warmupPerRound: warmup
    },
    partB,
    partCJoints,
    partCSubtracted: {
      'moss-terrace': partCMossTerrace,
      'crystal-hollow': partCCrystalHollow,
      'ember-sands': partCEmberSands
    },
    uncapturedErrors
  };
}

async function runSingleColdCompile(presetId: string, api: 'webgl2' | 'webgpu') {
  const pack = await fetchPack(presetId);
  const textures = new UrlTextures('/');
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#283440');
  const hemi = new THREE.HemisphereLight('#dbe9ff', '#6b6350', 1.0);
  const sun = new THREE.DirectionalLight('#fff1d8', 3.0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.normalBias = 0.04;
  scene.add(hemi, sun);
  const camera = new THREE.PerspectiveCamera(45, 1280 / 720, 0.05, 500);
  frameCamera(camera, sun, pack.info.radius, pack.info.height, 1.65);

  if (api === 'webgl2') {
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(1);
    renderer.setSize(1280, 720, false);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.85;
    renderer.shadowMap.enabled = true;
    document.body.appendChild(renderer.domElement);

    const gl = renderer.getContext() as WebGL2RenderingContext;
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const card = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.65;
    pmrem.dispose();

    const mat = createRockMaterial(pack.info.recipe, { packed: true, textures });
    await textures.ready();
    const rock = createPackedRock(pack, mat);
    scene.add(rock);

    const t0 = performance.now();
    await renderer.compileAsync(scene, camera);
    gl.finish();
    const compileMs = performance.now() - t0;

    const pixel = new Uint8Array(4);
    const tf0 = performance.now();
    renderer.render(scene, camera);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    const firstFrameMs = performance.now() - tf0;

    mat.dispose();
    pack.dispose();
    textures.dispose();
    envRT.dispose();
    renderer.dispose();
    return { presetId, api, card, compileMs, firstFrameMs };
  } else {
    const rawAdapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
    const card = rawAdapter?.info ? `${rawAdapter.info.vendor} (${rawAdapter.info.architecture})` : 'unknown';
    const renderer = new WebGPURenderer({ antialias: true, powerPreference: 'high-performance', trackTimestamp: true });
    await renderer.init();
    renderer.setPixelRatio(1);
    renderer.setSize(1280, 720, false);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.85;
    renderer.shadowMap.enabled = true;
    document.body.appendChild(renderer.domElement);

    const backend = renderer.backend as unknown as { device?: GPUDevice };
    const pmrem = new WebGPUPMREMGenerator(renderer as never);
    const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.65;
    pmrem.dispose();

    const mat = createRockNodeMaterial(pack.info.recipe, { textures });
    await textures.ready();
    const rock = createPackedRock(pack, mat);
    scene.add(rock);

    const t0 = performance.now();
    await renderer.compileAsync(scene, camera);
    if (backend?.device) await backend.device.queue.onSubmittedWorkDone();
    const compileMs = performance.now() - t0;

    const tf0 = performance.now();
    renderer.render(scene, camera);
    if (backend?.device) await backend.device.queue.onSubmittedWorkDone();
    const firstFrameMs = performance.now() - tf0;

    mat.dispose();
    pack.dispose();
    textures.dispose();
    envRT.dispose();
    renderer.dispose();
    return { presetId, api, card, compileMs, firstFrameMs };
  }
}

(async () => {
  const params = new URLSearchParams(location.search);
  const mode = params.get('mode') ?? 'interleaved';
  try {
    let result: unknown;
    if (mode === 'cold-compile') {
      const preset = params.get('preset') ?? 'moss-blanket';
      const api = (params.get('api') ?? 'webgl2') as 'webgl2' | 'webgpu';
      result = await runSingleColdCompile(preset, api);
    } else {
      const rounds = Number(params.get('rounds') ?? 6);
      const frames = Number(params.get('frames') ?? 60);
      const warmup = Number(params.get('warmup') ?? 12);
      result = await runInterleavedWebGPU(rounds, frames, warmup);
    }
    await fetch('/__result', { method: 'POST', body: JSON.stringify(result) });
  } catch (err) {
    const message = String((err as Error)?.stack ?? err);
    await progress(`FATAL: ${message}`);
    await fetch('/__result', { method: 'POST', body: JSON.stringify({ fatalError: message }) });
  }
})();
