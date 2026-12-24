// Renders a picture of every library tile, detail piece and material from a running dev server, through the
// Lab's own renderer. Needs Playwright with Chromium, which is not a dependency.
// Usage: node scripts/render-thumbnails.mjs http://localhost:5173 [tile-id ...]
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

const SIZE = 224;
const QUALITY = 0.8;
const SETTLE_MS = 700;
const CLOSER = 0.8;
const TIMEOUT_MS = 180000;
const PORTRAITS = '/scripts/piece-portraits.js';

const [address, ...only] = process.argv.slice(2);
if (address === undefined) {
  throw new Error('Pass the address of a running dev server.');
}
const { chromium } = await import(process.env.PLAYWRIGHT ?? 'playwright');
const output = resolve(dirname(fileURLToPath(import.meta.url)), '../public/thumbnails');
await mkdir(output, { recursive: true });

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
});
const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
page.setDefaultTimeout(TIMEOUT_MS);
await page.goto(address);
await page.waitForFunction('window.stoneLab');
await page.evaluate(() => window.stoneLab.renderer.renderer.setAnimationLoop(null));
await page.waitForTimeout(SETTLE_MS * 4);

/** Draw the stage square, a little closer than the editor frames it. */
function capture({ size, quality, closer }) {
  const { renderer: lab } = window.stoneLab;
  const { renderer, camera, controls, canvas, scene } = lab;
  camera.clearViewOffset();
  camera.position.lerpVectors(controls.target, camera.position, closer);
  camera.lookAt(controls.target);
  camera.aspect = 1;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(2);
  renderer.setSize(size, size, false);
  renderer.render(scene, camera);
  const small = document.createElement('canvas');
  small.width = size;
  small.height = size;
  small.getContext('2d').drawImage(canvas, 0, 0, size, size);
  return small.toDataURL('image/webp', quality);
}

const wanted = (id) => only.length === 0 || only.includes(id);
const save = async (id, image) => {
  await writeFile(resolve(output, `${id}.webp`), Buffer.from(image.split(',')[1], 'base64'));
  console.log(id);
};

const portraits = await page.evaluateHandle((path) => import(path), PORTRAITS);
for (const key of await portraits.evaluate(({ PIECE_KEYS }) => PIECE_KEYS)) {
  if (wanted(`piece-${key}`)) {
    const picture = [key, SIZE, QUALITY];
    await save(`piece-${key}`, await portraits.evaluate(({ portrait }, options) => portrait(...options), picture));
  }
}

/** One boulder pictured in every material, on the palette of its host. */
const { materials } = parse(await readFile(resolve(dirname(fileURLToPath(import.meta.url)), '../config/materials.yaml'), 'utf8'));
const HOST_PALETTES = {
  granite: 'graniteGrey', sandstone: 'dryTan', limestone: 'limestone', basalt: 'basalt', obsidian: 'basalt', ice: 'coolBlue', salt: 'chalk',
  slate: 'alpineSlate', chalk: 'chalk', marble: 'chalk', quartzite: 'limestone', peridotite: 'weatheredTaupe', bogIron: 'ironSandstone'
};
for (const [key, { host = key }] of Object.entries(materials)) {
  if (!wanted(`material-${key}`)) {
    continue;
  }
  await page.evaluate(
    ([material, palette]) => {
      const { state, renderer } = window.stoneLab;
      state.resetProject();
      document.querySelector('[data-preset="quarry-granite"]').click();
      state.update('project', (draft) => {
        draft.archetype = 'alpine-granite-block';
        draft.seed = 2;
        draft.paletteKey = palette;
        draft.valueScale = 1.15;
        draft.surface.backdrop = 'charcoal';
        draft.floor = { ...draft.floor, key: 'plain', apron: 'plain', brightness: 0.12, relief: 0, cover: 0 };
        draft.stages.find(({ kind }) => kind === 'moss-lichen').enabled = false;
        draft.material = { ...draft.material, key: material, amount: 0.9, thickness: 1.5 };
      });
      renderer.controls.enableDamping = false;
    },
    [key, HOST_PALETTES[host] ?? 'graniteGrey']
  );
  await page.waitForTimeout(SETTLE_MS);
  await page.evaluate(() => window.stoneLab.rebuildPreview(window.stoneLab.state.state, true));
  await page.waitForFunction('window.stoneLab.settled');
  await save(`material-${key}`, await page.evaluate(capture, { size: SIZE, quality: QUALITY, closer: 0.6 }));
}

const tiles = await page.$$eval('[data-page] .tile', (elements) =>
  elements.map(({ dataset }) => ({ ...dataset }))
);
for (const { preset, archetype, model } of tiles) {
  const [kind, attribute, key] =
    preset !== undefined
      ? ['preset', 'preset', preset]
      : model !== undefined
        ? ['model', 'model', model]
        : ['form', 'archetype', archetype];
  const id = `${kind}-${key}`;
  if (!wanted(id)) {
    continue;
  }
  await page.evaluate(
    ([name, value, isPreset]) => {
      const { state, renderer } = window.stoneLab;
      if (!isPreset) {
        state.resetProject();
      }
      document.querySelector(`[data-${name}="${value}"]`).click();
      if (!isPreset) {
        // Base shapes are pictured alike, so that only their form differs.
        state.update('project', (draft) => {
          draft.mode = 'single';
          draft.surface.backdrop = 'charcoal';
          draft.floor.key = 'plain';
          draft.floor.apron = 'plain';
          draft.floor.brightness = 0.12;
          draft.floor.relief = 0;
        });
      }
      renderer.controls.enableDamping = false;
    },
    [attribute, key, preset !== undefined]
  );
  await page.waitForTimeout(SETTLE_MS);
  await page.evaluate(() => window.stoneLab.rebuildPreview(window.stoneLab.state.state, true));
  await page.waitForFunction('window.stoneLab.settled');
  const image = await page.evaluate(capture, { size: SIZE, quality: QUALITY, closer: CLOSER });
  await save(id, image);
}
await browser.close();
