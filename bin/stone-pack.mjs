#!/usr/bin/env node
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { parseArgs } from 'node:util';
import { createRockRecipe } from '../package-dist/presets.js';
import { bakeRockPack, rockPackKey } from '../package-dist/pack.js';

const USAGE = `stone-pack [--out folder] [--simplify metres] [--hashed] <recipe.json or preset>...

Bakes recipes into rock packs that load without building anything.
  --out       folder for the packs, "." by default
  --simplify  metres the nearest level may move when triangles are dropped
  --hashed    put the key of a pack into its name, and skip packs that are there already`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { out: { type: 'string', default: '.' }, simplify: { type: 'string' }, hashed: { type: 'boolean', default: false } }
});

if (positionals.length === 0) {
  console.error(USAGE);
  process.exit(1);
}

const options = values.simplify === undefined ? {} : { simplify: Number(values.simplify) };
await mkdir(values.out, { recursive: true });
for (const source of positionals) {
  const isFile = source.endsWith('.json');
  const recipe = isFile ? JSON.parse(await readFile(source, 'utf8')) : createRockRecipe(source);
  const name = isFile ? basename(source).replace(/(\.stone)?\.json$/, '') : source;
  const file = join(values.out, `${name}${values.hashed ? `-${await rockPackKey(recipe, options)}` : ''}.glb`);
  if (values.hashed && (await readFile(file).then(() => true, () => false))) {
    console.log(`${file} is up to date`);
    continue;
  }
  const pack = await bakeRockPack(recipe, options);
  await writeFile(file, pack);
  console.log(`${file} ${(pack.length / 1e6).toFixed(2)} MB`);
}
