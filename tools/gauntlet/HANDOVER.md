# Handover

State of the work for a session that starts without any memory of it. The method is in README.md, builders get BRIEF.md, critics only
JUDGE.md, scores are in STATUS.md. Details of the ice caves are in icecave/HANDOVER.md.

## Where things stand

`main` holds V0.28 and is deployed: low ground in the shade of a ridge, cave views through archways to a far light of its own colour, crystals graded from dark roots to bright tips, snow banked on ledges, sculpted cave walls with hanging stone, first views through archways, winter thickets, trees from the library on any ground, broken crystals, trees and snow in models, faulted cliffs, a foreground by rule, broken ledges, rooted crystals with bright cores, walkable caves laid out by rule with crystal lamps, a mountainside, views by rule, finer rock that is thinned, sand that moves, crystal caves, and from before a road in the thaw, all layers on WebGPU, rock packs for games, carving formations and exporting them for engines, pulling masses in Sculpt, a preset menu on stage, reasons why something cannot be mined, snow with tracks, powder and wading, and from before procedural and scanned rocks, scene size and levels, trails with homes and villagers, mining of rocks and cliffs,
50 materials and own ones, ice caves, Gaussian splats. No unmerged work is left on other branches.

## Open, largest first

1. The ice caves beat their references, but nobody takes them for photographs (realism 5 to 6.5 of 10). Fix icecave/critics-3.md, then
   judge against sharp photographs of glacier caves.
2. Nothing has ever been measured on a real phone or graphics card. The owner should get a short checklist to read out frame times.
3. Nobody has listened to the mining sounds; they were only measured.
4. Copper outcrop: chunks broken from a cliff once looked like crumpled paper. Break shapes have changed since; look again.
5. Splats: clear ice is softer than the shader; 2 million splats, the shine option, phones and real graphics cards are untried. Splat files hold rock
   only: ground, plants, water and lights stay meshes. An export has not been opened in an independent viewer.
6. Mining a formation clad in scanned pieces is weaker than mining a generated one. Some shards in low sun have pale pink faces.
7. Villagers have plain faces and stiff arms; paths on grass are hard to see from afar; trails often end below the climb that was asked for.
8. Pieces on arches, pillars and `basalt-columns` look like cloth or a massif; the procedural source is better there.
9. Hero cliff, basalt, split columns, tor, moss boulder, spires and the worlds of V0.5 have not been judged since; see STATUS.md.
10. Older wishes: picture pickers for ground, sky and palette, the performance screen on phones, instancing in the library, a ground-cover test.

11. Snow (V0.11): the road scene loses to the owner's game picture; the list is in STATUS.md. `mountain-hamlet` draws about 600,000 triangles at high
    quality, `high-country` about 490,000. Powder clouds overlap a lot, so measure fill rate on a phone first.

## Snow, where things are

- `config/snow.yaml` (kinds, tracks, powder, wading), section `snow` of `lab.yaml`. `plain` compiles the floor and rocks without any of it: same pixels as before.
- `src/snow/`: `snowShader` (light, grain, glints; shared by floor and rocks), `floorSnow` (tracks, slush, ridges, streaming), `TrackField` and `layTracks`
  (heights on the processor), `SnowTracks` (map, fine ground, lumps), `Powder` (plumes, sheets, puffs), `Footsteps`.
- Fine ground replaces the coarse floor tile by tile; its borders return to the coarse surface, or gaps open.
- Step `weather`, `powder` and the floor's wind by hand when filming; the first frames of a gust are empty.

- Everybody stands on `FloorSystem.topAt`, the ground as drawn; walkers collide with `FloorSystem.solid`. The platform course alone has level ground.
- The marked window of `TrackField` moves with the walker and keeps what leaves it. Fine ground goes to the tiles nearest to the walker.

## Sculpting, where things are

- `src/sculpt/SculptPull.ts`: lumps, centre of gravity and pulls, always worked out from the rock before the pull, so a changed reach can repeat it.
- `src/engine/SculptHandles.ts`: dots and reach ring. Settings in `sculpting` of `interface.yaml`.
- `src/mine/mineObstacle.ts` and `toolStrength.ts` decide what can be mined and with what.

## Carving and export, where things are

- `config/carving.yaml`; `src/world/stones/carve/`: `CarveField` (distance to what is taken out), `RockWork` (carvings and trails as one step in `FormationMesh`),
  `suggestCarves` (places found by rays). `src/app/CarveSession.ts` and `src/engine/CarveController.ts` are the tool. Carvings live in `formation.carves`.
