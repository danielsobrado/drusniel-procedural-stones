# Using the rocks in another game

`@drusniel/procedural-stone` rebuilds what the Procedural Stone Lab authors: a single rock, a
collection, a tor, a meadow cluster or a whole formation, with its look, moss and levels of detail.
The Lab uses the same modules, so there is one implementation.

> Status: beta. The recipe format is versioned separately from the package.

```text
Procedural Stone Lab
        |  Export recipe for games (JSON)
        v
   rock.stone.json
        |
        v
@drusniel/procedural-stone
        +-- .            recipes and typed-array geometry, no three.js, no DOM
        +-- ./presets    the Lab's presets as recipes
        +-- ./collision  merged triangles, places to stand
        +-- ./mining     blows, cracks and solid pieces of broken rock
        +-- ./mining/webgpu   mining on a stage of the host: cracks, ore, broken faces, dust, sound, tools
        +-- ./splats     splat files, and splats of a surface
        +-- ./three      objects, materials, levels of detail, moss
        +-- ./worker     geometry off the main thread
```

## Install

```bash
npm install @drusniel/procedural-stone three
```

three.js `>=0.185` is an optional peer dependency: only `./three` needs it. Materials patch the GLSL of
three's own materials, so they need `WebGLRenderer`. Under `WebGPURenderer`, use [rock packs](packs.md) with their node material.

## Quick start

```ts
import { createRockRecipe } from '@drusniel/procedural-stone/presets';
import { createRock } from '@drusniel/procedural-stone/three';

const rock = await createRock(createRockRecipe('moss-blanket'));
scene.add(rock.object);

// Later
rock.dispose();
```

A recipe exported by the Lab works the same way:

```ts
const recipe = await (await fetch('/rocks/cliff.stone.json')).json();
const rock = await createRock(recipe, { position: { x: 40, z: -12 } });
```

[`examples/three-rocks`](../examples/three-rocks/main.ts) is a complete scene with terrain, a worker
and optional scans. Run `npm run build:lib` in the repository, then `npm install` and `npm run dev` there.

## createRock options

| Option | Default | Meaning |
|---|---|---|
| `position` | origin | World `x` and `z`; the height follows the ground |
| `ground` | level at 0 | `heightAt(x, z)`, and a colour `map` with its `tile` in metres to blend with |
| `textures` | made in code | Where scans come from |
| `quality` | `medium` | `low`, `medium` or `high`: fronds, occlusion rays, finest shader layers |
| `levels` | the recipe's | `{ detail, reach }`, nearest first; `reach` is a distance in multiples of the rock's size |
| `builder` | calling thread | A shared `RockBuilder` with a worker |
| `dressing` | `true` | Bake occlusion and grow moss fronds |
| `cover` | `false` | Plant ferns, grass and litter around the rock; needs `ground.map` |
| `trees` | `false` | Plant the conifers of the recipe, and those that frame `levels[0].view` with brushwood. They stand on `ground.heightAt` and on the mountainside |
| `model` | none | Geometry for a recipe made from an outside model |
| `pieces` | none | Geometry of the detail pieces that a recipe with the `pieces` source names |

The result has `object`, `levels` (the generated data), `ready` and `dispose()`. The rock can be shown
at once; `ready` settles when occlusion and plants are in place. That work runs on the calling thread
in slices of a few milliseconds.

Light, sky, fog and tone mapping belong to the host. The `realistic` and `clay` looks expect
`scene.environment`; without one they look dark. The Lab shows `realistic` with ACES tone mapping at
an exposure of about 0.6.

Set the ground when you create the rock. If you move or turn `object` afterwards, its blend with the
ground stays behind.

## Recipes

A recipe is plain JSON with `format: "procedural-stone"` and `version: 2`.

```ts
import {
  createRockRecipe,
  normalizeRockRecipe,
  serializeRockRecipe
} from '@drusniel/procedural-stone';

const variant = createRockRecipe('cracked-collection', {
  look: 'toon',
  cluster: { seed: 12, budget: 9 },
  stages: { fissures: { params: { count: 5 } } }
});
const safe = normalizeRockRecipe(JSON.parse(text));
```

- Every entry point normalises its recipe: missing fields get defaults, numbers are held to the Lab's
  ranges, unknown fields are dropped.
- Version 1 recipes still load and keep their mesh and colours. They render in the `stylised` look.
- A newer version, another format or a saved Lab project is refused with an error.
- Light, sky, camera, the walking course and stone fields are not part of a recipe.
- A sculpted rock keeps its edits at every level of detail, because they fit one mesh only.

### Carvings

```ts
const cliff = createRockRecipe('canyon-wall', {
  formation: { carves: [{ kind: 'opening', at: [0, 0, 4], yaw: 180, width: 2.6, height: 3, depth: 8, turn: 0 }] }
});
```

- `kind` is `crack`, `opening`, `ledge` or `plateau`. `at` is where it meets the rock, in metres of the scene at size 1: the middle of a
  crack, or of the floor of the others. `yaw` points into the rock, in degrees about the vertical axis from +z; `turn` leans a crack.
- They are taken out of the solid before it is meshed, so all levels, collision and mining agree. Trails are laid over the carved rock and may
  take another way than before.
- Formations only: caves, collections and single rocks ignore them. A recipe holds up to 24.

### Scene size and levels of detail

