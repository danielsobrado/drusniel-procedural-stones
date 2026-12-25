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

## Two gates
- `caveSculpt` (blue tunnel): walls from `CaveShape.carving` (ledges, scallops of many sizes, foot notch), and in `iceLight` the branch `carved`:
  brightness comes from thickness and from faces turned to the light, not from how far a point stands proud. At 0 nothing of it runs.
- `caveShelf` (flooded tunnel): ice shelf along the water, relief on hanging masses, broken reflection (`uCaveChop`).
Critics rejected glowing lines on a smooth wall twice. Keep relief in the mesh and light it from the openings.
`tri.sh NEW OLD REF` puts three pictures side by side.

## Known faults, largest first
1. Blue tunnel: one blue hue still rules; the loose blocks have no dense core of their own; the side room is hardly to be seen.
2. Snowy hall: walls are still the even net of cups; the far wall behind the left spire is dark; small spires look alike.
3. Flooded tunnel: hanging masses melt into the roof so far that few still read as such; the foreground water is dark.
4. Walking straight on from the start of the blue tunnel ends after 6 m at blocks and stones on the left bank.
5. High draws 465,000 to 720,000 triangles with its mirror pass; low 99,000 to 140,000 without it.
6. Damage loaded outside the Mine tab does not open the light volume. No figures from a real graphics card or phone.
