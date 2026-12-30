# Rock packs

A pack is a rock built ahead of time. Loading one unpacks numbers and builds nothing.

| In the file | What for |
|---|---|
| Levels, nearest first | Each with `error`, the metres it is off the nearest one, and `distance`, from where that no longer shows |
| Moss, wetness, lichen, wear, weathering, bedding | What the rock material reads, 32 bytes for a vertex with place, normal and colour |
| Occlusion | Baked per vertex, in the alpha of the colour |
| Collision and walkable ground | Light meshes for physics and navigation |
| Recipe, trails and homes, `key` | To bake it again, to place things, and to name cached files |

It is binary glTF with `KHR_mesh_quantization` and `EXT_meshopt_compression`, so other viewers open it too and show the nearest level with plain
colours. Scans are shared by all rocks and stay outside. Moss fronds, plants and the ground are not part of a pack.

## Bake

In a build step, from presets or from recipes saved in the Lab. `--hashed` skips what is up to date:

```sh
npx stone-pack --out public/rocks --hashed canyon-wall my-cliff.stone.json
```

From code, in Node or a browser:

```ts
import { bakeRockPack } from '@drusniel/procedural-stone/pack';
const bytes = await bakeRockPack(recipe, { simplify: 0.02 });
```

For rocks that only the player's game knows, bake in a worker on the first visit and keep the result:

```ts
import { browserPackStore, requestRockPack } from '@drusniel/procedural-stone/pack';
const worker = new Worker(new URL('@drusniel/procedural-stone/pack-worker', import.meta.url), { type: 'module' });
const bytes = await requestRockPack(recipe, { worker, store: browserPackStore() });
```

A `PackStore` has `get(key)` and `put(key, data)`, so a cache of your own fits in as well. `rockPackKey(recipe, options)` gives the key without
baking; it changes with the recipe, the options and `GENERATOR_VERSION`, which names the code that generates and bakes. Outside meshes and detail pieces are handed to `bakeRockPack` separately and are not part of the key.

A `signal` stops the waiting: the request rejects with its reason, an `AbortError` unless you give another. A bake that has begun
cannot be stopped; it runs to its end and its pack is still stored.

`browserPackStore()` never deletes anything. After an update of this library that changes `GENERATOR_VERSION`, every pack is baked again under a new key and the old ones stay in the
browser until you call `caches.delete(name)`, with the name you gave the store. Put `GENERATOR_VERSION` in that name to know which ones are old, or use a
`PackStore` with a limit of its own.

## Draw with WebGLRenderer

```ts
import { createPackedRock, createRockMaterial, loadRockPack, RockField, UrlTextures } from '@drusniel/procedural-stone/three';

const pack = await loadRockPack('/rocks/canyon-wall.glb');
const material = createRockMaterial(pack.info.recipe, { packed: true, textures: new UrlTextures('/') });
scene.add(createPackedRock(pack, material));                  // one rock, a THREE.LOD
const field = new RockField(pack, matrices, material);        // or many copies
scene.add(field);
await renderer.compileAsync(scene, camera);                   // so the first frame does not wait for shaders
// each frame: field.update(camera);
```

Share the material among packs of the same look. `pack.collision` and `pack.walkable` have `positions` and `indices` in metres.

## Draw with WebGPURenderer

Only the material differs:

```ts
import { createRockNodeMaterial } from '@drusniel/procedural-stone/webgpu';
const material = createRockNodeMaterial(pack.info.recipe, { textures });
```

It is built from the same layers as the WebGL material: scan, stains, joints, moss, lichen, wetness, dust, snow, ice, veins, ore and paint. Patterns of
materials, images of your own, drawn cracks and the toon and clay looks are only in the WebGL one.

One rock can blend into the ground it stands on, under either renderer:

```ts
import { createGroundContact } from '@drusniel/procedural-stone/three';
const origin = new THREE.Vector3(x, heightAt(x, z), z);
const contact = createGroundContact(pack.collision, pack.info.radius, groundMap, pack.info.recipe.ground, (dx, dz) => heightAt(x + dx, z + dz) - origin.y, origin);
const material = createRockNodeMaterial(pack.info.recipe, { textures, ground: contact.uniforms });
```

A host with a material of its own finds the attributes `color` (alpha is occlusion), `stoneSurface` (weathering, wetness, lichen, wear),
`stoneCover` (moss, bedding) and `stoneGrowth`; `spans` in `config/pack.yaml` says how shares become numbers.

## In drusniel-world-builder

- `pack.levels[n].parts` are ordinary geometries with a matrix, so they go into its own batches and `HLOD`; use `error` for the screen-space choice.
- Use `pack.info.key` as the source part of a derived-data cache key; it changes with the recipe, the options, the generators and the pack version.
- `pack.collision` can stand in for the generated collision proxy.
- Hand in KTX2 scans with `NamedTextures`, by the paths that `UrlTextures` would ask for, such as `textures/rocks/basalt-color.webp`.
- Its three.js version, 0.187, is newer than the 0.185 this is tested with.
