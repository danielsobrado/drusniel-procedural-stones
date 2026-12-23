# Procedural Stone Lab

A deterministic rock generator (the library) and a realtime Three.js workshop for authoring with it (the Lab): boulders, carved stylised rocks, tors, cliffs, spires and basalt columns, with sculpting, growth, ground and a walking test.

**Live demo:** [danielsobrado.github.io/drusniel-procedural-stones](https://danielsobrado.github.io/drusniel-procedural-stones/)

**npm library:** [`@drusniel/procedural-stone`](#install-the-library), renderer-neutral geometry with an optional Three.js entry.

The headings below mark stages of the Lab, newest first. They are not npm versions. Each picture was rendered from the code of that stage.

## V0.4 formations, moss and a touch editor

- **Formations:** hero cliffs, spire groups, basalt columns and mossy ledges grown from one seed, with real clefts, ledges you can walk on and paving. Columns, heights, cleft depth, crown, erosion, ledge levels and more are sliders.
- **Growth and ground:** moss with thickness, lichen, stains, baked contact shade, grass, ferns and litter.
- **Carved rocks:** rolled bevels, cracks cut into the mesh, waists, leans and split blocks.
- **Editor:** rebuilt around touch, with sheets on phones, search, locks and randomise, compare, picture export and share links.

![V0.4: hero cliff in the editor, a mossy boulder and a carved collection](docs/images/v0-4-showcase.jpg)

<p align="center"><img src="docs/images/phone.jpg" alt="The Lab on a phone: hero cliff full screen, and a tor with its Shape sheet open" width="520"></p>

## V0.3 the rock workshop

Carved rock kernel, six looks (realistic, stylised, hand-painted, toon, low poly, clay), manual sculpting, a floor that reacts to the stones, a walking test on platforms cut from the current rock, and a performance screen.

![V0.3: the cracked rock collection in the editor, granite and a blue rock pile](docs/images/v0-3-showcase.jpg)

## V0.2 fractured rocks

Eleven fractured rock families and scanned surfaces from [drusniel-world-builder](https://github.com/danielsobrado/drusniel-world-builder), and tors composed from them.

![V0.2: alpine granite in the editor, a limestone tor and a sandstone ledge](docs/images/v0-2-showcase.jpg)

## V0.1 convex clipping

Six archetypes cut from convex solids through a fixed-order stage pipeline.

![V0.1: a mossy boulder in the editor, an outcrop and a cluster](docs/images/v0-1-showcase.jpg)

## Run

```bash
npm install
npm run dev
```

Then open the printed localhost URL. `npm run build` typechecks and produces `dist/`. `npm test` runs deterministic generation checks.

## Deploy the Lab to GitHub Pages

```bash
npm run deploy
```

The deploy command builds the Lab and publishes `dist/` to the `gh-pages` branch. In the repository's GitHub Pages settings, select **Deploy from a branch**, then choose `gh-pages` and `/ (root)`.

## Install the library

The Lab and the reusable engine live in one repository, but publish as a deliberately small package API:

```bash
npm install @drusniel/procedural-stone
```

Generate renderer-neutral typed arrays without browser globals or Three.js. Quality generation is enabled by default and can be disabled explicitly for cheaper generation:

```ts
import { generateStone } from '@drusniel/procedural-stone';

const stone = generateStone({
  archetype: 'boulder',
  seed: 913
});

console.log(stone.mesh.metrics.fingerprint);
```

Besides the six clipped archetypes, `archetype` accepts the fractured rocks listed in `FRACTURED_ROCK_IDS`. Seed `0` is the authored rock; any other seed is a sibling of it. `detail` sets the edge subdivisions, for levels of detail:

```ts
const near = generateStone({ archetype: 'alpine-granite-block', seed: 0 });
const far = generateStone({ archetype: 'alpine-granite-block', seed: 0, detail: 3 });
```

They return the same typed arrays as every other stone. `STONE_ARCHETYPE_IDS` still lists only the clipped archetypes; `STONE_FORM_IDS` lists both.

Recipes exported by the Lab are versioned and normalized defensively before generation. Explicit unknown recipe versions are rejected instead of being silently interpreted as V1:

```ts
import {
  generateStoneFromAssetRecipe,
  normalizeStoneAssetRecipe
} from '@drusniel/procedural-stone';

const recipe = normalizeStoneAssetRecipe(JSON.parse(savedRecipeJson));
const stone = generateStoneFromAssetRecipe(recipe);
console.log(stone.surface.colors);
```

Three.js support is isolated behind an optional adapter. Raw generation maps the renderer-neutral geometry channels directly:

```ts
import * as THREE from 'three';
import { generateStone } from '@drusniel/procedural-stone';
import { createStoneGeometry } from '@drusniel/procedural-stone/three';

const stone = generateStone({ archetype: 'shard', seed: 274 });
const mesh = new THREE.Mesh(createStoneGeometry(stone.mesh), material);
scene.add(mesh);
```

For a Lab asset recipe, `createStoneAssetGeometry` maps the palette, value scale, wetness, weathering, moss, lichen, bedding, and growth attributes onto the same geometry attribute layout used by the Lab:

```ts
import * as THREE from 'three';
import { generateStoneFromAssetRecipe } from '@drusniel/procedural-stone';
import { createStoneAssetGeometry } from '@drusniel/procedural-stone/three';

const stone = generateStoneFromAssetRecipe(savedRecipe);
const geometry = createStoneAssetGeometry(stone);
const material = new THREE.MeshLambertMaterial({ vertexColors: true });
scene.add(new THREE.Mesh(geometry, material));
```

The package does not yet expose the Lab's GLSL growth material. Moss, lichen, wetness sheen, and grain-specific shading need the future WebGPU/TSL material for visual parity, but the renderer-neutral asset output already contains the same surface attributes the Lab consumes.

Preset recipes are available from the root API or the `@drusniel/procedural-stone/presets` subpath.

For the same package version, archetype, seed, quality setting, and recipe stages, generation is deterministic. `StoneMeshMetrics.fingerprint` is intended for geometry regression checks. Serialized asset recipes start at version `1`; future incompatible recipe changes must use an explicit migration or a new supported version.

Use `npm run build:app` for the Lab, `npm run build:lib` for `package-dist/`, and `npm run pack:check` to run the full verification plus an actual installed-tarball JavaScript and TypeScript consumer check before publishing. `npm run release:npm` publishes the prerelease under the `next` tag.

## What you can do

- **Stone** mode: one rock. Pick a clipped, fractured or carved form, or an imported model, then adjust its shape and surface stages.
- **Cluster** mode: a family of rocks. Carved rocks compose a collection in size tiers, fractured rocks a tor, and formations a whole scene.
- **Field** mode: streamed chunks of the original stones over rolling ground, with the same LOD split the world uses.
- **Walk** mode: walk and jump over the scene, or over platforms cut from the current rock. **Analyse** sends a pilot along the course and reports what it passed.
- **Sculpt:** grab, move vertices, inflate, carve, crack, smooth, flatten and chip, stored as a layer over the generated mesh.
- **Looks:** realistic, stylised, hand-painted, toon, low poly and clay.
- **Performance:** frame statistics, scene inventory and a benchmark that adds one feature at a time.

Export GLB keeps vertex colours and bakes the scanned texture. Drawn cracks, veins, moss fronds and the looks are shader or scene effects and are not baked into the file. Autosave lives in `localStorage`; Save and Open use project files.

## Architecture

- UI and state: `src/ui/*`, `src/app/*`, `src/engine/*`
- Public npm boundary: `src/library/*`
- Rock kernels, free of Three.js: `src/world/stones/` (clipped), `fractured/`, `faceted/` (carved) and `formation/`
- Stages, materials and compositions: `src/stones/*`
- Shaders: `src/world/stones/*Shader.ts`; ground: `src/floor/*`; moss, plants and litter: `src/dressing/*`
- Sculpting: `src/sculpt/*`; walking test: `src/walk/*`; profiler: `src/performance/*`
- Settings: `config/*.yaml`. Run `npm run generate:config` after editing them.
- Library pictures: `scripts/render-thumbnails.mjs`

## Licences

The library is MIT. The Lab and its assets are covered separately: see [LICENSE-LAB.md](LICENSE-LAB.md) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
