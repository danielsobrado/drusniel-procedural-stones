import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { parse } from 'yaml';

const CONFIGURATIONS = [
  { source: 'config/lab.yaml', output: 'src/config/lab.generated.json' },
  { source: 'config/fractured-rocks.yaml', output: 'src/config/fractured-rocks.generated.json' },
  { source: 'config/rock-textures.yaml', output: 'src/config/rock-textures.generated.json' },
  { source: 'config/faceted-rocks.yaml', output: 'src/config/faceted-rocks.generated.json' },
  { source: 'config/formations.yaml', output: 'src/config/formations.generated.json' },
  { source: 'config/crystals.yaml', output: 'src/config/crystals.generated.json' },
  { source: 'config/massings.yaml', output: 'src/config/massings.generated.json' },
  { source: 'config/looks.yaml', output: 'src/config/looks.generated.json' },
  { source: 'config/massif.yaml', output: 'src/config/massif.generated.json' },
  { source: 'config/dressing.yaml', output: 'src/config/dressing.generated.json' },
  { source: 'config/pieces.yaml', output: 'src/config/pieces.generated.json' },
  { source: 'config/materials.yaml', output: 'src/config/materials.generated.json' },
  { source: 'config/rubble.yaml', output: 'src/config/rubble.generated.json' },
  { source: 'config/mining.yaml', output: 'src/config/mining.generated.json' },
  { source: 'config/carving.yaml', output: 'src/config/carving.generated.json' },
  { source: 'config/export.yaml', output: 'src/config/export.generated.json' },
  { source: 'config/pack.yaml', output: 'src/config/pack.generated.json' },
  { source: 'config/cliffs.yaml', output: 'src/config/cliffs.generated.json' },
  { source: 'config/library.yaml', output: 'src/config/library.generated.json' },
  { source: 'config/walk.yaml', output: 'src/config/walk.generated.json' },
  { source: 'config/settlement.yaml', output: 'src/config/settlement.generated.json' },
  { source: 'config/performance.yaml', output: 'src/config/performance.generated.json' },
  { source: 'config/interface.yaml', output: 'src/config/interface.generated.json' },
  { source: 'config/worlds.yaml', output: 'src/config/worlds.generated.json' },
  { source: 'config/ambience.yaml', output: 'src/config/ambience.generated.json' },
  { source: 'config/snow.yaml', output: 'src/config/snow.generated.json' },
  { source: 'config/splats.yaml', output: 'src/config/splats.generated.json' },
  { source: 'config/caves.yaml', output: 'src/config/caves.generated.json' },
  { source: 'config/credits.yaml', output: 'src/config/credits.generated.json' }
];

const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(scriptDirectory, '..');
const checkOnly = process.argv.includes('--check');

async function render(source) {
  const config = parse(await readFile(resolve(repositoryRoot, source), 'utf8'));
  if (typeof config !== 'object' || config === null) {
    throw new Error(`${source} must contain an object.`);
  }
  return `${JSON.stringify(config, null, 2)}\n`;
}

async function check(output, expected) {
  let actual;
  try {
    actual = await readFile(resolve(repositoryRoot, output), 'utf8');
  } catch {
    throw new Error(`${output} is missing. Run npm run generate:config.`);
  }
  // Git may check files out with the line endings of Windows.
  if (actual.replaceAll('\r\n', '\n') !== expected) {
    throw new Error(`${output} is stale. Run npm run generate:config and commit the result.`);
  }
}

for (const { source, output } of CONFIGURATIONS) {
  const expected = await render(source);
  if (checkOnly) {
    await check(output, expected);
  } else {
    await writeFile(resolve(repositoryRoot, output), expected, 'utf8');
  }
}

// Last, for it covers the files written above.
await import('./generate-version.mjs');