```ts
const cliff = createRockRecipe('hero-cliff', {
  scene: { size: 1.8 },
  levels: [
    { detail: 1, reach: 0 },
    { detail: 0.5, reach: 12 },
    { detail: 0.2, reach: 40 }
  ]
});
```

- `scene.size` is a multiple of the size a collection, tor, cluster or formation was designed at, from 0.5 to 4.
  Collections, tors and clusters get more ground and more rocks. Formations get larger masses. Beds,
  joints, ledges, textures and moss keep their size in metres. A single rock has `scale` instead.
- Mesh cells grow more slowly than the scene, so a scene three times as large has roughly one and a half to
  four times the triangles. Building it takes longer too.
- `levels` holds one to five entries, nearest first. Each is no denser than the one before and starts no
  nearer. `reach` is in multiples of the scene's radius or height, whichever is larger.
- Recipes without these fields get size 1 and three levels.

### Trails and homes

A formation can have trails that wind from the ground up to a viewpoint, and homes beside them:

```ts
const recipe = createRockRecipe('hero-cliff', {
  scene: { size: 1.5 },
  paths: { count: 2, width: 1.6, grade: 18, climb: 0.6, rests: 2, homes: 4, style: 'valley' }
});
const { trails } = generateRockScene(recipe);
for (const { points, rests, viewpoint } of trails?.trails ?? []) {
  // points: { x, y, z, half }, from the ground up; `half` is half the width there
}
for (const { x, y, z, yaw, door, lights } of trails?.homes ?? []) {
  // the door looks along +z at yaw 0; people at home stand at `door`
}
```

| `paths` | Default | Meaning |
|---|---|---|
| `count` | 0 | Trails, up to 3; 0 leaves the formation as it is |
| `width` | 1.5 | Metres; it varies along the way and widens at rests and hairpins |
| `grade` | 19 | Steepest stretch, in degrees |
| `winding`, `wear` | 0.5, 0.6 | How much it wanders, and how trodden it looks |
| `climb` | 0.6 | Height the viewpoint aims for, as a share of the formation's |
| `rests` | 2 | Wider, level places on the way |
| `surface` | `auto` | `soil`, `sand` or `snow`; `auto` goes by the ground |
| `homes`, `homeSize` | 0, 1 | Most homes, and their size. Fewer stand where no place is firm enough |
| `style` | `auto` | `snow`, `desert` or `valley`; `auto` goes by the ground |
| `lights`, `villagers` | 0.7, 0 | Kept for the host: the Lab lights windows and lets people stroll |

- Trails are planned from the seed on the formation itself, so they are the same at every level of detail
  and in a worker. How high a trail gets depends on the rock: slim towers offer no way up.
- The rock is cut open round a trail with room for a head, and built up below it. Detail pieces keep
  clear, as with `reserved`; both can be used together.
- Everything is part of `parts`, and so of collision too. `part.worn` marks trodden ground, and
  `part.home` is the index of a home in `trails.homes`.
- The ground should run up to the trail where it starts, at a height of 0. The Lab levels its floor there.
- Exported models carry empty nodes `trail_0_start`, `trail_0_rest_0`, `trail_0_viewpoint` and `home_0`.
  Their extras hold the points of the trail, and the style, size and door of the home.
- Collections, tors made of single rocks and meadow clusters have no trails.

## Exported models

The Lab's export writes binary glTF with the levels you choose:

- One file: nodes `name_LOD0`, `name_LOD1` and so on under one root. `name_LOD0` carries `MSFT_lod` with
  the other levels, and `MSFT_screencoverage` for when to switch. A viewer that reads neither the
  extension nor the names shows all levels on top of each other.
- A file per level: a zip with a GLB each and the recipe.
- Collision, if wanted: a convex hull per rock named `UCX_name_LOD0_00`, or the coarsest mesh named
  `name-colonly`.

Levels share one material, and in one file they share its textures.

## Rocks from detail pieces

A recipe's `source` says what its rocks are made of. `procedural`, the default, needs nothing from
the host. `pieces` lays scanned or sculpted pieces over the same shapes, and the host supplies their
geometry, because the package contains no assets and the library never loads files:

```ts
import { createRockRecipe, decodePiece, piecesNeeded, type PieceSet } from '@drusniel/procedural-stone';

const recipe = createRockRecipe('red-basin', { source: { kind: 'pieces' } });
const pieces: PieceSet = Object.fromEntries(
  await Promise.all(
    piecesNeeded(recipe.source).map(async (key) => {
      const file = await fetch(urlOf(key)); // your copy of public/models/pieces
      return [key, decodePiece(await file.arrayBuffer())] as const;
    })
  )
);
const rock = await createRock(recipe, { pieces });
```

`config/pieces.yaml` in the repository lists the keys and their files. `generateRockScene(recipe, { pieces })`
takes the same set; reuse one set object, so that its pieces are measured once. Without a piece that
the recipe names, building fails with an error that lists what is missing. A piece is plain arrays:
`positions`, optional `colors` (three sRGB bytes per vertex) and `levels` of triangles, finest first.

Every part carries `place`, the index of its rock in the scene (`mesh.userData.place` on the meshes of
`createRock`). With `scope: 'rock'`, `source.rocks[place]` gives a rock its own pieces and seed, and the
others stay as they are.

Coarser levels keep every rock in its place and lay the same pieces with fewer triangles; the usual 0.5 and
0.25 come to about a half and a fifth of the nearest. `source.bridge` clads joints narrower than that many
metres as if they were closed, which suits formations of many slim blocks.

