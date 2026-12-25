#!/usr/bin/env node
/**
 * Round 2 WebGPU & Cold-Compile Benchmark Runner (Parts B & C of docs/webgpu-performance.md).
 *
 * Usage:
 *   node tools/performance/webgpu-round2.mjs [--packs <dir>] [--out <dir>] [--rounds 6] [--frames 60]
 *
 * - Runs Part B (Round 1 disagreements) and Part C1/C2 (single-layer subtraction on identical meshes)
 *   interleaved across >= 5 rounds with >= 60 frames each, while logging GPU clocks & P-states via nvidia-smi.
 * - Runs Part C3 (true cold compile times) by spawning a fresh Chrome instance with
 *   --disable-gpu-shader-disk-cache for each preset on both WebGL2 and WebGPU.
 */
import { createServer } from 'vite';
import { spawn } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync, mkdtempSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createRockRecipe } from '../../package-dist/presets.js';
import { bakeRockPack } from '../../package-dist/pack.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '../..');

const { values } = parseArgs({
  options: {
    packs: { type: 'string', default: '' },
    out: { type: 'string', default: join(REPO, 'docs/performance/round-2/webgpu-recheck') },
    rounds: { type: 'string', default: '6' },
    frames: { type: 'string', default: '60' },
    warmup: { type: 'string', default: '12' },
    chrome: { type: 'string', default: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' },
    'skip-cold': { type: 'boolean', default: false }
  }
});

const packsDir = values.packs || mkdtempSync(join(tmpdir(), 'stone-r2-packs-'));
const outDir = resolve(values.out);
await mkdir(packsDir, { recursive: true });
await mkdir(outDir, { recursive: true });

const NEEDED_PACKS = [
  { id: 'canyon-wall', preset: 'canyon-wall' },
  { id: 'winter-camp', preset: 'winter-camp' },
  { id: 'moss-blanket', preset: 'moss-blanket' },
  { id: 'moorland-tor', preset: 'moorland-tor' },
  { id: 'moss-terrace', preset: 'moss-terrace' },
  { id: 'crystal-hollow', preset: 'crystal-hollow' },
  { id: 'ember-sands', preset: 'ember-sands' },
  { id: 'garden-pebble', preset: 'garden-pebble' },
  { id: 'painted-boulder', preset: 'painted-boulder' },
  { id: 'copper-outcrop', preset: 'copper-outcrop' },
  { id: 'obsidian-field', preset: 'obsidian-field' },
  { id: 'glacier-field', preset: 'glacier-field' },
  { id: 'snow-pass', preset: 'snow-pass' },
  { id: 'red-basin', preset: 'red-basin' },
  { id: 'hero-cliff', preset: 'hero-cliff' },
  {
    id: 'detail-3',
    preset: 'alpine-granite-block',
    overrides: { levels: [{ detail: 1, reach: 0 }], stages: { strata: { params: { detail: 3 } } } },
    options: { simplify: 0 }
  },
  {
    id: 'detail-6',
    preset: 'alpine-granite-block',
    overrides: { levels: [{ detail: 1, reach: 0 }], stages: { strata: { params: { detail: 6 } } } },
    options: { simplify: 0 }
  }
];

for (const item of NEEDED_PACKS) {
  const file = join(packsDir, `${item.id}.glb`);
  if (!existsSync(file)) {
    console.log(`Baking missing pack ${item.id}...`);
    const recipe = item.overrides ? createRockRecipe(item.preset, item.overrides) : createRockRecipe(item.preset);
    const bytes = await bakeRockPack(recipe, item.options ?? {});
    await writeFile(file, bytes);
  }
}

let currentResolve = null;

const server = await createServer({
  root: REPO,
  configFile: join(REPO, 'vite.config.ts'),
  logLevel: 'warn',
  server: { port: 0, host: '127.0.0.1' },
  plugins: [
    {
      name: 'round2-bench-middleware',
      configureServer(srv) {
        srv.middlewares.use(async (req, res, next) => {
          if (!req.url) return next();
          const urlPath = req.url.split('?')[0];
          if (urlPath === '/__progress' && req.method === 'POST') {
            let body = '';
            req.on('data', (c) => (body += c));
            req.on('end', () => {
              console.log(body);
              res.end('ok');
            });
            return;
          }
          if (urlPath === '/__result' && req.method === 'POST') {
            let body = '';
            req.on('data', (c) => (body += c));
            req.on('end', () => {
              res.end('ok');
              const fn = currentResolve;
              currentResolve = null;
              fn?.(JSON.parse(body));
            });
            return;
          }
          if (urlPath.startsWith('/__packs/')) {
            const file = urlPath.slice('/__packs/'.length);
            try {
              const data = await readFile(join(packsDir, file));
              res.setHeader('Content-Type', 'application/octet-stream');
              res.end(data);
            } catch {
              res.statusCode = 404;
              res.end('Not found');
            }
            return;
          }
          next();
        });
      }
    }
  ]
});

await server.listen();
const { port } = server.httpServer.address();
const baseUrl = `http://127.0.0.1:${port}/tools/performance/webgpu-round2.html`;

async function runChromePage(query, timeoutMs = 300_000) {
  const profileDir = mkdtempSync(join(tmpdir(), 'stone-r2-chrome-'));
  const resultPromise = new Promise((resolveFn) => {
    currentResolve = resolveFn;
  });
  const child = spawn(
    values.chrome,
    [
      '--headless=new',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-gpu-sandbox',
      '--ignore-gpu-blocklist',
      '--enable-unsafe-webgpu',
      '--disable-gpu-shader-disk-cache',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--force_high_performance_gpu',
      '--window-size=1280,720',
      `--user-data-dir=${profileDir}`,
      `${baseUrl}?${query}`
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] }
  );
  const timer = setTimeout(() => {
    const fn = currentResolve;
    currentResolve = null;
    fn?.({ fatalError: `TIMEOUT after ${timeoutMs}ms` });
  }, timeoutMs);
  const result = await resultPromise;
  clearTimeout(timer);
  try {
    child.kill();
  } catch {}
  await new Promise((r) => setTimeout(r, 300));
  try {
    await rm(profileDir, { recursive: true, force: true });
  } catch {}
  return result;
}

