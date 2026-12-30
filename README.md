# Procedural Stone Lab

A deterministic rock generator (the library) and a realtime Three.js workshop for authoring with it (the Lab): boulders, carved stylised rocks, tors, cliffs, spires and basalt columns, with sculpting, growth, ground and a walking test.

**Live demo:** [danielsobrado.github.io/drusniel-procedural-stones](https://danielsobrado.github.io/drusniel-procedural-stones/)

**Gallery:** [the V0.8 scenes at full size](docs/gallery/v0-8/README.md), procedural and scanned side by side.

**npm library:** [`@drusniel/procedural-stone`](#use-the-rocks-in-your-own-game), renderer-neutral geometry with an optional Three.js entry.

The headings below mark stages of the Lab, newest first. They are not npm versions. Each picture was rendered from the code of that stage.

## Materials and ore

The **Material** tab says what a rock is made of: 50 materials, from common rock, earth and snow to metals, coal, gems,
petrified wood and old brick. Each has its own look, pattern and way of breaking. Veins run through the whole rock, so a face
broken open anywhere shows them going on inside. The Mining world has eight places to start from.

In **Mine**, generated cliffs come apart as well: every blow takes a chunk along the beds and joints of the cliff, holes grow
into caves you can walk into, and what loses its hold comes down. Trails and homes are protected unless you allow it, and the
damage is kept in projects, links, recipes and exports.

- **Your own materials:** copy any material and change its colours, pattern, veins and break. They are saved with the project,
  travel in links and recipes, and can be exported as a file.
- **Your own textures:** give the skin, the fresh inside and the vein pictures of your own. Names such as `_albedo`, `_normal` or
  `_rough` sort them. They stay on your device; links leave them out, while project files, material files and GLB exports take them along.

`config/materials.yaml` holds every number. Games read the same field: see
[materials and ore](docs/library.md#materials-and-ore) and [materials of your own](docs/library.md#materials-of-your-own).

## V0.28 depth and light

- **Shade of a ridge:** *Light > Shade of a ridge* lets a ridge outside the picture keep the sun off low ground, up to a height in metres. The foreground turns cold while cliffs above it stand in the sun. It is a real shadow, so it works on every scene and material.
- **Views through archways:** the rule for the first view of a cave counts only archways that the eye sees through, prefers one behind another, and turns down pillars that hide great crystals.
- **A far light of its own colour:** the cluster where the view ends takes the second crystal of the scene and stands as far away as it can. *Indigo glow* is a new crystal for it.
- **Calmer cliffs:** the beds of Winter camp's cliff break into fewer, larger faces that lie at different angles.
- **Azure crystal lake** has a new layout (seed 57).

![V0.28: Azure crystal lake with a violet light in the distance, and Winter camp in the shade below a sunlit cliff](docs/images/v0-28-showcase.jpg)

## V0.27 deep crystals and banked snow

- **Deep colour in crystals:** *Light > Deep colour in crystals* grades the light inside by its strength, from a dark root through a full colour to a bright tip. Strong crystals no longer bleach. It works with every kind of crystal.
- **Snow banked on ledges:** *Shape > Snow banked on ledges* lays snow where rock would hold it, deepest in the corner between a ledge and its wall and off upright cracks, instead of in chance patches.
- **Fine snow on slopes:** the snow surface has a dusting that sifts into hollows, streaks down cracks and softens the rim of every drift. It works in WebGL and WebGPU.
- **Blacker water:** the Azure crystal lake lies under less mist, so its reflections stand out.

![V0.27: Azure crystal lake with deep blue crystals, and Winter camp with snow on its ledges](docs/images/v0-27-showcase.jpg)

## V0.26 sculpted caves and winter thickets

- **Sculpted cave walls:** *Shape > Curtains of stone* lays folds of flowstone over broad buttresses, *Hanging stone* sets tufts of stalactites under the roof and the rims of archways, with stumps below. Both keep off the way of a walker.
- **First views that hold together:** the rule also looks straight through archways, asks for more depth, and leaves out crystals that would reach into the picture with their foot outside it. A rock with small crystals marks the near edge.
- **Even light beside crystals:** *Light > Even light beside crystals* keeps rock next to a bright cluster from washing out.
- **Winter thickets:** two new kinds of bare brushwood, drawn fork by fork and with snow on their twigs. They stand in clumps and keep out of tracks.
- **A clearer mountainside:** deeper beds and harder edges behind the camp, under less haze.
- **Brushwood in models:** the *Trees* switch of the export takes the brushwood in front along.
- **Trees on your own ground:** `createRock(recipe, { trees: true })` no longer needs a picture of the ground, and plants the mountainside too.

![V0.26: A crystal lake seen through a stone arch, and Winter camp with thickets in the snow](docs/images/v0-26-showcase.jpg)

## V0.25 light inside, and more in every file

- **Broken crystals:** sheets that broke inside, lined faces, dark roots and bright tips. `breaks` in `config/crystals.yaml` sets it for each type; the azure one has it.
- **Views of caves:** the rule looks for archways and depth, keeps pillars out of the middle and crystals out of the lens, and leaves room for upright pictures. A faint cluster marks the far end.
- **A mountainside of the same rock:** tilted beds, faults and blocks as on the cliffs in front.
- **Framed on phones too:** the firs that frame a view stand closer in upright pictures. Snow by the stem lies in blue shade.
- **Trees in models:** tick *Trees* in the export dialog. All firs of a kind share one mesh. In the library, `createRock(recipe, { trees: true })` plants them.
- **Snow in models:** snow on rock and roofs has a mesh and a white material of its own, where it used to look like bare stone.

![V0.25: Winter camp under a craggy mountain, and broken crystals in a dark hall](docs/images/v0-25-showcase.jpg)

## V0.24 near, middle and far

- **Faulted cliffs:** leaning breaks part a cliff, and the beds of each part lie at an angle of their own. Blocks differ in tone, and smaller breaks run through the large ones. All of it follows *Shape > Broken ledges*.
- **A foreground by rule:** *Ground > Trees that frame the view* sets firs at the edges of the first view and brushwood along its foot, for any scene. Near firs have boughs with single needles and clumps of snow.
- **Lamps with a base:** crystal lamps on pillars, walls and roofs stand among smaller crystals and broken rock too.
- **Darker caves:** less haze in the azure lake, so that rock stays dark and light stands out.

![V0.24: Winter camp framed by firs under a faulted cliff, and crystal lamps in dark halls](docs/images/v0-24-showcase.jpg)

## V0.23 rock and crystals that grew there

- **Broken ledges:** *Shape > Broken ledges* splits massive cliffs into tilted beds of large blocks that stand back from each other. They give real ledges, overhangs and shadows, and snow settles on them.
- **Crystals with roots:** every great crystal of a hall stands in a crowd that grows smaller outwards, down to a crust, on broken rock.
- **Light in the core:** the blue crystals gather their glow in the middle and darken like glass towards the rim. `core` in `config/crystals.yaml` sets it for each type.
- **A better first view:** the rule for caves asks for lamps in sight and keeps pillars and crystals out of the lens.

![V0.23: Winter camp under broken, snowy ledges, and rooted crystals that light a lake hall](docs/images/v0-23-showcase.jpg)

## V0.22 places that lay themselves out

- **Caves to explore:** *Cave > Way through* lays a swinging way from hall to hall under archways, with pillars beside it and never on it. Every seed stays walkable from end to end; tests check it.
- **Crystal lamps:** glowing clusters go where the way is darkest, or round the next corner to draw the walker on. Choose how many, and which of the two crystals carries the light.
- **A mountainside** behind the scene: slopes, crags and gullies that rise to a summit on one side and open to a pass on the other, with trees on it. *Ground > Mountain behind*.
- **Framed by rule:** a seed finds its own view: homes with the cliff and the mountain behind them, or the best line of sight through the halls.
- **Finer rock for the same cost:** rock and snow are meshed more finely and then thinned where they are flat, so corners stay sharp and faces stay cheap.
- **In every file:** the library generates all of it from a recipe, and packs and GLB files carry the mountainside, the caves and their lamps.

![V0.22: Winter camp under its mountain, and a lake hall lit by crystal lamps](docs/images/v0-22-showcase.jpg)

## V0.21 rock from close by

- **No stray triangles:** ledges thinner than the mesh no longer leave single dark triangles, and snow ends in soft curves.
- **Snow edges of their own:** snow and dust go by the slope of the place instead of a single triangle, and layers of snow fray out where they thin. This holds in the Lab, in packs and on WebGPU.
- **Choose the mesh:** *Look > Display > Rock and snow mesh* goes from Coarse to Finest. `meshes` in `config/dressing.yaml` holds the numbers.
- **Broken cliffs:** *Stepped shoulders* and *Gullies* work on every massive cliff and tor. Winter camp uses both.
- **Crystal caves:** ribbed pillars with light round their edges, and broken rock round the root of every great crystal. Each has a slider.

![V0.21: Winter camp under stepped cliffs, crystals bedded in rock, and red rock before and after](docs/images/v0-21-showcase.jpg)

## V0.20 measured on real graphics cards

- **Effects without the stall:** on Windows, sun shafts and depth blur copied the whole picture through the processor each frame. They no longer do.
- **Caves** leave out what they do not show: rock caves the ice, closed caves the sky, dry faces the mirror. WebGPU packs skip ore, lichen and moss where none grows.
- **Crystals** run from a deep root to a bright tip, with planes and clouds inside. Wet rock shows how it is broken.
- **The same rock everywhere:** shapes no longer depend on how a browser rounds powers.
- **Walk:** the camera stays in front of rocks and crystals, and starts where you can see the walker.

![V0.20: crystals with depth, a clear start for the walk, and a trail bank without dark corners](docs/images/v0-20-showcase.jpg)

Measurements: [round 1](docs/webgpu-performance.md) and [round 2](docs/performance/round-2/notes.md).

## V0.19 sand that moves

- **Footprints in sand** cave in: their walls slide until they lie at rest. Feet throw up dust and single grains.
- **Sand pours off ledges**, now here and now there, and lands in small clouds. Streams of it run over the dunes and blow off the ridges.
- Every desert scene has it. *Loose sand* is under Ground; *Snow or sand running off ledges* is a weather setting that works in snow as well.
- **Walk** has a small restart button in the corner and a quieter readout.

![V0.19: sand off the ledges, a dust storm, and footprints that cave in](docs/images/v0-19-showcase.jpg)

## V0.18 crystal caves

- **Crystals** stand in fans on the banks, hang from the roof, crust the walls like a geode and lie across a hall as giant beams. Light is followed through each one from face to face, so colour deepens where it is thick.
- **They light the cave:** rock, water, mist and drifting motes take the colour of the crystals beside them.
- **Eleven species**, two to a cave: amethyst, rock crystal, rose quartz, citrine, smoky quartz, selenite, emerald, ruby, fluorite, and two that glow. `config/crystals.yaml` holds them all.
- **Four scenes:** *Azure crystal lake*, *Amethyst hollow*, *Hall of giant beams* and *Dusk warren*. The new *Crystal cave* has walls of broken rock; ice caves can grow crystals too.
- Models of a cave are exported with their crystals and the light they throw.

![V0.18: azure lake, amethyst hollow, giant beams and dusk warren](docs/images/v0-18-showcase.jpg)

## V0.17 a winter camp, and snow that keeps its edges

- **Winter camp:** a new preset. Log cabins stand under tall bedded cliffs with snow on their ledges, and a churned track leads in.
- **Clean snow edges** (*Shape*): snow stays finely meshed on coarse rock, and loose scraps on steep faces fall away. It works on every formation and is off elsewhere.
- **Weathered timber** (*Trails*) silvers the wood of cabins. Roof snow now lies whole until the thaw is strong enough to break it, and walls under a roof stay free of snow.
- **Rugged ranges:** a skyline with ribs and gullies, and a *Shaded gulch* ambience, for any scene.

![V0.17: log cabins under snowy cliffs](docs/images/v0-17-showcase.jpg)

## V0.16 every layer on WebGPU, and a road in the thaw

- **WebGPU:** the material for rock packs is built from the same layers as the WebGL one: ore, ice, veins, paint, joints, dust, crusts and lichen discs joined moss, stains and snow. One rock can also blend into the ground it stands on.
- **Thaw road:** a new preset in low sun. Roof snow has cracked into slabs and slid, laths show between them, icicles hang at the hem, and water that mirrors the sky stands in the ruts.
- **Two sliders** make it: *Broken roof snow and icicles* under Trails, and *Meltwater in the ruts* under Snow. Both are off elsewhere.
- **Mended:** the wagon road of *Snowbound road* had vanished under its snow since V0.12.

![V0.16: the thaw road, and packs with moss, ore and ice drawn on WebGPU](docs/images/v0-16-showcase.jpg)

## V0.15 rock packs for games

- **Built ahead of time:** a pack is a binary glTF file with all levels, baked shade, collision, walkable ground, trails and the recipe. A canyon loads in about 0.05 seconds where building it in the browser took 7 on the same machine.
- **Few draw calls:** bodies are joined, so a level of the moss terrace is one mesh. A vertex takes 32 bytes on the graphics card instead of 104.
- **The library's own shader** draws packs under `WebGLRenderer`. Under `WebGPURenderer` a node material has scan, stains, moss, lichen, wetness and snow.
- **Many copies:** `RockField` draws each level once for all copies that need it, and skips those out of view.
- **Caching:** every pack has a key made from its recipe. Bake with the `stone-pack` command in your build, or in a worker on the first visit and keep packs in the browser.
- **In the Lab:** choose *Library* in the export dialog. [How to use packs](docs/packs.md).

![V0.15: one pack under both renderers, 81 copies of another, and the export dialog](docs/images/v0-15-showcase.jpg)

## V0.14 leaner models

- **A seventh of the size:** a canyon with three levels and textures takes 1.7 MB instead of 12 MB with the Web choice, and looks the same up close.
- **Textures:** JPEG, WebP, PNG or GPU textures (KTX2), which stay packed on the graphics card and take about a quarter of its memory.
- **Simplify by centimetres:** triangles go as long as the shape moves by no more than 1, 2 or 4 cm; farther levels may move more.
- **Distances that are measured:** the dialog says from how many metres each level looks like the nearest one, and the file carries them as `lodDistances`.
- **Tighter vertices:** 20 bytes each instead of 44, less when compressed. [How to load the levels in three.js](docs/export.md).

![V0.14: the canyon exported plain and with the Web choice, and the dialog with sizes and distances](docs/images/v0-14-showcase.jpg)

## V0.13 carving, and models for games

- **Carve a formation:** the pencil opens Crack, Opening, Ledge and Plateau for every cliff, tor and column field. Tap the rock, then drag the dot to move it and the ring to size it. *Suggest* finds places by itself: clefts, a way through where the rock is thin, or ledges that climb the rock in jumps.
- **Kept as settings:** carvings are cut into the solid before it is meshed, so every level of detail, mining, walking, links and library recipes have them.
- **Export for an engine:** one tap for Web, Unity, Unreal or Godot sets files, collision, textures and mesh data. Every level shows its triangles, vertices and measured size, and the total says what goes to meshes, textures and collision, and how much graphics memory it takes.
- **Smaller models:** meshopt ordering, quantised or compressed meshes, simplifying to 75, 50 or 25 %, and textures of 1024 or 512 pixels.
- **More in the file:** a light collision mesh, the walkable surface as a start for navigation, and the ground round the rock.

![V0.13: ledges cut up a canyon tower, the walkable surface of an exported model, an opening being carved, and the export dialog with sizes](docs/images/v0-13-showcase.jpg)

## V0.12 pulling masses, and a quicker Lab

- **Masses:** the new first tool of Sculpt puts a dot on each lump of a rock and a larger one on its centre of gravity. Pull a lump and it moves as a whole; pull the centre and the rock leans, rises or settles while its foot and its volume stay.
- **Reach:** a ring shows how far a pull goes. Drag its dot, turn the wheel or move the bar, up to 5 metres; the last pull is made again with the new reach.
- **Walking on what you see:** walkers, villagers and the scale figure stand on the drifts as drawn, and tracks in the snow follow the walker as far as he goes.
- **Presets on stage:** tap the name at the top left for every preset, by world.
- **Mine** and its tools are dimmed where they cannot work. The tooltip, or a tap, says why.

![V0.12: tracks over a drift, the preset menu, a boulder with its masses, and the same boulder raised by its centre of gravity](docs/images/v0-12-showcase.jpg)

## V0.11 living snow

- **Six kinds of snow** under Floor: fresh powder, wind-carved, old crust, wet, glacier snow, and the plain white cover of before. Fluffiness, blue light within, lumps, pillows, wind ridges, glitter, glaze and snow blowing over the ground are sliders, and snow on the rocks follows.
- **Tracks:** boots, several people, a horse, a wolf, a sledge, a wagon road or a waded trench. They are pressed into real ground with raised rims and loose lumps, go round rocks, end at water, and can turn to slush or be snowed in again. *Walk in this snow* sets you down in it: you sink in, plough a furrow and kick up powder.
- **Powder in the wind:** plumes stream off the crests and sheets of loose snow run over the ground, glowing where the sun is behind them.
- **Four scenes:** a sunrise with drifting powder, a powder ridge in low sun, a snowbound road and a whiteout. The six older snow scenes wear the new snow; *Plain white* brings their former cover back.
- **Weather and light:** fine powder and blizzard, and four ambiences for any rock: sunrise on snow, winter sun, mountain shade and white storm. Homes can lie under deep snow.

![V0.11: powder streaming off a rock at sunrise, a wagon road through a snowed-in hamlet, footprints over a powder ridge and a storm](docs/images/v0-11-showcase.jpg)

## V0.10 ice caves and Gaussian splats

- **Ice caves:** six caves to stand in, walk through and mine, from a blue tunnel at sunset to a snowy hall and a flooded tunnel. Shape, scallops, clarity, veins, stream, sun and lantern are settings.
- **Mining clear ice:** cracks run into the wall as white sheets, holes turn deeper blue, and icicles snap off.
- **Three looks:** Shader, Splats and, where light enters the rock, Hybrid, with a Compare divider. Splats are made from any scene of the Lab or read from your own PLY, SPZ, SOG, SPLAT and KSPLAT files, which stay on your device.
- **Export:** caves as GLB with collision and baked light; splats as PLY, SPZ or GLB with `KHR_gaussian_splatting`.

![V0.10: a blue ice tunnel at sunset, a snowy ice hall and a flooded tunnel](docs/images/v0-10-showcase.jpg)

## V0.9 mining

- **Mine:** strike rocks and cliffs with a pickaxe, hammer, drill or cutting beam. They crack, split into solid pieces that fit together, and fall under physics against everything around them.
- **Cliffs:** holes grow along beds and joints into caves, and undermined spires come down.
- **Materials:** 50 of them, each with its own look, veins and way of breaking, plus your own with your own textures.
- **Library:** pieces, cracks, damage and the default break animation, which a game can replace as a whole or in parts.

![V0.9: chunks mined out of a desert cliff, a granite boulder broken into blocks, and ore in four scenes](docs/images/v0-9-showcase.jpg)

## V0.8 trails, homes and villagers

- **Trails:** up to three paths wind up a formation to rest spots and a viewpoint, cut into the rock with a trodden bed. Count, width, steepness, winding, wear and climb are sliders, and every tested trail is walked on the real collision mesh.
- **Homes and people:** stone huts, mud-brick houses and log houses on flat ground beside the trails, with lit windows and villagers who stroll between them.
- **Hamlets:** three new scenes, in a canyon, on a mountain and in a valley. Other scenes can have trails and homes too; they are off by default.
- **Exports:** trails and homes are in the recipe output and named in the GLB.
- **Lighter scanned rock:** the middle level is about half of the nearest and the far one about a fifth, and slim cliffs read as solid stone.

![V0.8: a canyon hamlet with two trails, a stone hut in the snow and a log house in evening light](docs/images/v0-8-showcase.jpg)

## V0.7 scanned rock, scene size and levels of detail

- **Rock source:** a switch at the top of the menu builds the same scene fully procedurally or clad in detail pieces, 18 scanned and 3 sculpted.
- **Whole scene or rock by rock:** pick the pieces for everything at once, or tap one rock and give it its own.
- **Scene size:** from half to four times as designed. Masses grow, while beds, cracks and texture stay life-size.
- **Levels of detail:** one to five, each with its density and distance, shown on stage and written into recipes and exports.
- **Export:** one GLB with all levels or a file per level, with collision hulls or a collision mesh if wanted.

![V0.7: a red basin and a snow pass built from scanned pieces](docs/images/v0-7-showcase.jpg)

## V0.6 ambience and deep snow

- **Ambience:** ten moods that go round any rock, from a northern day to a dust storm, picked at the top of the Light panel.
- **Picture effects:** bloom, sun shafts, depth of field, colour grading, vignette, colour split and grain, all optional sliders and off at low quality.
- **Weather:** falling snow and blowing dust that follow the wind.
- **Deep snow and ice:** a frozen shore with laden conifers, a glacier field and a snowed-in mountain outcrop.
- **Desert:** calm worn faces with breaks gathered at ledges and crowns, and rock in the foreground and the distance.

![V0.6: a frozen shore by day, at sunset and at night, a glacier field, a red basin, a canyon wall, pillars in a dust storm and an amber valley](docs/images/v0-6-showcase.jpg)

## V0.5 worlds

- **Desert:** bedded sandstone with overhangs, balanced caps, wind pockets and real arches, in five scenes from one basin spire to a pierced canyon wall. Bedding, undercut, overhang, pockets and arches are sliders.
- **Air and ground:** haze that thickens towards the ground and glows towards the sun, a sun disc, mesas and peaks on the horizon, dunes with wind ripples and drifts, cacti and scrub.
- **Snow, moss and amber:** a wind-torn snow pass, a moss terrace and a golden valley. Snow and moss are bodies with real thickness, from torn patches to deep pillows.
- **Worlds shelf:** the library groups every preset by the kind of place it belongs to.

![V0.5: wind arches, a red basin, an amber valley, a moss terrace, pillars in a dust storm and a snow pass](docs/images/v0-5-showcase.jpg)

## V0.4 formations, moss and a touch editor

- **Formations:** hero cliffs, spire groups, basalt columns and mossy ledges grown from one seed, with real clefts, ledges you can walk on and paving. Columns, heights, cleft depth, crown, erosion, ledge levels and more are sliders.
- **Growth and ground:** moss with thickness, lichen, stains, baked contact shade, grass, ferns and litter.
- **Carved rocks:** rolled bevels, cracks cut into the mesh, waists, leans and split blocks.
- **Editor:** rebuilt around touch, with sheets on phones, search, locks and randomise, compare, picture export and share links.

![V0.4: hero cliff in the editor, a carved collection and basalt columns](docs/images/v0-4-showcase.jpg)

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

`npm run build:app` builds the Lab and `npm run build:lib` the package. `npm run pack:check` verifies everything, then installs the packed package in an empty project and uses it.

## Deploy the Lab to GitHub Pages

```bash
npm run deploy
```

The deploy command builds the Lab and publishes `dist/` to the `gh-pages` branch. In the repository's GitHub Pages settings, select **Deploy from a branch**, then choose `gh-pages` and `/ (root)`.

## Use the rocks in your own game

```bash
npm install @drusniel/procedural-stone three
```

```ts
import { createRockRecipe } from '@drusniel/procedural-stone/presets';
import { createRock } from '@drusniel/procedural-stone/three';

const rock = await createRock(createRockRecipe('moss-blanket'));
scene.add(rock.object);
```

Any rock you make in the Lab can be exported as a recipe from its menu and built the same way. See [docs/library.md](docs/library.md) for levels of detail, collision, workers and textures, and [examples/three-rocks](examples/three-rocks) for a complete scene.

## What you can do

- **Stone** mode: one rock. Pick a clipped, fractured or carved form, or an imported model, then adjust its shape and surface stages.
- **Cluster** mode: a family of rocks. Carved rocks compose a collection in size tiers, fractured rocks a tor, and formations a whole scene.
- **Field** mode: streamed chunks of the original stones over rolling ground, with the same LOD split the world uses.
- **Walk** mode: walk and jump over the scene, or over platforms cut from the current rock. **Analyse** sends a pilot along the course and reports what it passed.
- **Mine** mode: strike the rocks on stage with a pickaxe, hammer, drill or cutting beam until they crack, give way and fall apart under physics, against the ground and whatever stands beside them. Break the pieces again, gather what glows, and export the broken rock as named pieces. The project stays as it is.
- **Sculpt:** grab, move vertices, inflate, carve, crack, smooth, flatten and chip, stored as a layer over the generated mesh.
- **Looks:** realistic, stylised, hand-painted, toon, low poly and clay.
- **Performance:** frame statistics, scene inventory and a benchmark that adds one feature at a time. See the [performance roadmap](docs/performance/roadmap.md) for priorities, measurements and acceptance tests.

Export GLB keeps vertex colours and bakes the scanned texture. Drawn cracks, veins, moss fronds and the looks are shader or scene effects and are not baked into the file. Autosave lives in `localStorage`; Save and Open use project files.

## Architecture

- UI and state: `src/ui/*`, `src/app/*`, `src/engine/*`
- Public npm boundary: `src/library/*`
- Rock kernels, free of Three.js: `src/world/stones/` (clipped), `fractured/`, `faceted/` (carved) and `formation/`
- Stages, materials and compositions: `src/stones/*`
- Shaders: `src/world/stones/*Shader.ts`; ground: `src/floor/*`; snow and tracks: `src/snow/*`, numbers in `config/snow.yaml`; moss, plants and litter: `src/dressing/*`
- Mining: `src/mining/*` for the library, `src/mine/*` for the Lab; numbers in `config/rubble.yaml` and `config/mining.yaml`
- Sculpting: `src/sculpt/*`; walking test: `src/walk/*`; profiler: `src/performance/*`
- Settings: `config/*.yaml`. Run `npm run generate:config` after editing them.
- Library pictures: `scripts/render-thumbnails.mjs`
- How the rocks are judged against reference images: [tools/gauntlet](tools/gauntlet/README.md)

## Other Drusniel projects

| Project | What it is | Links |
|---|---|---|
| Lore | The world of Drusniel: its story, realms and peoples | [Site](https://www.drusniel.com/) · [Code](https://github.com/danielsobrado/drusniel) |
| Gods' End | A third-person exploration demo in the browser, set in that world | [Play](https://gods-end.com/) · [Code](https://github.com/danielsobrado/drusniel-gods-end) |
| World Builder | Three.js WebGPU RPG world builder, editor and simulation on Azgaar maps | [Code](https://github.com/danielsobrado/drusniel-world-builder) |
| Stones | Boulders, cliffs, spires and carved rocks *(this project)* | [Lab](https://danielsobrado.github.io/drusniel-procedural-stones/) · [Code](https://github.com/danielsobrado/drusniel-procedural-stones) |
| Houses | Medieval houses, towers, gates, walls and street props | [Lab](https://danielsobrado.github.io/drusniel-procedural-houses/) · [Code](https://github.com/danielsobrado/drusniel-procedural-houses) |
| Textures | Layered procedural materials, with PBR export | [Lab](https://danielsobrado.github.io/drusniel-procedural-textures/) · [Code](https://github.com/danielsobrado/drusniel-procedural-textures) |
| Valleys | Grass, trees, undergrowth and whole planted valleys | [Lab](https://danielsobrado.github.io/drusniel-procedural-valleys/) · [Code](https://github.com/danielsobrado/drusniel-procedural-valleys) |
| NPCs | Medieval townsfolk of six races, plus animals and monsters | [Code](https://github.com/danielsobrado/drusniel-npcs) |
| Population Simulator | Deterministic town simulation of people, trade, rumours and plots | [Lab](https://danielsobrado.github.io/drusniel-population-simulator/) · [Code](https://github.com/danielsobrado/drusniel-population-simulator) |

## Licences

The library is CC BY-NC-ND 4.0. The Lab and its assets are covered separately: see [LICENSE-LAB.md](LICENSE-LAB.md) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