`generateRockScene` also takes `reserved(x, y, z)`: the signed distance in metres to space that pieces
keep clear of, negative inside, in the scene's own space. Faces sink back to the rough shape there and
loose stones are left out. A function cannot reach a worker, so it only works on the calling thread.

## Geometry without three.js

```ts
import { generateRockLevels, generateRockScene } from '@drusniel/procedural-stone';

const scene = generateRockScene(recipe);
for (const { mesh, surface, position, yaw, scale } of scene.parts) {
  // mesh.positions, mesh.normals, mesh.indices, surface.colors, ...
}
const [near, middle, far] = generateRockLevels(recipe); // or your own densities: [1, 0.5, 0.25]
```

Small clipped stones and sculpted rocks hardly get lighter. Levels share one layout, so switching moves nothing. Small pieces of a formation may be missing from
its coarse levels.

`createRockGeometry(part)`, `createRockMeshes(scene, material)` and `createRockMaterial(recipe, options)`
in `./three` are the pieces `createRock` is made of. Materials can be shared by rocks with the same
look, stages, scan and ground.

## Materials and ore

`material` says what a rock is made of, or what runs through it as ore. `config/materials.yaml` in the
repository explains every number; `MATERIAL_CONFIG.materials` holds them.

| Group | Keys |
|---|---|
| Common | `granite`, `sandstone`, `limestone`, `basalt`, `quartzite`, `peridotite`, `marble`, `slate`, `chalk`, `flint`, `pumice`, `gneiss`, `redGranite`, `conglomerate`, `lavaRock`, `coralRock` |
| Earth and snow | `clay`, `packedEarth`, `packedSnow` |
| Metals | `copper`, `tin`, `iron`, `gold`, `lead`, `skyIron`, `bogIron` |
| Fuel and chemistry | `coal`, `sulphur` |
| Precious | `silver`, `crystal`, `obsidian`, `amber`, `amethyst`, `ruby`, `emerald`, `diamond`, `jade`, `turquoise`, `malachite`, `opal` |
| Special | `ice`, `salt`, `glowOre`, `emberSand`, `petrifiedWood`, `boneBed`, `emberLava`, `moonCrystal` |
| Built | `oldBrick`, `dressedStone` |

```ts
const recipe = createRockRecipe('meadow-boulder', { material: { key: 'copper', amount: 0.7 } });
const [rock, nuggets] = generateRockScene(recipe).parts;
const { ore, volume } = partOre(rock, recipe); // cubic metres
```

| `material` | Default | Meaning |
|---|---|---|
| `key` | | Material; without one, or `material: null`, the rock is plain and stays exactly as it was |
| `own` | | A material of your own, see below; its key takes the place of `key` |
| `amount`, `thickness`, `richness` | 0.55, 1, 0.75 | How much of the rock veins reach, how thick and how pure they are |
| `size` | 1 | Size of the whole pattern; raise it for cliffs |
| `exposure` | 0.6 | Width veins keep on the weathered skin, as a share of their width inside |
| `tarnish` | 1 | How dull weather has made the ore |
| `growth` | 1 | Size of the crystals, cubes and lumps that stand out of the rock; 0 leaves them out |
| `seed` | 1 | Another run of veins through the same rock |

- Veins are a function of space, `veinShare(shape, x, y, z, depth)`, so they run on through every piece a
  rock is cut into. `part.material.origin` is where the part lies in that space: add it to a point
  of the part, scaled to metres. `depth` is 0 on the skin and 1 inside.
- Among a few places for the veins, a rock takes one that shows ore on its skin.
- Parts with `material.solid` are ore through and through, and stand on the part they grew from.
- The rock material shows fresh faces where the vertex attribute `fresh` is 1. Geometry for your own
  cuts needs `vein` too: `veinAttribute({ origin, solid: false }, vertexCount)` from `./three`.
- The shader of rock without a material does not change.

## Materials of your own

`defineMaterial(key, changes)` makes one from another, `granite` unless `from` says so. It returns plain
data and changes nothing else. Nested parts are laid over those it starts from, `null` takes an optional
part away, and anything out of range is refused with a list of what is wrong.

```ts
import { createRockRecipe, defineMaterial } from '@drusniel/procedural-stone';
import { createRock, NamedTextures, UrlTextures } from '@drusniel/procedural-stone/three';

const runeStone = defineMaterial('runeStone', {
  from: 'slate',
  label: 'Rune stone',
  density: 2900,
  hardness: 1.4,
  tier: 2,
  breaks: 'plates',
  look: {
    fresh: ['#2b3540', '#41505c', '#161c22'],
    skin: '#59636a',
    pattern: { kind: 'wisps', size: 0.3, color: '#4fd8ff', glow: 1.5 }
  },
  textures: {
    skin: { maps: { color: 'rune-color', normal: 'rune-normal', arm: 'rune-arm' }, size: 1.5, blend: 0.3 },
    inside: { maps: { color: 'https://example.com/slate-inside.webp' }, size: 1 }
  }
});

const textures = new NamedTextures(
  { 'rune-color': runeColor, 'rune-normal': '/textures/rune-normal.webp', 'rune-arm': '/textures/rune-arm.webp' },
  new UrlTextures('/lab-assets')
);
const recipe = createRockRecipe('meadow-boulder', { material: { own: runeStone } });
const rock = await createRock(recipe, { textures });
```

