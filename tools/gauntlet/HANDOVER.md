# Handover, 24 December 2026

State of the work for a session that starts without any memory of it. The method is in README.md, builders get BRIEF.md,
critics only JUDGE.md, scores are in STATUS.md.

## Branches

| Branch | State |
|---|---|
| `main` | V0.9: rocks and cliffs can be mined, 50 materials, own materials and textures, physics animation in the library |
| `w/icecave` | V0.10, shader ice: cave formation, water, ice material, presets, first wiring of mining. Not merged |
| `w/splats` | V0.10, Gaussian splats: file formats, sampler, look switch, compare, own files, export. Not proven on screen. Not merged |

## V0.9, open points

- Copper outcrop: chunks broken from a cliff looked like crumpled paper before the last merge of break shapes. Look again.
- Nobody has listened to the sounds. They were only measured.
- Speed on a phone or a real graphics card has never been measured.
- Mining of formations clad in scanned pieces is weaker than of generated ones; see `docs/library.md`.
- Blind critics have judged nothing since V0.6.

## V0.10 ice caves

Goal in the owner's words: very realistic ice caves that can be mined and cracked, with Gaussian splats or just shaders, several options
to try and to export. Three looks over one cave: Shader, Splats, Hybrid, and a Compare view with the same camera.

Progress picture: `docs/images/v0-10-ice-cave-progress.jpg` (shader look).

What is taken from the research on ice, and what is left:

- Walls stay opaque and their depth is faked. Real transmission only on a few thin icicles, off on phones.
- Refraction index 1.31: 1.8 % reflection head-on, 34 to 58 % at 80 to 85 degrees. Dim head-on, bright wet rims.
- Two lobes: a sharp water film (roughness 0.04 to 0.12) over rougher ice (0.2 to 0.35) and matte rime (0.3 to 0.6 and more).
- Absorption by real thickness from the distance field: clean ice about #b3f4fc over 2 m, dirty #a3e7e1, bubbly #317fa1 over 1 m. No violet.
- Scattering is peaked forwards (g about 0.75): glow towards the light, not everywhere.
- Inner layers fade with depth (0.75, 0.45, 0.25), get cooler and swim under the surface normal.
- Scallops in loose hexagonal packing with one steep and one gentle side, small ones riding on large ones.
- Contrast from a blown-out mouth to deep dark; low mist; wet stones darker and glossy.
- Left out: a move to WebGPU and node materials (it would break every other look), baked UV thickness maps, wavelength splitting,
  screen-space reflections, froxel fog.

Still to do: finish both branches, merge, hybrid look, mining with cracks in clear ice, walk mode in the cave, exports (GLB with levels and
collision, PLY, SPZ, GLB with KHR_gaussian_splatting), thumbnails, tests, documentation, three blind critics for each cave preset.

## Working without a graphics card

- `gallery.py` shows the fast way: load in a small window, stop the draw loop, tick once a second, draw only the kept frame large.
- `film/` holds the scripts that record mining: `lib.py` steps the clock, `rocks.py` films broken rocks, `cliffs.py` plays blows on formations.
  They are working tools, written for one purpose each; ports and paths need adjusting.
- The full test suite takes 10 to 20 minutes on two cores. Run it once per merge, and never beside captures: tests time out under load.
- Sample points that line up with level beds give false volumes; scatter them.

## Lessons

- Merge often. Two branches that each pass can fail together; run the full suite after every merge and before every push.
- Look at the merged pictures. Reports of builders were honest, but faults such as petal-shaped pieces were only seen in the video.
- Builders must commit every 10 to 15 minutes: usage limits and restarts stopped them five times and cost no committed work.
- Two builders at a time last about as long as the five-hour limit; three or more hit it early.
- Say in the task what a builder must not touch, and who works next to it.
- `node_modules` in worktrees is a link to the main one: install packages only in the main checkout.
