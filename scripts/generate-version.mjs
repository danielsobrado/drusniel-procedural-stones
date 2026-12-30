/**
 * Names the state of the generators, so that a rock kept from an older one is never shown. `--check` fails when it is stale.
 * It covers what the entries below import, however far down: code, compiled configuration and the packages that are bundled.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUTPUT = 'src/config/generatorVersion.generated.ts';
/** What makes a stone, a rock and a pack. Materials, the page and the examples have no part in it. */
const ENTRIES = ['src/library/generateStone.ts', 'src/library/rockScene.ts', 'src/pack/bakePack.ts'];
/** Packages of the host's own choice: what it installs is not known here. */
const PEERS = ['three', '@dimforge/rapier3d-compat'];
const IMPORT = /\b(?:import|export)\s+(?!type\b)(?:[^'";]*?\bfrom\s+)?['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]/g;

const read = (path) => readFileSync(join(root, path), 'utf8').replaceAll('\r\n', '\n');

function resolved(from, target) {
  const path = posix.join(posix.dirname(from), target);
  const found = [path, `${path}.ts`, `${path}/index.ts`].find((name) => /\.\w+$/.test(name) && existsSync(join(root, name)));
  if (found === undefined) throw new Error(`${from} imports ${target}, which is not there.`);
  return found;
}

/** The files the entries reach, and the names of the packages. */
function generatorSources() {
  const [files, packages, queue] = [new Set(), new Set(), [...ENTRIES]];
  while (queue.length > 0) {
    const file = queue.pop();
    if (file === OUTPUT || files.has(file)) continue;
    files.add(file);
    if (!file.endsWith('.ts')) continue;
    for (const [, still, lazy] of read(file).matchAll(IMPORT)) {
      const target = still ?? lazy;
      if (target.startsWith('.')) queue.push(resolved(file, target));
      else packages.add(target.split('/').slice(0, target.startsWith('@') ? 2 : 1).join('/'));
    }
  }
  return { files: [...files].sort(), packages: [...packages].filter((name) => !PEERS.includes(name)).sort() };
}

const { files, packages } = generatorSources();
const { dependencies, devDependencies } = JSON.parse(read('package.json'));
const asked = { ...dependencies, ...devDependencies };
const hash = createHash('sha256');
for (const file of files) hash.update(file).update(read(file));
for (const name of packages) hash.update(`${name}@${asked[name]}`);
const text = `/** Made by scripts/generate-version.mjs from the generators' own source. */\nexport const GENERATOR_VERSION = '${hash.digest('hex').slice(0, 16)}';\n`;
if (!existsSync(join(root, OUTPUT)) || read(OUTPUT) !== text) {
  if (process.argv.includes('--check')) {
    console.error(`${OUTPUT} is stale. Run npm run generate:config and commit the result.`);
    process.exit(1);
  }
  writeFileSync(join(root, OUTPUT), text);
}