- **The recipe carries the material.** `serializeRockRecipe` writes it out, a worker needs nothing more, and
  reading the recipe makes the key known, so pieces of the rock can be broken with `material: 'runeStone'`.
- To break solids without a recipe, call `registerMaterial(runeStone)` once. Built-in keys cannot be replaced.
  `RockBuilder.break` tells its worker about registered materials by itself.
- `host` names a built-in rock without a host of its own and needs `vein`; without a host the material is the rock.
- `materialToJson` and `materialFromJson` write and read the `*.material.json` files of the Lab, whose
  `images` hold embedded pictures as data URLs. `checkMaterial` validates JSON from elsewhere.

### Textures of your own

A material can wear images on three parts: `skin`, the weathered outside; `inside`, fresh faces, which is
the host rock where there is one; and `vein`, the ore in a host. The core only keeps their names. The
`textures` option finds them, as it does the scans: `NamedTextures` takes ready `THREE.Texture`s and
addresses, and any `StoneTextureSource` will do. `use` tells it whether a map holds `'color'` or `'data'`.

| Map | Holds |
|---|---|
| `color`, `glow` | Colour; textures of your own need `SRGBColorSpace` |
| `normal` | OpenGL direction; set `flipNormal` for DirectX |
| `roughness`, `metalness`, `occlusion`, `height` | One value, read from red |
| `arm` | Occlusion, roughness and metalness in red, green and blue |

| Setting | Default | Meaning |
|---|---|---|
| `size`, `turn` | 1.5, 0 | Metres an image covers, and its turn in degrees |
| `share` | 1 | How far images replace the drawn look |
| `blend` | 0.2 | How much of the drawn grain and pattern shows through them |
| `normal`, `height` | 1, 0.01 | Strength of the normal map, depth of the height map in metres |
| `tint`, `brightness`, `contrast`, `glow` | `#ffffff`, 1, 1, 1 | Adjust the images |
| `projections` | 3 | 1 projects from the nearest side alone on low quality, which is faster and shows edges |

- Images are projected from three sides in the rock's own space, so meshes need no UVs. They run on from
  skin to fresh face and from piece to piece.
- They need to repeat without a seam at their edges. All images of a material are brought to one size,
  at most 1024 pixels, and packed into two or three texture arrays. Compressed textures cannot be packed.
- An image that is not at hand is left out. Without any, the rock keeps its drawn look and its shader.
- Images that load later appear by themselves if the source has `ready()`. `UrlTextures` and `NamedTextures` do.

## Physics and walking

```ts
import { analyseRockWalkability, createRockCollision } from '@drusniel/procedural-stone/collision';

const shape = rock.levels[rock.levels.length - 1];
const { positions, indices } = createRockCollision(shape); // relative to rock.object
const { area, levels } = analyseRockWalkability(shape, 45);
```

## Mining

`./mining` breaks a rock into solid pieces that fill it exactly. It is plain functions over plain data, without
three.js or physics, and the same rock and the same first blow give the same pieces everywhere.

```ts
import { crackField, NO_DAMAGE, strikeRock, yieldOf, type Solid } from '@drusniel/procedural-stone/mining';

const [part] = generateRockScene(recipe).parts;
const solid: Solid = { mesh: part.mesh, material: 'granite', seed: recipe.seed, generation: 0 };
let damage = NO_DAMAGE;

function hit(point, direction) {
  // Both in the rock's own space, `direction` of length 1.
  const result = strikeRock(solid, damage, { point, direction, tool: 'pickaxe' });
  damage = result.damage; // plain JSON, worth saving
  if (result.shards) {
    for (const { mesh, center, mass, hull, touching, pickup } of result.shards) {
      // mesh and hull lie around the piece's centre of mass, which was at `center` in the rock
    }
  } else if (result.stage > 0) {
    const cracks = crackField(solid, damage);
  }
}
```

- `config/materials.yaml` in the repository lists the materials and tools. A tool below a material's `tier` glances off.
- Every break is weighed against others: of all planes a style allows, the one is taken that leaves two sturdy pieces of
  the wanted size with square edges. Under `styles`, `tries` sets how many sets of planes are weighed, `stretch` the
  proportions, and `dip` how far the level joints lean out to the side the rock is struck from, so that blocks slide off.
- `breakSolid(solid, { strike, damage })` gives the pieces without counting work. The first blow that left a mark sets
  the pattern; later ones only drive its cracks on. A saved `damage` therefore brings back the same pieces.
- A `RockShard` is a `Solid`, so it can be struck and broken again. `pickup` marks pieces that are too small or were
  broken often enough; `yieldOf(shard)` is what one is worth.
- The outside of a piece keeps every attribute of the rock. `fresh` is 1 on broken faces, which carry no moss,
  lichen or stains. Pass `occlusion` with the solid if you baked it, and the pieces carry it on.
- Textures of the rock material are laid out in the rock's own space. Draw `meshInPlace(shard)` below a pivot at
  `shard.origin` and they stay where they were. `buildShardSurface(shard, recipe)` gives its colours.
- `crackField` gives a mesh that looks the same and has vertices along the cracks, with two numbers each: `distance`
  to the nearest crack in metres, and `arrival`, when the crack gets there. Draw a crack where `distance` is below
  its width and `arrival` below `reach`.
- Rocks that are open at the foot are closed first. Rocks made of several bodies come apart into those as well.

