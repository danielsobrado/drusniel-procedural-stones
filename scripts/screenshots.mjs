/**
 * The reference pictures of this version: screenshots/<minor version>/<scene>.jpg, each with a <scene>.md that says how to
 * take it again. Scenes are the rows of screenshots/scenes.json; `npm run screenshots -- scene...` takes only those.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
const ROOT = fileURLToPath(new URL('../', import.meta.url)), at = (path) => `${ROOT}/${path}`;
const SIZE = { width: 1920, height: 1080 };
const scenes = JSON.parse(readFileSync(at('screenshots/scenes.json'), 'utf8'));
const wanted = process.argv.slice(2).length > 0 ? process.argv.slice(2) : Object.keys(scenes);
const unknown = wanted.filter((id) => !scenes[id]);
if (unknown.length > 0) throw new Error(`No such scenes: ${unknown.join(', ')}`);
// The version the README tells of; patch versions share a folder.
const version = /^## V(\d+\.\d+)/mu.exec(readFileSync(at('README.md'), 'utf8'))?.[1] ?? JSON.parse(readFileSync(at('package.json'), 'utf8')).version.split('.').slice(0, 2).join('.');
const git = (...words) => execFileSync('git', words, { cwd: ROOT, encoding: 'utf8' }).trim();
const commit = `${git('rev-parse', '--short=9', 'HEAD')}${git('status', '--porcelain', '--', 'src', 'config') ? ' with changes not yet committed' : ''}`;
const folder = at(`screenshots/${version}`);

const guide = (id, { shows, shot }, byHand) => `# ${id}

![${shows}](${id}.jpg)

${shows}.

Version ${version}, commit ${commit}, ${SIZE.width} × ${SIZE.height}, drawn by ${DRAWN_BY}.

Take it again:

\`\`\`sh
npm run screenshots -- ${id}
\`\`\`

By hand: ${byHand}

\`\`\`json
${JSON.stringify(shot, null, 2)}
\`\`\`
`;

const DRAWN_BY = 'the Lab\'s WebGL renderer at high quality';
const BY_HAND = 'open the Lab (`npm run dev`) and choose this preset.';
// Playwright is not a dependency of this package.
const { chromium } = await import(process.env.PLAYWRIGHT ?? 'playwright');
const server = await (await createServer({ root: ROOT, logLevel: 'silent', server: { host: '127.0.0.1', port: 0, hmr: false } })).listen();
const browser = await chromium.launch({ channel: 'chromium', args: ['--ignore-gpu-blocklist', '--enable-gpu', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : [])] });
const HIDE_PANELS = 'body * { visibility: hidden !important } canvas { visibility: visible !important; position: fixed !important; inset: 0 !important; width: 100vw !important; height: 100vh !important; z-index: 99999 }';
const take = async ({ preset }) => {
  const page = await browser.newPage({ viewport: SIZE });
  try {
    await page.goto(server.resolvedUrls.local[0]);
    await page.waitForFunction(() => window.stoneLab, null, { timeout: 60_000 });
    await page.waitForTimeout(1500);
    await page.evaluate((key) => document.querySelector(`[data-preset="${key}"]`).click(), preset);
    await page.waitForTimeout(1000);
    await page.waitForFunction(() => window.stoneLab.settled ?? true, null, { timeout: 120_000 });
    await page.addStyleTag({ content: HIDE_PANELS });
    await page.evaluate(({ width, height }) => {
      const { renderer: lab } = window.stoneLab;
      lab.camera.clearViewOffset();
      lab.renderer.setSize(width, height, false);
      lab.camera.aspect = width / height;
      lab.camera.updateProjectionMatrix();
    }, SIZE);
    await page.waitForTimeout(2500);
    return await page.screenshot({ type: 'jpeg', quality: 88 });
  } finally { await page.close(); }
};
const close = async () => { await browser.close(); await server.close(); };

mkdirSync(folder, { recursive: true });
const failed = [];
try {
  for (const id of wanted) {
    try {
      writeFileSync(`${folder}/${id}.jpg`, await take(scenes[id].shot));
      writeFileSync(`${folder}/${id}.md`, guide(id, scenes[id], BY_HAND));
      console.log('took', id);
    } catch (error) { failed.push(id); console.error('FAILED', id, error.message.split('\n')[0]); }
  }
} finally { await close(); }
if (failed.length > 0) process.exitCode = 1;