- `config/export.yaml` holds engine targets, choices and their texts. `src/export/ModelExport.ts` builds, `optimiseGlb.ts` rewrites the GLB with meshopt,
  `measureGlb.ts` reads the sizes. What was measured is the file that is saved. `levelError.ts` works out distances, `gpuTextures.ts` packs KTX2 in a worker.
- Normal maps need UASTC: ETC1S blurred the relief of the rock. Lossless PNG normal maps were half of every file before.

## Owner's standing decisions

- Existing presets stay as they are. New looks come as new presets with neutral names: no game titles or brands in the repository.
- Up to 500,000 drawn triangles for a scene at high quality; clearly less at medium and low.
- Everything visible is a setting. Numbers live in `config/*.yaml`; run `npm run generate:config` after edits.
- KISS, YAGNI, SOLID; few, generic comments. The library core stays free of three.js, the browser and physics.
- Only assets whose licence allows redistribution, credited. Reference pictures never enter the repository.
- Work goes to `main` and is deployed after every round. Nothing is published to npm. The world builder and texture repositories are read-only.

## Working without a graphics card

- `gallery.py` shows the fast way: load in a small window, stop the draw loop, tick once a second, draw only the kept frame large.
- `film/`: `lib.py` steps the clock, `rocks.py` films broken rocks, `cliffs.py` plays blows on formations. Working tools; adjust ports and paths.
- `icecave/`: `lab.py` draws a cave in the real Lab, `shoot.py` the cave alone.
- Splat pictures need `await stoneLab.splats.sorted()` before they are taken.
- The full suite (`npm run pack:check`) takes 10 to 30 minutes on two cores. Run it once per merge. Tests can time out beside captures.
- Sample points that line up with level beds give false volumes; scatter them.
- Poly Haven and similar asset hosts are blocked from the shell; GitHub and npm work.

## Lessons

- The cave looks use neutral tone mapping, which bleaches light above its limit: cap a strong colour just below it instead of adding saturation.
- `shoot.py`-like captures must load a scene once at the wanted width first: trees that frame a view depend on the width of the picture at the time they are planted.
- An option of the library that does nothing without another one is a trap: check each in a plain three.js page, not only in tests.

- Merge often. Branches that each pass can fail together: run the full suite after every merge and before every push.
- Judge every round blind, also what won before: one round looked better to its builder and to the orchestrator and lost all nine verdicts.
- Look at merged pictures and at video frames. Petal-shaped pieces and a black hole were seen only there.
- Builders commit every 10 to 15 minutes. Usage limits and restarts stopped them often and cost no committed work.
- Two builders at a time last about as long as the five-hour limit; three or more hit it early. Three critics cost very little.
- Tell a builder what not to touch and who works beside it. Never use `pkill`; stop processes by their id.
- `node_modules` in worktrees is a link to the main one: install packages only in the main checkout.
- After an interruption check `git status` and the last commits, scan unreviewed work, then resume the same builder with a short list.

## Rock packs, where things are

- `config/pack.yaml`; raise `version` whenever the same recipe gives a different pack. `src/pack/`: `bakePack`, `packMeshes` (joins bodies), `packKey`,
  `readPack`, `packStore`, `packWorker`, `packShader` (lets the GLSL material read packs and copies).
- `src/library/three/{loadRockPack,packedRock}.ts` and `src/library/webgpu/` for the two renderers. `bin/stone-pack.mjs` is the command.
- Meshes of a pack are scaled by their size, so nothing may use `normalMatrix` for leaning normals or lengths in mesh units.
- `src/library/webgpu/`: `rockLayers` and `oreLayer` follow the GLSL of `StoneLayerShader`, `StonePatinaShader` and `StoneOreShader`; change both together.
- Left: material patterns, own images, drawn cracks, toon and clay in the node material; moss fronds in packs; trying it inside drusniel-world-builder (read-only here).

## Thaw, where things are

- `paths.thaw`: `thawedRoof` in `src/settlement/homes.ts`, numbers under `homes.thaw` of `config/settlement.yaml`; huts of stone and hide only.
- `snow.melt`: mush and pools in `floorSnow.ts`, track kind `thawed` in `config/snow.yaml`, ambience `snow-thaw`.
- `SnowTracks.unsent`: three.js sends only the update ranges, even the first time, so the map must go whole before any part of it.