A break takes from 50 to a few hundred milliseconds. Ask for it at the first blow and it is ready long before the last:

```ts
const { shards, cracks } = await builder.break(solid, damage); // a RockBuilder, see below
const result = strikeRock(solid, damage, strike, shards);
```

### Mining the rocks of a host

Rock that this library did not make breaks as well, and `./mining/webgpu` draws it under `WebGPURenderer`:

```ts
import { normalizeMaterial, solidFromMesh, veinOrigin } from '@drusniel/procedural-stone/mining';
import { createMinedGeometry, createMinedNodeMaterial, MinedState } from '@drusniel/procedural-stone/mining/webgpu';

// Metres, y up, closed, or open only at the foot. Welded vertices, or the pieces get hard edges on their skin.
const solid = solidFromMesh({ positions, normals, indices, colors }, { material: 'copper', seed });
const settings = normalizeMaterial({ key: 'copper', amount: 0.6 });
const material = createMinedNodeMaterial({ material: settings, skin: ({ point, color }) => ({ color: mySkin(point, color) }) });

const rock = new Mesh(createMinedGeometry({ ...solid, ...cracks }, { cracks }), material); // cracks of a RockBuilder
rock.userData.mined = new MinedState(veinOrigin(settings, seed, [{ positions, scale: 1 }]));
rock.userData.mined.setCracks(cracks.reach, breadth);
rock.userData.mined.mark(pointOfTheBlow, 0.1);
```

- One material serves all rocks of a kind. What differs between them is the `MinedState` in `userData.mined`, which the pieces share.
- `overlay: true` draws only ore, cracks and bruises, see-through elsewhere, over a rock that the host goes on drawing itself.
- `colors` are linear and travel with the skin on to the pieces; broken faces take their look from `config/materials.yaml`.
- A piece is drawn at its place in the whole rock: put `shard.origin` off in its matrix, `pose * translate(-origin)`.
- `MineParticles` with `createParticleNodeLooks()` gives dust, chips, sparks and small stones, `MineSound` the sounds (into a node of
  your own audio graph, if you pass one), `ToolSwing` the swing of a tool and `createToolModel` its model. `MINING_CONFIG` and
  `miningLook` say how much of each a blow is worth.
- Drawn patterns of materials and images of their own are left to the WebGL renderer.

### Making the pieces fall

`./mining/physics` moves the pieces as rigid bodies: they start where they were, held by each other. What
moves them is the momentum of the blow, their own weight, and the strain wedged into the rock: neighbours push off each
other with it, alike and opposite (`burst` in `config/rubble.yaml`, joules for a square metre of broken face). It needs `@dimforge/rapier3d-compat`, an optional peer
dependency that no other entry touches. The engine is fetched by `createRapierAnimator`. Its own types need
`"ESNext.Disposable"` in the `lib` of your `tsconfig.json`, or `skipLibCheck`.

```ts
import { createRapierAnimator } from '@drusniel/procedural-stone/mining/physics';
import { meshInPlace } from '@drusniel/procedural-stone/mining';
import { obstaclesNear } from '@drusniel/procedural-stone/three';

const animator = await createRapierAnimator();
rock.object.updateWorldMatrix(true, false);

// `rockMesh` is the mesh that was struck, `result` what strikeRock gave.
const pose = { position: rockMesh.position.toArray(), rotation: rockMesh.quaternion.toArray() };
const running = animator.begin({
  shards: result.shards,
  pose, // of the space the solid is in
  blow: { strike },
  surroundings: [
    { id: 'ground', shape: { kind: 'box', half: [50, 1, 50] }, pose: { position: [0, -1, 0], rotation: [0, 0, 0, 1] } },
    // Every mesh within six metres, each near instance of instanced meshes included.
    ...obstaclesNear(level.children, { center: rockMesh.position, radius: 6, skip: (object) => object === rockMesh }),
    { id: 'player', shape: { kind: 'capsule', half: 0.55, radius: 0.35 }, pose: playerPose(), motion: 'moving' }
  ]
});

function update(seconds) {
  running.place({ id: 'player', shape: playerShape, pose: playerPose(), motion: 'moving' });
  for (const { point, impulse, speed, material, otherMaterial } of running.step(seconds)) {
    dustAndSound(point, impulse, material, otherMaterial);
  }
  for (const shard of result.shards) {
    const { position, rotation } = running.pose(shard.id); // of its centre of mass
    meshes[shard.id].position.set(...position);
    meshes[shard.id].quaternion.set(...rotation);
  }
}
```

- `step` takes any time: physics runs in fixed steps and poses lie between the last two, so slow motion is smooth
  and the frame rate does not change where the pieces end up. The same input gives the same rubble on the same build.
- One running break can take in a whole level. `add` puts more pieces in, with a `name` before their ids to tell
  rocks apart. To break a piece again, `remove` it and `add` its shards with `running.pose(id)` as their pose.
- `held: true` keeps the pieces in place until `loosen` lets some or all of them go, for a rock that crumbles bit
  by bit. `strike` knocks a piece without breaking it.
- An obstacle is `static`, `moving` (the host places it, it pushes the pieces) or `free` (pushed by them; read its
  place with `pose`). Shapes are `mesh`, `hull`, `box`, `sphere`, `capsule` and `field`, a height field. Keep the shape object
  and only its pose is updated; large meshes are cut down to the triangles near the break.