// Start nvidia-smi clock logger during Part B & Part C1/C2
const smiLines = [];
const smi = spawn('nvidia-smi', [
  '--query-gpu=timestamp,clocks.gr,clocks.mem,pstate,temperature.gpu,power.draw',
  '--format=csv',
  '-l',
  '1'
]);
smi.stdout.on('data', (chunk) => {
  for (const line of chunk.toString().split(/\r?\n/)) {
    if (line.trim()) smiLines.push(line.trim());
  }
});

console.log('=== Running Part B & Part C1/C2 (Interleaved WebGPU with nvidia-smi clock trace) ===');
const interleaved = await runChromePage(
  `mode=interleaved&rounds=${values.rounds}&frames=${values.frames}&warmup=${values.warmup}`,
  480_000
);
try {
  smi.kill();
} catch {}

// Parse nvidia-smi clock trace
const clockRows = smiLines
  .slice(1)
  .map((line) => line.split(',').map((s) => s.trim()))
  .filter((cols) => cols.length >= 6)
  .map(([timestamp, grMHz, memMHz, pstate, tempC, powerW]) => ({
    timestamp,
    grMHz: parseFloat(grMHz),
    memMHz: parseFloat(memMHz),
    pstate,
    tempC: parseFloat(tempC),
    powerW: parseFloat(powerW)
  }))
  .filter((r) => Number.isFinite(r.grMHz));

const grClocks = clockRows.map((r) => r.grMHz).sort((a, b) => a - b);
const clockSummary = {
  samples: clockRows.length,
  minGrMHz: grClocks[0] ?? null,
  medianGrMHz: grClocks[Math.floor((grClocks.length - 1) / 2)] ?? null,
  maxGrMHz: grClocks[grClocks.length - 1] ?? null,
  pstates: [...new Set(clockRows.map((r) => r.pstate))],
  maxTempC: clockRows.length ? Math.max(...clockRows.map((r) => r.tempC)) : null,
  maxPowerW: clockRows.length ? Math.max(...clockRows.map((r) => r.powerW)) : null
};
console.log('GPU clock summary during interleaved run:', JSON.stringify(clockSummary));

// PART C3: Cold compile times (fresh browser per preset with --disable-gpu-shader-disk-cache)
const COLD_PRESETS = [
  'garden-pebble',
  'painted-boulder',
  'moss-blanket',
  'moorland-tor',
  'hero-cliff',
  'canyon-wall',
  'red-basin',
  'copper-outcrop',
  'crystal-hollow',
  'obsidian-field',
  'ember-sands',
  'snow-pass',
  'moss-terrace',
  'glacier-field',
  'winter-camp'
];

const coldCompiles = [];
if (!values['skip-cold']) {
  console.log(`\n=== Running Part C3: Cold Compile Times (${COLD_PRESETS.length} presets × WebGL2 & WebGPU, fresh browser each) ===`);
  for (const preset of COLD_PRESETS) {
    const glRes = await runChromePage(`mode=cold-compile&api=webgl2&preset=${preset}`, 120_000);
    const gpuRes = await runChromePage(`mode=cold-compile&api=webgpu&preset=${preset}`, 120_000);
    coldCompiles.push({
      preset,
      webgl2CompileMs: glRes.compileMs ?? null,
      webgl2FirstFrameMs: glRes.firstFrameMs ?? null,
      webgpuCompileMs: gpuRes.compileMs ?? null,
      webgpuFirstFrameMs: gpuRes.firstFrameMs ?? null,
      webgl2Card: glRes.card ?? null,
      webgpuCard: gpuRes.card ?? null,
      error: glRes.fatalError || gpuRes.fatalError || null
    });
    console.log(
      `  ${preset.padEnd(20)} WebGL2=${(glRes.compileMs ?? -1).toFixed(1).padStart(7)}ms  WebGPU=${(gpuRes.compileMs ?? -1).toFixed(1).padStart(6)}ms`
    );
  }
}

await server.close();

const combined = {
  generatedAt: new Date().toISOString(),
  interleaved,
  gpuClocks: { summary: clockSummary, rawCsv: smiLines },
  coldCompiles
};

await writeFile(join(outDir, 'webgpu-round2.json'), JSON.stringify(combined, null, 2), 'utf8');
await writeFile(join(outDir, 'gpu-clocks.csv'), smiLines.join('\n') + '\n', 'utf8');
console.log(`Saved Round 2 WebGPU/Cold-Compile results to ${outDir}`);
