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

## After the critics' round
`caveFlutes` (0 to 1) turns nets of cups into long flutes with calm ice between: relief in `CaveShape.relief`, fine ribs in `iceFlutes`.
It also brings the notch at the foot, rows of blocky stones, worn masses, dark dense ice and light in the open side room.
A low sun turns ice gold by distance from the mouth (`warm` in `caveShader`); it needs a sky whose glow is redder than blue.
`cmp.sh PICTURE` puts a picture beside the blue tunnel's reference at the same height.

## Known faults, largest first
1. Blue tunnel: a thin red fringe on some ribs at the left; the rim of the mouth leans to yellow; ceiling flutes kink here and there.
2. Snowy hall: spires still read as cones. Flooded tunnel: hanging masses still read as cones.
3. The side passage in the blue tunnel is a lit recess rather than an opening with a view.
4. Walking straight on from the start of the blue tunnel ends at ice blocks and stones on the left bank; one has to steer round them.
5. The hole left by one blow is pale; only deeper holes read as dark blue.
6. High draws 460,000 to 720,000 triangles with its mirror pass; low about 105,000 to 140,000 without it.
7. Damage loaded outside the Mine tab does not open the light volume. No figures from a real graphics card or phone.
