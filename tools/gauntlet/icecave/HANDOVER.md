# Ice caves: where things stand

Works: six presets, lighting by the hour, side room open to the sky, walk mode, mining of walls and pillars, icicles that snap
off, export with collision and baked light, three quality tiers, `CaveView` in the package, docs and tests.

## Files
- `src/world/cave/`: shape as a distance field (`CaveShape`), lining as a solid (`CaveField`), meshes (`CaveFormation`), spikes, spires
  and stones (`CaveBodies`), ground and stream (`CaveFloor`), coarse volume of light (`CaveLight`). No three.js.
- `src/cave/`: `caveShader` (ice, snow, ground, sky, mirror), `CaveView` (uniforms, ground, stones, water, sun flare, camera limits, holes),
  `iceTextures` (cracks, wisps, small cups), `CaveExport`.
- `config/caves.yaml`: skies and quality tiers. Shape keys start with `cave` in `lab.yaml`; look keys stand under `cave:`.
- Mining: `snap` cuts in `MinedFormation`, sheets in `CrackLines`, depth of a hole in the second number of `ice` (`cellMesh`).

## Conventions
Mouth at z = -length/2, viewer looks along -z, water at y = 0, sun bearing 180 shines straight in. Mesh attribute `ice`: how far a point
stands proud (-1 to 1), then 1 + metres of depth on fresh faces, -1 under snow, 0 on the old skin.

## Tools (dev server on port 5206)
- `lab.py OUT W H PRESET [js] [-- next]`: the real Lab with its loop stopped. Scripts: `mine.js` (replace JOBS), `walk.js`, `low.js`, `export.js`.
- `shoot.py`: the cave alone, faster; copy `harness/` files to `src/cave/` and the root first (git ignores them there).
- `fingerprints.test.txt`: copy to `tests/` of two trees with FP_OUT set, then compare the two files.

## Known faults, largest first
1. Noon presets are still rather uniform in hue; the banded cave shows its beds only near the floor.
2. Some shards in low sun have pale pink faces that look opaque.
3. The hole left by one blow is pale until its dust settles; only deeper holes read as dark blue.
4. Snowy hall: ragged snow on the steps, frozen pool still soft in its cracks.
5. The mirror pass draws a cave twice: 460,000 to 720,000 triangles on high. Low draws 104,000 to 137,000 without it.
6. Damage that is loaded outside the Mine tab does not open the light volume.
7. No figures from a real graphics card or phone yet.