- If you bake occlusion into a rock, fade it on its loose pieces, or a turned-up foot stays as black as the ground made it.
- Numbers are in `config/rubble.yaml`: tool masses, friction, bounce, how far a blow reaches.

Everything can be replaced. The break is four functions, and a host may bring its own for any of them:

```ts
const animator = await createRapierAnimator({
  world, // a Rapier world of your own; you step it, `step` then only tells what happened
  phases: {
    part: (shards, strike, impact) => shards.map(() => [0, 4, 0]), // metres per second for every piece
    settle: (material) => ({ friction: 0.2, bounce: 0.4, linearDamping: 0, angularDamping: 0.1 })
  }
});
```

`contact` is what a tool brings to a material, `crack` how fast cracks run, `part` the speed each piece gets, `settle`
how a loose piece behaves. For another engine or a baked animation, implement `BreakAnimator` from `./mining`: one
method, `begin`, that returns a `RunningBreak`. `createBallisticAnimator()` is a small one without any engine, in
which pieces fly, bounce off the surroundings and come to rest without minding each other: a fallback, and an example.

## Mining cliffs

Formations lose chunks blow by blow, down to caves and tunnels, and parts that nothing holds up any more come down.
A chunk and the hole it leaves share every face between them, so what the cliff loses is exactly what comes out.

```ts
import { createRockRecipe, generateRockScene } from '@drusniel/procedural-stone';
import { biteFormation, type FormationDamage } from '@drusniel/procedural-stone/mining';
import { createChangedCollision } from '@drusniel/procedural-stone/collision';

const recipe = createRockRecipe('red-basin');
const scene = generateRockScene(recipe); // the whole formation
let damage: FormationDamage | null = null;

function hit(point, direction) {
  // In the space of the scene, `direction` of length 1.
  const result = biteFormation(scene, damage, { point, direction, tool: 'pickaxe' }, { material: 'sandstone' });
  damage = result.damage; // plain JSON, worth saving
  if (result.refused) return glance(result.refused); // 'weak', 'trail', 'home' or 'miss'
  if (!result.change) return showCracks(result.cracks, result.strain); // not enough work yet
  for (const { piece, indices, patch } of result.change.pieces) {
    // scene.parts[piece] keeps its vertices and goes on with these triangles;
    // `patch` is everything new on it so far and replaces the last one.
  }
  for (const body of createChangedCollision(scene, result.change)) physics.replace(body.id, body.positions, body.indices);
  drop(result.chunk.shards, result.chunk.strike); // RockShards, as from strikeRock
  for (const fall of result.falls) drop(fall.shards); // rock that lost its hold
}

const reloaded = generateRockScene({ ...recipe, mined: damage }); // the same cliff again
```

| | |
|---|---|
| Shape | Sandstone, slate, granite and the like come out along the beds and joints of the whole cliff, which stay the same from blow to blow. Glassy and crumbling rock comes out in shells and wedges. |
| Size | A blow frees as much as its work can cut loose: about 0.45 m³ of limestone or 0.25 m³ of granite with a pickaxe. Weaker blows add up in `strain`; `cracks` holds the lines to draw meanwhile, `CRACK_STRIDE` numbers each. |
| Vertices | Away from the hole they stay the very same, and the new rock is joined to them without a gap. New faces have `fresh` 1, no moss or lichen, and `occlusion`, which darkens caves. |
| Snow and moss | The layer over a chunk goes with it. Loose stones and grown crystals that stood on it come along. |
| Support | After every blow the formation is weighed in cells of half a metre. A part falls when nothing joins it to the ground, or when a section bears too much for its material and 3.5 times what it bore before. An untouched formation never falls. |
| Trails and homes | Their ground is protected and glances blows off; `{ free: true }` allows it. in the scene made from the recipe, `trails.trails` marks those that were cut as `broken`. |
| Levels of detail | The damage is carried out on every level by itself, each on its own lattice. Distant levels show the same holes in fewer triangles. Take chunks from the nearest one. |
| Not yet | Formations laid from scanned pieces (`source.kind: 'pieces'`) and packed basalt columns cannot be mined: `biteFormation` throws, and `mined` in their recipe is left aside. |

- `FormationMine` keeps the state between blows; `biteFormation` uses one per scene. `toScene()` gives the scene as it is now,
  ready for `createRockMeshes` or an export.
- In a break by `./mining/physics`, pass `blow: { strike: chunk.strike }`: it knows the way out of the cliff, along which the
  chunk is levered. Falls take no blow; what they stood on decides how they topple.
- `config/cliffs.yaml` holds the sizes of chunks, the strength of necks and the width of protected ground.

A blow takes from a third of a second to a little over one, longer on a busy machine. In a worker:

```ts
const mine = await builder.mine(cliffSpec(scene, { material: 'sandstone' }, damage)); // `cliffSpec` is in ./mining
const result = await mine.bite(strike); // answered in order; `mine.close()` when done
```

Ask when the swing starts, and the chunk is ready when the tool lands.

## Splats

`./splats` reads and writes Gaussian splats and lays them on a surface. It has no dependencies and needs no
three.js. A cloud is typed arrays with y up: position, scale, rotation (x y z w), opacity, colour as shown on
screen, and optionally how the colour changes with the view (linear spherical harmonics).

```ts
import { readPly, readSpz, writePly, writeSpz, writeSplatGlb } from '@drusniel/procedural-stone/splats';

const cloud = readPly(new Uint8Array(await (await fetch('/rocks/cliff.ply')).arrayBuffer()));
const small = await writeSpz(cloud);
```

