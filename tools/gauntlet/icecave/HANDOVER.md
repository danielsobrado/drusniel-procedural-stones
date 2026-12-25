# Ice cave, state of branch `w/icecave`

The picture is strong; mining, walking, export, thumbnails and tests are open. `rounds.jpg` shows the rounds so far.
Read `../HANDOVER.md` on `main` for the goal and for what is taken from the research.

## What works
- Seen in the Lab: blue-tunnel, crystal-skylight, dirty-ice-gallery, pillared-ice-hall; light, picture effects, camera inside.
- Seen only in the harness: looks of snowy-ice-hall and flooded-ice-tunnel. Those presets and the ambience cave-overcast were never opened.
- Written, never tried: camera collision (`confine`), Inspector groups "Ice cave" and "Clear ice", scene size, low and medium quality,
  levels of detail, every crack, bruise and fresh-face effect.

## Files
- `src/world/cave/` (no three.js): `CaveShape` distance functions (positive in air) with authored tables; `CaveField` the 2.6 m lining;
  `CaveFormation` pieces: lining (place 0, minable), outside (place 1, distant), icicles, blocks; `CaveLight` a coarse volume at 0.42 m
  (distance to ice, ice towards the sky, openness to mouth and skylight); `CaveFloor`; `CaveBodies`.
- `src/cave/`: `caveShader` (light, mirror tracing, mist, clear ice, cracks), `CaveView` (uniforms, sky, floor, water, stones, lantern, mirrored
  render, `freeze(material)`, `confine`), `iceTextures`.
- Settings: `config/caves.yaml`, `cave*` keys in `lab.yaml`, `interface.yaml`, `massings.yaml`, ambiences `cave-*`, `src/stones/presets/caves.ts`.
- The mouth is at z = -length/2 and the viewer looks along -z; sun azimuth 180 shines straight in. Water stands at y = 0.
- Attribute `ice`: x is how far a face stands proud, y is 1 on fresh faces and -1 on the snowy outside.

## Numbers
Blue tunnel: lining 89,806 triangles, whole frame 794,192 with floor, water, stones and the mirrored render: too much for phones.
Building takes 4 to 10 s, the snowy hall 13 to 18 s. Nothing was measured on a real graphics card.

## Tests
`tsc` passes; worlds, ambience and interface tests pass. Not run: full suite, formation and library-recipe tests, both builds. Fingerprints of the
existing presets are NOT proven. The cave has no tests. Tests that loop over all formations now include the cave and may be slow or fail.

## Faults, largest first
1. Mining is unproven. Shards lose the `ice` attribute in `mining/ShardMesh.ts`; `StageSolid.ts` fills it from `fresh`.
2. Against the reference: near walls lack crisp white and cyan veins; the sun is a pale disc instead of a burst with a long gold path on the water;
   no bright side opening and hardly any warm rims; the mountains outside look like a slab.
3. A jagged hole in the roof of the flooded tunnel, probably fixed by a clamp in `hollow`; small dark triangles in walls. Draw again.
4. Hard straight edge between sunlit gravel and water in the blue tunnel.
5. Snowy hall: ragged snow on the steps, coarse spires that seem set on top of the snow, dull frozen pool, flat blue snow.
6. Noon presets too teal; dirt beds of the banded gallery weak. Lantern and moonlight too dark.
7. Mirror, light volume and `confine` know nothing about mined holes.

## Next
1. Strike walls, a pillar and an icicle in the Lab (`../mine.py` as a pattern, but stay out of single mode).
2. Draw all six presets in the Lab and fix faults 2 to 6.
3. Walk mode on the cave floor (`App.enterWalk`, `buildSceneCollision`).
4. Export: `collectExportMeshes` skips floor, water and stones; baked lit colours, collision and levels are missing.
5. Thumbnails, phone budgets, docs, cave tests, fingerprints of old presets, full suite.

## How to draw it
- Quick, cave only, 30 to 60 s: copy `harness/` files back (`cave-dev.html` to the root, `dev.ts` to `src/cave/`), start Vite on port 5206, then
  `python3 shoot.py OUT.png W H ['{json overrides}'] [-- next shot]`; defaults in `base.json`. Paths inside the scripts need adjusting. Its light
  settings can drift from the Lab's ambiences.
- Real Lab, about 90 s: `python3 lab.py OUT.png W H PRESET ['js'] [-- next]`; allow 200 s or more.
- `pair.sh` puts a picture beside a crop of the reference.

## Lessons
- Cylindrical mapping of the ice textures causes hair-like streaks; keep the three-sided mapping.
- Bright outlines on every hollow look like light on a pool floor; shading by slope looks like ice.
- Relief finer than three mesh cells (0.13 m each) turns into blobs; put it into the shader.
