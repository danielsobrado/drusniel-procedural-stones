import { execFile } from 'node:child_process';
import { cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { build } from 'vite';

const execFileAsync = promisify(execFile);
const scriptDirectory = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(scriptDirectory, '..');
const npmCommand = process.platform === 'win32'
  ? (process.env.ComSpec ?? 'cmd.exe')
  : 'npm';
const npmCommandPrefix = process.platform === 'win32'
  ? ['/d', '/s', '/c', 'npm.cmd']
  : [];
const temporaryRoot = await mkdtemp(join(tmpdir(), 'procedural-stone-package-'));

async function run(command, args, cwd) {
  try {
    return await execFileAsync(command, args, {
      cwd,
      maxBuffer: 10 * 1024 * 1024,
      windowsHide: true
    });
  } catch (error) {
    const stdout = typeof error?.stdout === 'string' ? error.stdout.trim() : '';
    const stderr = typeof error?.stderr === 'string' ? error.stderr.trim() : '';
    const details = [stdout, stderr].filter(Boolean).join('\n');
    throw new Error(`Command failed: ${command} ${args.join(' ')}${details ? `\n${details}` : ''}`);
  }
}

function runNpm(args, cwd) {
  return run(npmCommand, [...npmCommandPrefix, ...args], cwd);
}

try {
  const packDirectory = join(temporaryRoot, 'pack');
  const consumerDirectory = join(temporaryRoot, 'consumer');
  await mkdir(packDirectory, { recursive: true });
  await mkdir(consumerDirectory, { recursive: true });

  await runNpm(['pack', '--pack-destination', packDirectory], repositoryRoot);
  const filename = (await readdir(packDirectory)).find((name) => name.endsWith('.tgz'));
  if (filename === undefined) {
    throw new Error('npm pack did not produce a package tarball.');
  }

  const tarball = join(packDirectory, filename);
  await writeFile(
    join(consumerDirectory, 'package.json'),
    `${JSON.stringify({ private: true, type: 'module' }, null, 2)}\n`,
    'utf8'
  );
  await runNpm(
    ['install', '--ignore-scripts', '--no-audit', '--no-fund', '--no-package-lock', tarball],
    consumerDirectory
  );

  const consumerNodeModules = join(consumerDirectory, 'node_modules');
  const consumerThree = join(consumerNodeModules, 'three');
  await rm(consumerThree, { recursive: true, force: true });
  await cp(resolve(repositoryRoot, 'node_modules/three'), consumerThree, {
    recursive: true
  });

  const sourceTypes = resolve(repositoryRoot, 'node_modules/@types');
  const consumerTypes = join(consumerNodeModules, '@types');
  try {
    await readFile(resolve(sourceTypes, 'three/package.json'), 'utf8');
    await rm(consumerTypes, { recursive: true, force: true });
    await cp(sourceTypes, consumerTypes, {
      recursive: true
    });
  } catch {
    throw new Error('Local @types dependencies are required for the packed TypeScript consumer check.');
  }

  const smokeSource = `
import {
  createDefaultStoneAssetRecipe,
  createRockRecipe,
  generateRockLevels,
  normalizeRockRecipe,
  serializeRockRecipe,
  generateStone,
  generateStoneFromAssetRecipe
} from '@drusniel/procedural-stone';
import { createRockCollision } from '@drusniel/procedural-stone/collision';
import { bakeRockPack } from '@drusniel/procedural-stone/pack';
import { createRockNodeMaterial } from '@drusniel/procedural-stone/webgpu';
import { breakSolid, crackField, createBallisticAnimator, NO_DAMAGE, strikeRock } from '@drusniel/procedural-stone/mining';
import {
  createRock,
  createPackedRock,
  createStoneAssetGeometry,
  createStoneGeometry,
  loadRockPack
} from '@drusniel/procedural-stone/three';

const generated = generateStone({ archetype: 'boulder', seed: 5 });
if (generated.mesh.metrics.vertexCount <= 0) throw new Error('Core package generation failed.');
const asset = generateStoneFromAssetRecipe(createDefaultStoneAssetRecipe());
if (asset.surface.colors.length !== asset.mesh.metrics.vertexCount * 3) {
  throw new Error('Asset surface data is incomplete.');
}
const fractured = generateStone({ archetype: 'sandstone-strata-block', seed: 0, detail: 3 });
if (fractured.mesh.metrics.triangleCount !== 320) throw new Error('Fractured rock generation failed.');
const coreGeometry = createStoneGeometry(generated.mesh);
const assetGeometry = createStoneAssetGeometry(asset);
if (!assetGeometry.getAttribute('color')) throw new Error('Three asset geometry is missing color.');
coreGeometry.dispose();
assetGeometry.dispose();
const solid = { mesh: generated.mesh, material: 'granite', seed: 5, generation: 0 };
const strike = { point: [0, 0.6, 0.4], direction: [0, -0.6, -0.8], tool: 'hammer' };
const { damage } = strikeRock(solid, NO_DAMAGE, strike);
if (breakSolid(solid, { damage }).length < 2 || crackField(solid, damage) === undefined) {
  throw new Error('The rock does not break.');
}
const falling = createBallisticAnimator().begin({
  shards: breakSolid(solid, { damage }),
  blow: { strike },
  surroundings: [{ id: 'ground', shape: { kind: 'box', half: [5, 0.5, 5] }, pose: { position: [0, -0.5, 0], rotation: [0, 0, 0, 1] } }]
});
falling.step(0.05);
if (falling.pieces.length < 2) throw new Error('The pieces do not fall.');
const recipe = normalizeRockRecipe(JSON.parse(serializeRockRecipe(createRockRecipe('moss-blanket'))));
const [near, far] = generateRockLevels(recipe, [1, 0.4]);
if (createRockCollision(far).indices.length >= createRockCollision(near).indices.length) {
  throw new Error('Levels of detail do not get lighter.');
}
const rock = await createRock(recipe, { quality: 'low' });
await rock.ready;
if (rock.object.children.length === 0) throw new Error('The rock object is empty.');
rock.dispose();
const pack = await loadRockPack(await bakeRockPack(recipe));
if (createPackedRock(pack, createRockNodeMaterial(pack.info.recipe)).levels.length !== recipe.levels.length) {
  throw new Error('The rock pack lacks levels.');
}
pack.dispose();
`;
  const physicsSource = `
import { generateStone } from '@drusniel/procedural-stone';
import { breakSolid } from '@drusniel/procedural-stone/mining';
import { createRapierAnimator } from '@drusniel/procedural-stone/mining/physics';

const { mesh } = generateStone({ archetype: 'boulder', seed: 5 });
const strike = { point: [0, 0.6, 0.4], direction: [0, -0.6, -0.8], tool: 'hammer' };
const shards = breakSolid({ mesh, material: 'granite', seed: 5, generation: 0 }, { strike });
const animator = await createRapierAnimator();
const running = animator.begin({
  shards,
  blow: { strike },
  surroundings: [{ id: 'ground', shape: { kind: 'box', half: [9, 0.5, 9] }, pose: { position: [0, -0.5, 0], rotation: [0, 0, 0, 1] } }]
});
for (let frame = 0; frame < 600 && !running.settled; frame += 1) running.step(1 / 60);
if (!running.settled || shards.some(({ id }) => running.pose(id).position[1] < -0.1)) {
  throw new Error('The pieces do not come to rest on the ground.');
}
running.dispose();
`;
  await writeFile(join(consumerDirectory, 'smoke.mjs'), smokeSource.trimStart(), 'utf8');
  // Everything but the physics works without its engine, which is optional.
  const engine = join(consumerNodeModules, '@dimforge');
  await rm(engine, { recursive: true, force: true });
  await run(process.execPath, [join(consumerDirectory, 'smoke.mjs')], consumerDirectory);

  const typeSource = `
import {
  createDefaultStoneAssetRecipe,
  generateStone,
  generateStoneFromAssetRecipe,
  type StoneSurfaceData
} from '@drusniel/procedural-stone';
import { breakSolid, createBallisticAnimator, type BreakAnimator, type RockShard } from '@drusniel/procedural-stone/mining';
import {
  createStoneAssetGeometry,
  createStoneGeometry
} from '@drusniel/procedural-stone/three';

const generated = generateStone({ archetype: 'shard', seed: 274 });
createStoneGeometry(generated.mesh);
const asset = generateStoneFromAssetRecipe(createDefaultStoneAssetRecipe());
const surface: StoneSurfaceData = asset.surface;
createStoneAssetGeometry(asset);
void surface;
const shards: RockShard[] = breakSolid({ mesh: generated.mesh, material: 'basalt', seed: 1, generation: 0 });
void shards;
const animator: BreakAnimator = createBallisticAnimator();
void animator;
`;
  await writeFile(join(consumerDirectory, 'consumer.ts'), typeSource.trimStart(), 'utf8');
  await writeFile(
    join(consumerDirectory, 'tsconfig.json'),
    `${JSON.stringify({
      compilerOptions: {
        target: 'ES2022',
        module: 'NodeNext',
        moduleResolution: 'NodeNext',
        strict: true,
        noEmit: true,
        skipLibCheck: false
      },
      include: ['consumer.ts']
    }, null, 2)}\n`,
    'utf8'
  );
  await run(
    process.execPath,
    [resolve(repositoryRoot, 'node_modules/typescript/bin/tsc'), '--project', 'tsconfig.json'],
    consumerDirectory
  );

  // With its engine the physics works too. The engine's own types ask for disposable resources.
  await cp(resolve(repositoryRoot, 'node_modules/@dimforge'), engine, { recursive: true });
  await writeFile(join(consumerDirectory, 'physics.mjs'), physicsSource.trimStart(), 'utf8');
  await run(process.execPath, [join(consumerDirectory, 'physics.mjs')], consumerDirectory);
  const configuration = JSON.parse(await readFile(join(consumerDirectory, 'tsconfig.json'), 'utf8'));
  configuration.compilerOptions.lib = ['ES2022', 'DOM', 'DOM.Iterable', 'ESNext.Disposable'];
  configuration.include = ['physics.ts'];
  await writeFile(join(consumerDirectory, 'tsconfig.physics.json'), JSON.stringify(configuration), 'utf8');
  await writeFile(
    join(consumerDirectory, 'physics.ts'),
    `import type { BreakAnimator } from '@drusniel/procedural-stone/mining';
import { createRapierAnimator } from '@drusniel/procedural-stone/mining/physics';

export const animator: Promise<BreakAnimator> = createRapierAnimator({ gravity: 3.7 });
`,
    'utf8'
  );
  await run(
    process.execPath,
    [resolve(repositoryRoot, 'node_modules/typescript/bin/tsc'), '--project', 'tsconfig.physics.json'],
    consumerDirectory
  );

  // Nothing under public/ may travel with the code.
  const packaged = await readdir(join(consumerNodeModules, '@drusniel/procedural-stone'), {
    recursive: true
  });
  const assets = packaged.filter((name) => /\.(webp|png|jpe?g|exr|glb|ktx2)$/u.test(name));
  if (assets.length > 0) {
    throw new Error(`The package contains assets: ${assets.join(', ')}`);
  }

  const exampleDirectory = join(consumerDirectory, 'example');
  await cp(resolve(repositoryRoot, 'examples/three-rocks'), exampleDirectory, {
    recursive: true,
    filter: (source) => !source.includes('node_modules')
  });
  await run(
    process.execPath,
    [resolve(repositoryRoot, 'node_modules/typescript/bin/tsc'), '--project', 'tsconfig.json'],
    exampleDirectory
  );
  await build({ root: exampleDirectory, configFile: false, logLevel: 'error' });
  const bundled = await readdir(join(exampleDirectory, 'dist/assets'));
  if (!bundled.some((name) => name.startsWith('worker-'))) {
    throw new Error('The example was bundled without the worker.');
  }
  console.log('The packed package works in a separate project.');
} finally {
  await rm(temporaryRoot, { recursive: true, force: true });
}