| Format | Reads | Writes | Notes |
|---|---|---|---|
| PLY | binary little-endian | the layout of the original Gaussian splatting work | `'y-down'` unless told otherwise, as trained scans are |
| SPZ | versions 2 and 3 | version 3 | about a sixth of PLY; needs `CompressionStream` |
| GLB | `KHR_gaussian_splatting` | the same, float scales and 16-bit rotations | viewers without the extension show coloured points |

Harmonics beyond the linear ones are left out when a file is read.

- `sampleSurface(surface, { count, detail })` spreads points evenly over triangles, denser where they bend.
- `bakeSplats(surface, probes, views, options)` lays flat splats and takes their colours from pictures with depth.
  The same input gives the same splats.
- `solidFromSplats(cloud, { cells, solidity })` draws a rough closed mesh round dense splats, to walk on.
- `placeCloud` crops, turns, scales and stands a cloud on the ground; `thinnedCloud` makes lighter levels.

### In the Lab

**Look, Shader or splats** draws the scene by its shader, as splats, or as both. Splats are made on the device from
pictures of the lit scene, so the light is part of them; change the light and they are made again. Expect them to be a
little softer than the shader, most of all on clear rock, whose inside looks different from every side: there the side
you look from counts most. **Hybrid** keeps the shader and adds light, veins and bubbles inside clear rock; it is
offered only there. Ground, plants and water stay meshes and are not in the files.

**Export splats** in the menu saves PLY, SPZ and GLB, in three weights, with the usual mesh GLB beside them if wanted.

**Your own splats** opens `.ply`, `.spz`, `.sog`, `.splat`, `.ksplat` and `.glb` files in the place of the rock. They
stay on the device; links and projects only name them. Use files that you made or may use. The mesh to walk on is
worked out from how dense the splats are, so thin things may be missing from it. A file cannot be mined.

In **Mine**, splats go with the skin of a cliff: they vanish from a hole at once and leave on its pieces. Broken faces
are drawn by the shader, and so is a loose rock from the first blow on.

## Ice caves

The formation `ice-cave` is a hollow that is seen from within: a tunnel melted through a glacier, with its mouth
at the far end (-z), a stream at height 0, and icicles, spires and fallen blocks as loose bodies. Its controls start
with `cave` (`caveLength`, `caveMouth`, `cavePillars`, `caveSnow`, `caveSculpt`, `caveShelf`, ...); all are 0 on other formations. Presets:
`blue-tunnel`, `crystal-skylight`, `dirty-ice-gallery`, `pillared-ice-hall`, `snowy-ice-hall`, `flooded-ice-tunnel`.

```ts
import * as THREE from 'three';
import { createRockRecipe, generateRockScene } from '@drusniel/procedural-stone';
import { CaveView, createRockGeometry, CAVE_LOOK } from '@drusniel/procedural-stone/three';

const cave = generateRockScene(createRockRecipe('blue-tunnel'));
const view = new CaveView();
view.show(cave.cave);                       // ground, stones, stream, sky and the light in the ice
view.setLook(CAVE_LOOK, 186, 3);            // colours of the hour, bearing and height of the sun
const ice = view.freeze(new THREE.MeshStandardMaterial());
scene.add(view.group, ...cave.parts.map((part) => new THREE.Mesh(createRockGeometry(part), ice)));

// Every frame
view.confine(camera.position, target);      // keeps a camera out of walls and ground
view.flare(camera);                         // glare of a sun that looks past an edge
view.advance(seconds);
```

- `cave.light` is a coarse volume of 4 bytes per point: distance to the ice, ice towards the sky, and how open a point
  lies to the mouth and to a hole in the roof. Ice, ground, water and stones all read it.
- `CaveView.show(scene, quality)` and `setQuality(quality)` take a tier of `config/caves.yaml`. Low draws about
  105,000 to 140,000 triangles and no mirrored picture; high mirrors the cave in the stream, which draws it twice.
- `view.solids(pitch, parts)` gives ground, stones and water as plain geometry for collision.
- Mining works through `biteFormation`. A blow on an icicle, spire or block snaps it off by itself, which a damage
  keeps as a cut of the kind `snap`. Call `view.dig(change)` with the box of a change, so that light and camera
  follow the hole.
- The Lab exports ice, ground, stones and water at every level, one `name-colonly` mesh to walk on, and on request
  the light of the cave baked into the vertex colours with an unlit material.

## Crystal caves

The formation `crystal-cave` is the same hollow in rock: `caveRock: 1` swaps the ice for broken beds, and `caveMouth: 0`
closes its far end. Crystals grow in caves of ice as well.

| Control | What it does |
|---|---|
| `caveCrystals`, `caveCrystalSize` | clusters on the banks and walls, and their size |
| `caveCrystalRoof` | share that hangs from the roof |
| `caveCrystalMix` | share of the second species |
| `caveCoat` | small crystals that crust the walls like a geode |
| `caveBeams` | great crystals that lie across the hall |
| `caveCrystalGirth` | how stout the crystals are |
| `caveRoute`, `caveArches` | how far the way swings from side to side, and the archways between its halls |
| `caveFolds` | curtains of flowstone and broad buttresses on the walls, 0 to 1 |
| `caveDrips` | stone that hangs in tufts from the roof and archways, with stumps below, 0 to 2 |
| `caveSockets` | broken rock round the foot of great crystals |
| `caveLamps`, `caveLampMix` | clusters that light the way, and the share of them that are of the second species |

`setLook` names the two species (`crystal`, `second`), their `glow`, their inner `flaws` and the drifting `motes`.
Species: `amethyst`, `quartz`, `rose`, `citrine`, `smoky`, `selenite`, `emerald`, `glacier`, `ruby`, `fluorite`,
`azure`, `indigo`, `dusk`;
`config/crystals.yaml` holds how each is shaped, how it swallows light and what it gives off.
Presets: `azure-lake`, `amethyst-hollow`, `giant-beams`, `dusk-warren`.

```ts
const cave = generateRockScene(createRockRecipe('azure-lake'));
view.show(cave.cave);
view.setLook({ ...CAVE_LOOK, sky: 'deep', crystal: 'azure', second: 'amethyst', glow: 1.25, motes: 1 }, 0, 0);
```

The way, its archways and its lamps follow rules in `config/caves.yaml` under `plan`, so every seed can be walked from end
to end. `cave.lamps` lists the brightest spots (`at`, `species`, `power`) for hosts that light with lamps of their own,
`cave.start` is a place to begin a walk, and the scene's `view` is a camera that looks down the longest line of halls.

A ray is followed through every crystal in the shader, so they need no transparency sorting and no picture of the
scene behind them. What a crystal shows of its surroundings is the coarse light of the cave, not other crystals.

### Crystals in a place of your own

Clusters grow on any surface that a distance field describes, and have a material for `WebGPURenderer`. The host keeps
its own light: it says what falls on a face and what lies in a direction.

```ts
import { crystalParts, crystalSpecies, growCluster, SurfaceProbe } from '@drusniel/procedural-stone';
import { createCrystalGeometry, createCrystalNodeMaterial } from '@drusniel/procedural-stone/webgpu';

// Metres to the surface: positive in the open, negative in the solid.
const probe = new SurfaceProbe((x, y, z) => grid.sample(x, y, z));
const crystals = growCluster(probe, { at: [4, 0.2, -3], out: [0, 1, 0], main: 1.6 }, { seed: 7, crowd: 1 });

for (const part of crystalParts(crystals, crystalSpecies('glacier').habit)) {
  const material = createCrystalNodeMaterial(part, { species: 'glacier', light: { fall: (normal) => …, around: (direction) => … } });
  scene.add(new THREE.Mesh(createCrystalGeometry(part), material));
}
```

Put the clusters of a whole place in one `crystalParts`: it makes one draw for each form of the habit, seven at most.
The geometry uses three vertex buffers; attributes of your own, such as light baked for each crystal, go on it as
instanced attributes in the order of `part.crystals`. `bounces` (1 to 3) is how often a ray turns back inside, and sets
the cost. `growCluster` takes a last argument that says where a crystal would stand in somebody's way.

## Workers

```ts
const builder = new RockBuilder(
  () => new Worker(new URL('@drusniel/procedural-stone/worker', import.meta.url), { type: 'module' })
);
const rock = await createRock(recipe, { builder });
```

The host starts the worker, because only its bundler knows where the file ends up. The line above is
tested with Vite. If the worker cannot start, or fails to load, the same geometry is built on the
calling thread; `builder.threaded` tells which. Share one builder, and `dispose()` it when done.

## Textures and licences

The package contains no images. Without `textures`, the scan is replaced by a small rock surface made in
code: the shape, colours and layers are the same, but the pattern of the scan is not.

For the Lab's own look, host a copy of its `public/textures` folder and `public/perlinnoise.webp`:

```ts
const textures = new UrlTextures('/lab-assets');
const rock = await createRock(recipe, { textures });
await textures.ready();
```

Those files keep their own licences, listed in
[THIRD_PARTY_NOTICES.md](https://github.com/danielsobrado/drusniel-procedural-stones/blob/main/THIRD_PARTY_NOTICES.md).
To load them another way, implement `StoneTextureSource`:

```ts
const textures: StoneTextureSource = {
  texture: (path) => loaded.get(path) // e.g. 'textures/rocks/basalt-color.webp'
};
```

Return textures that repeat, with `SRGBColorSpace` for `-color` maps and `NoColorSpace` for the others.
`-arm` packs occlusion, roughness and height. If any of a scan's three maps is undefined, the made
surface is used.

The code is CC BY-NC-ND 4.0. It includes parts of three-mesh-bvh, which is MIT; see
`package-dist/THIRD_PARTY_LICENSES.txt`.

## Disposal

`rock.dispose()` removes the object and frees its geometry, materials and ground data. Textures belong
to whoever supplied them: call `textures.dispose()` after the last rock that uses them. The made
surface is shared and stays for the life of the page.

## Versioning

The same package version and recipe give the same geometry. A new package version may improve a
generator and change its shapes, so pin the version if exact shapes matter, for example for saved
player positions. `StoneMeshMetrics.fingerprint` helps to detect a change. The recipe version changes
only when the format does.

## Limits

- The material does not support `InstancedMesh`. `rock.object.clone()` shares geometry and material
  between copies, but each part is still a draw call.
- Fronds and cover are drawn at the nearest level only.
- Ground blending bakes a height map per rock and needs a ground colour map.
- `createRock` shows a cave with the ordinary stone material; use `CaveView` for clear ice.
- Large formations take seconds to build on a slow machine. Use a worker.
