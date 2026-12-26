# Gauntlet status

Last update: 2026-12-26. Scores are ours vs reference, out of 10, from critics who
did not know which was ours.

| Piece | Preset | Reference | Rounds | State |
|---|---|---|---|---|
| Carved collection | `cracked-collection` | user-cracked-rocks-wide | 4.5-6.5, 6-6.5, 6-6.5, then 6.5-5.5, 7-6.5, 7-5.5 | **Won, 3 of 3** |
| Hero cliff | `hero-cliff` | user-hero-cliff-3dt-sunset | 5-7, 5.5-6.5, 5.5-7.5, then 6-4.5, 6-7, 5.5-7 | Contested, 1 of 3 |
| Basalt columns | `basalt-columns` | user-columns-set-dark | 5-7, 5-7, then 7-6.5, 5.5-7, 6-7 | Contested, 1 of 3 |
| Split columns | `split-columns` | user-columns-set-dark | 5.5-8, 6.5-8, 6-8, 5.5-7.5 | Behind |
| Granite tor | `moorland-tor` | photo-tor-haytor-dome | 4-9, 4.5-9, 6.5-9, 6.5-9 | Behind a photograph |
| Moss boulder | `moss-blanket` | photo-moss-boulder-gullmarsskogen | 4.5-9, 5-9.3, 5.5-9.5, 5.5-9.5 | Behind a photograph |
| Spires | `spire-group` | photo-spires-old-man-of-storr | 4-9.5, 4-9.5 | Changed since, not judged again |

## New worlds

Three critics judged every pair in each round. All of them picked the reference, 0 of 3 for ours.

| Preset | Reference | Round 1 | Round 2 | Round 3 | Largest gap after the last round |
|---|---|---|---|---|---|
| `frozen-shore` | north-snow-rocks | | | 5-7, 4.5-5.5, 5-5.5 | Bare rock is a flat blue patch without planes; black holes in the summit and by the right dome |
| `amber-valley` | gow-amber-valley | 6-8.5, 6-8.5, 6-8.5 | 7.5-8.5, 6.5-8.5, 7-8 | 7-8, 6.5-8.5, 6.5-8.5 | The diagonal slab looks laid on; beds should run through the whole mass |
| `red-basin` | dune-basin-spire | 5.5-8.5, 6-8.5, 6.5-8.5 | 6-8.5, 6-8.5, 6-9 | 6-8.5, 6.5-8.5, 6.5-9 | Ledges are stacked round drums; the front cone is smooth; thin flakes on ledge tops |
| `desert-pillars` | dune-gap-pillars | 4.5-9, 5-8.5, 6-8.5 | 5.5-8.5, 5.5-8.5, 6-9 | 5.5-8.5, 6-8.5, 6-8.5 | Straight-sided block on block; fronts too bright for a sun behind |
| `canyon-wall` | dune-basin-fluted | | 6.5-8.5, 6.5-8.5, 6-9 | 5-9, 5.5-9, 5.5-8.5 | Separate lumps: ball on a neck, cone, boulders. Worse than round 2 |
| `mushroom-rocks` | dune-concept-mushrooms | 4.5-8, 4.5-7.5, 5.5-8 | 5.5-8, 5.5-8, 5-8 | 4.5-8, 5-8, 5-8 | Pedestals look like pots with sliced-off lids; seam and hole in the centre one |
| `wind-arches` | dune-arches | 5-9, 4.5-9, 6.5-9 | 5-9, 5-9, 5-9 | 4.5-9, 5-9, 4.5-9 | Legs and arms are ringed tubes; they need angular, undercut, tapering beds |
| `snow-pass` | tsushima-snow | 5-9, 5-9, 4.5-9 | 5-9, 5.5-8.5, 5-9 | 5.5-9, 5-9, 4-8.5 | Snow caps are shells with lifted rims; thin shards and open gaps |
| `moss-terrace` | tsushima-moss-terrace | 5-9, 5-9, 5-9 | 4.5-9, 4.5-9, 4-9 | | Moss lies like a carpet with a black underside |

Hard white dust streaks named in round 3 were softened afterwards. `glacier-field`
and `high-country` have not been judged. Capture any of them with
`--preset KEY --size 960x720 --wait 8000`; each scene brings its own camera.

Three rounds of tuning distance fields moved the scores little. Light, air and
setting improved most; the shape of the rock is what still loses. Forms read as
stacked primitives, and one noise texture covers every face at one scale.

## Judging shots

```
hero       --preset hero-cliff --size 1065x909 --wait 20000 --az -9 --el 3 --dist 15 --target=-1.4,3.2,0
basalt     --preset basalt-columns --size 960x820 --wait 20000 --az 28 --el 21 --dist 12.5 --target=0.2,1.6,0.4
collection --preset cracked-collection --size 900x700 --fov 28 --dist 18.3 --el 17 --az 262 --target 0,0.95,-0.1 --wait 5000
columns    --preset split-columns --size 990x560 --fov 32 --dist 15.8 --el 28 --az 28.8 --target 1.05,0.6,0.1 --wait 5000
tor        --preset moorland-tor --size 865x520 --wait 35000 --az 0 --el=-3 --dist 14.5 --target=1,3.3,0
moss       --preset moss-blanket --size 1200x962 --wait 18000 --el 9 --dist 3.2 --target 0,0.55,0
```

Hide the scale figure, which would give our picture away, with
`--js "lab.state.update('surface',d=>{d.surface.figure=false;d.surface.quality='high'})"`.

## Open critique

**Hero cliff.** Critics like the three-tower skyline, fracture and depth. Largest gap
first: faces are blurry and streaked at one scale, so carve flutes and ledges that
catch light, add pitted grain; towers read as thin shards pressed together, so
thicker tapering buttresses with deep recesses; blade slivers in the centre cleft,
needle tip on the right tower, square moss patch low on the left tower; no warm key
light or readable shadow planes for a sunset; foreground slabs are thin tilted plates
that need continuous stepped beds, thickness and worn lips; moss is a flat green
stain that should be olive, thick on ledges and thin at the lips.

**Basalt.** Critics like density, colour, stepped heights and setting. Column tops are
near-identical flat hexagons: vary side count, size, tilt, dish or break them; edges
ruler-straight: chips, missing corners, irregular bevels; moss is a decal cut off at
cap edges; cross-joints are thin ruled lines: offset the segments; rubble is
miniature intact prisms; the ground is blurry brown without soil build-up.

**Carved collection (won).** Remaining faults: dotted, aliased crack edges on the
left and right boulders; front rock cropped by the frame; sooty bases; large blank
left face on the hero; 387k triangles.

**Split columns.** Prisms stand like planks instead of interlocking on shared faces;
vertical streaks read as wood grain; too few offset cross-joints and missing blocks;
scattered layout with an empty foreground; bases end abruptly. Consider the prism
layout of `formation/` instead of a second one.

**Granite tor.** Big faces are flat with texture projected on: real bulges, pits and
secondary joints; ledges are thin torn shells with black undersides; moss is a flat
stain; ground is a smooth carpet with isolated spikes; flat light on the main face;
black debris on the summit.

**Moss boulder.** Fronds read as fur or conifer needles combed one way: short, dense,
branching, much smaller, random clumps; black hollow left of centre; empty blurred
background with bluish smudges; red-brown rock should be muted grey-ochre granite;
sink the base and run moss into the soil; smaller, varied ferns.

## Ice caves (V0.10)

Scores are ours vs reference, from three critics a round who did not know which was ours. References were supplied by the owner.

| Preset | Round 1 | Round 2 | Round 3 | State |
|---|---|---|---|---|
| `blue-tunnel` | 6-7.5, 6.5-7.5, 6.5-8 | 5.5-7, 6-7.5, 6-7.5 | 7.5-5.5, 7.5-7, 7.5-6.5 | **Won, 3 of 3** |
| `flooded-ice-tunnel` | 6.5-5, 6.5-5.5, 7-5 | 4.5-6.5, 5.5-6.5, 5.5-6 | 6.5-4.5, 6.5-5, 7-5 | **Won, 3 of 3** |
| `snowy-ice-hall` | 6.5-5, 6.5-5, 6.5-5.5 | 4.5-6.5, 5-6.5, 5-7 | 6-5.5, 6-5.5, 6.5-5 | **Won, 3 of 3** |

Round 2 was never merged. None was taken for a photograph. Open points: icecave/critics-3.md.

## Snow (V0.11)

Three new critics a round. Old and new snow were shown from the same camera; the old with its own light. The game picture was supplied by the owner;
round 1 critics recognised it, so that pair was not blind.

| Pair | Round 1 | Round 2 | State |
|---|---|---|---|
| `high-country`, new vs plain snow | 6.5-6, 6.5-6, 6.8-6 | 6.5-5.5, 6.5-5.5, 6.5-5.5 | **Won, 3 of 3** |
| `snow-pass`, new vs plain snow | 6.5-5, 6.5-5.5, 6.5-5.2 | 6-4.5, 6-5.5, 6-5.5 | **Won, 3 of 3** |
| `glacier-field`, new vs plain snow | 6-5.5, 6-5, 6.3-5 | 6-4.5, 6-4.5, 6-5 | **Won, 3 of 3** |
| `snowbound-road` vs the owner's game picture | 4.5-9, 4.5-9, 4.5-9 | 4.5-9, 4.5-8.5, 4.5-8.5 | Behind, 0 of 3 |

Not judged: powder in the wind, walking, `sunrise-drift`, `powder-ridge`, `whiteout`, and the bluer shade added after round 2.
Named by most critics, largest first: roof snow is one smooth sheet and needs broken slabs, bare boards and icicles; slush reads as flat cut-out patches
and needs gloss, ruts and a soft edge; huts and rocks crush to black in the shade; light has no strong lit and shaded halves; the snow edge on the left
ledge of the road scene is a thin polygon sheet; prints look small from afar; foregrounds are empty; caps are evenly thick, like foam.

## Thaw and snow (V0.16)

Three new critics, scores ours vs the other.

| Pair | Scores | State |
|---|---|---|
| `thaw-road` vs `snowbound-road` | 5-3, 5.5-4, 5.5-4 | **Won, 3 of 3** |
| `thaw-road` vs the owner's game picture | 4-8, 4-8.5, 4-9 | Behind, 0 of 3 |
| `sunrise-drift`, its snow vs plain snow | 7-6, 6.5-5.5, 6.5-5.5 | **Won, 3 of 3** |
| `powder-ridge`, its snow vs plain snow | 6-5, 6.5-5.5, 6.5-5.5 | **Won, 3 of 3** |

Named by all three for the road, largest first: the crag is a near-black slab without strata or snow on its ledges; far mountains are pale, streaked like cloth; the road
is a straight strip with a perforated crust; hut walls are a dark smear with white triangles; the foreground is empty. For the other two: small snowy stones sit on the snow
like pillows instead of in it, plain snow has the better, lumpier caps, prints lack a pushed-up rim. Black triangular holes show in the boulders of both road scenes.
The WebGPU material was compared with the WebGL one by eye on ten presets; real WebGPU ran in software only.

## V0.15, not judged

Rock packs. A pack under WebGL looks like the rock built in the browser: canyon, snow pass, copper outcrop and moss terrace were compared by eye. The
WebGPU material was seen on canyon, snow pass and moss terrace, and is a simpler one. Real WebGPU ran in software only; no phone or graphics card was tried.

## V0.14, not judged

Exported files were reloaded in three.js and compared with the plain one: canyon and crystal, near and at the measured distance. Not tried: other engines, a real
phone, Safari, which gets JPEG where WebP was asked for. Texture memory of KTX2 is worked out at one byte a texel; some cards need half of that.

## V0.13, not judged

Checked: every formation kind carves clean; a walker climbs a suggested way in a test; exported files reload in three.js and look the same plain, quantised and
compressed. Not tried: import into Unity, Unreal or Godot, and fingers on a real phone. Slim spires offer only short ways up. File per level repeats the textures.
Carving a hamlet lays its trails again, so homes may move. Walls inside openings are dark and streaky in places.

## V0.12, not judged

Checked by tests and on a phone-sized screen without a graphics card: walking 47 m over drifts, pulling with a mouse, the menu, mining in seven presets.
Villagers were looked at up close in two hamlets; two of them can stand in the same spot at a door. Not tried: fingers on a real phone. A long grab over a neighbouring bump can fold the surface.

## Rocks from detail pieces, not judged yet

- `basalt-columns` reads as a mossy massif, not as columns; the procedural source is better there.
- `hero-cliff` is solid but rounder than its procedural shape, and slow to prepare.
- `canyon-hamlet`: bent faces look like cloth from afar.
- A few slivers at the silhouettes of `mossy-ledges` and `basalt-columns`; small teeth on moss.
- Coarser levels were only looked at close up in a simple renderer.

## Trails, homes and villagers (V0.8), not judged yet

- Slim towers offer no way up, so trails often end below the climb that was asked for.
- Paths on grass take the colour of the ground and are hard to see from afar.
- Thin fins and angular facets remain beside some cuts; mud-brick walls show rock texture.
- Most homes stand at the foot of the rock. Villagers have plain faces and stiff arms.
- Lit windows cast no light. `createRock` leaves window glow and people to the host.
- Medium and low quality were not measured.

## Winter camp (V0.17) against the owner's game picture

Three critics a round, 0 of 3 each time. Ours first: 6-8, 5-8, 5.5-8 (one great dome), then 4.5-7.5, 4-8, 5-8
(`hero-cliff` spires), then 5.5-7.5, 5-7, 5-7.5 (tall `granite-tor`, as shipped). Largest gap: the masses are rounded
loaves. They need stepped shoulders, deep gullies, one bedding direction through all of them, and talus at the foot.

## Crystal caves (V0.18) against the owner's painted blue cave

`azure-lake`, three critics a round, 0 of 3 both times. Ours first: 4-8, 4-8, 4-8, then 4-8, 4-8, 5-8. Praised: the
water and its broken reflections, pillars that flare at the waterline, light that feels like a real place. Largest gaps:
the ceiling and the unlit half sink into navy without planes; the glowing crystals look milky, with little range from
dark core to bright edge; clusters need a crusted socket. The other three scenes were not judged. Never tried on a
real graphics card or phone, where following light through crystals costs the most.

## Crystal caves again (V0.20)

`azure-lake` against the same painting, 0 of 3: 4.5-8, 5-7.5, 5-8. Praised again: the water, and pillars that widen at the waterline.
All three name the same gaps: ceiling and pillars are near-black tubes that need ribs, ledges and rim light from the crystals behind them;
clusters hang in the wall without a crusted rocky base; blue patches on the back wall read as decals; the middle pillar covers the main cluster.
Next: ribbed flowstone pillars, light from crystals on edges that face away from the eye, a socket of rock and small points round every root,
and a camera or layout with one whole cluster in the open. The falling sand, still thin like water up close, was not judged.

## Stepped cliffs and bedded crystals (V0.21)

Three critics on both scenes, 0 of 3 each. `winter-camp` against the owner's game picture 5.5-7.5, 5.5-7.5, 5-7.5; `azure-lake` against the painted cave,
from a new viewpoint, 5-8.5 three times. Changed after that and not judged again: softer light on edges, smaller and sharper rock round crystal roots, thinner snow.
Camp, still open: the rock is a clump on a plain where a mountainside should run out of the picture; a near-black main face without big planes; blue-grey plinths
under the cabins; a pale faceted block at the foot of the right-hand steps; hardly any talus. Cave, still open: the back wall closes the space, so it needs arches
and a dark passage in mist; ribs hardly show on pillars in the dark; crystals are stubby and evenly bright.
After a report from the owner: snow on rock no longer ends along triangles (`StoneBluff.ts`: slope of the place; `DrawnRock.ts`: layers fray out near the drawn rock).
Still angular from close by: thin fins of rock between gullies, and rock corners that stick out of deep snow. `Fine` meshes help there.

V0.22, two rounds of three critics on both scenes, 0 of 3 each time. `winter-camp` 6-8, 6-7.5, 5.5-7.5 with the cliff in shade,
then 6.5-7.5, 5.5-7.5, 6-7.5 with the sun from the side. `azure-lake` 5-8.5 three times with many small clusters, then 5-8.5, 5.5-8.5, 5-8.5
with great crystals that frame its halls. Largest gaps left: the central cliff is one bulging block with drawn cracks and needs
stepped ledges, overhangs and snow lodged on them; great crystals meet the rock without a crusted base and small crystals of graded size.
Praised: arch depth, the wet pillar, rock detail.

V0.23, three rounds of three critics on both scenes. `winter-camp` first won one critic (ours first: 6.5-7.5, 6.5-7, 7-6.5) with even beds under clean snow,
then 6-7.5, 6-7, 5.5-7.5 with uneven beds, then 6-7.5, 6.5-7.5, 6.3-7.6 with large faces. `azure-lake` rose from 4.5-8.5, 6-8.5, 5.5-8.5
to 6.5-8.5, 6-8.5, 6-8.5 and 6.5-8.5, 6.5-8.5, 6.4-8.6, still 0 of 3. Largest gaps left: cracks of the cliff run near parallel and one grey texture covers
all of it, snow dust is spread like salt, the foreground is blank; clusters on the pillar and the ceiling have no crusted base, and
blue haze flattens the rock. Praised: bedding and mass of the cliff, cave rock, water.

V0.24, two rounds. `winter-camp` 6-7.5, 6.5-8, 6-7.5 with a smooth middle face, then **won 2 of 3**: 6.5-6, 7-6.5, 6.5-7.5, with breaks at every scale and firs
in front; the critics who picked it judged the rock and called the reference the better scene overall. `azure-lake` 6.5-8.5, 6.5-8.5, 7-8.5, then 6.5-8.5 three times, 0 of 3.
Largest gaps left: the crag stands abruptly before a softer mountain, near firs look cut out; crystals glow evenly like plastic without
fractures inside, and the pillar blocks the middle of the lake view.

V0.25, five rounds. `winter-camp` 7-6.5, 6.5-7.5, 6.5-7.5 with the craggy mountainside; 6-7.5, 5.5-7.5, 6-7.5 when parts of the cliff were left whole; 6.5-7.5, 6.5-7.5, 6.5-7;
6.5-7.5 three times with deep snow caps, which read as blobs; then **won 2 of 3** again with thin snow: 7-6.5, 7-6.5, 6-7. `azure-lake` stayed 0 of 3: 5.5-8.5, 5.5-8.5, 5-8.5 before a flat back wall,
5.5, 5.5, 6 with a bright far end, 6, 6.5, 6 with a dark one, 6, 6, 6 and 6.5, 6, 6 with mist, each against 8.5. The mist was taken out afterwards and not judged again.
What helps the lake: archways, depth, black rock. What hurts: light on the back wall, haze, crystals cut off by the frame. Largest gaps left: walls without folds and
stalactites, reflections that smear, slopes behind the camp softer than its cliff.

V0.26, ours first. `azure-lake`, upright, 0 of 3 every round: 6.2-8.5, 6-8.3, 6-8.5 with folds; 4.5-8, 5-8.5, 4.5-8.5 with loose crystals; 5.5-8.5, 5-8.5, 5.5-8.5 when crystals cut
off by the edge were left; 5.5-8.5, 5.5-8.5, 5-8.5; 4.5-8.5 three times with a wall close to the eye; 5.5-8.5, 5.5-8.5, 5.8-8.4 looking through an arch, and 6-8.5, 5.5-8.5, 6-8.5 with less haze.
Still asked for: saturated crystal cores instead of pale striped faces, something to see behind the arch, folds that flow without facets, a second rock colour.
`winter-camp`, wide: 6.5-8, 6-7.5, 5.5-7.5, then 6-7, **6.5-6**, 6.5-7.5 with the clearer mountainside and thickets in their true wide place. Won 1 of 3; V0.25 had 2 of 3.
Still asked for: snow that banks on ledges instead of patches with hard edges, a few large calm faces between broken zones, sun on the far rock against a shaded foreground.

V0.27, ours first, 0 of 3 for both scenes. `azure-lake`, upright: 6-8.5, 6-8.5, 5.5-8.5 with crystals of one full cyan, then 6.3-8.6, 5.5-8.5, 6.2-8.6 graded from root to tip.
`winter-camp`, wide: 6.5-7.5, 6.5-7.5, 6-7 with banked snow, then 6.2-7.6, 6-8, 6.3-7.2 with fine snow, which read as speckle; it was softened afterwards and not judged again.
All six agree on what is left. Lake: a flat dark wall behind the arch with a straight waterline, the pillar in front of the best cluster, folds with thin crumpled edges, one colour.
Camp: blocks of one size without large calm planes, even light without a shaded foreground against a sunlit distance, plain cabins and figures.

V0.28, ours first, 0 of 3 for both scenes. `azure-lake`, upright, seed 57: 6-8.5, 6.5-8.5, 6-8.5 with bright outlines on crystals, then 6-8.5, 6.5-8.5, 6.5-8.5 without them.
`winter-camp`, wide, in the shade of a ridge: 6-8, 6.5-8, 6-7.5 with evenly spaced black slots in the cliff, then 6-7.5, 6-7.5, 6.5-7.5 with fewer beds at more angles.
Praised: diagonal crystals, the violet light, reflections; the cliff as the clearer and larger rock. One critic would pick the camp on rock surface alone.
Left for the lake: a flat back wall of stretched texture, crystals too dark in their lower half with abrupt bright tips, the hanging cluster at the upper right is a tangle.
Left for the camp: lumpy snow on the rubble right of the cliff, no talus at its foot, repeated firs and shrubs, plain cabins, no subject in front.

## Open engineering work

- Rock packs were measured on two real cards (`docs/webgpu-performance.md`); phones never were.
  Round 2 timed eight Lab scenes (`docs/performance/round-2/`). Its fixes are untimed; section 12 there asks for round 3.
- Cost at high quality: hero 532k triangles and 36 calls, tor 450k, moss 386k.
  Give the far view a cheaper level.
- Editor: picture pickers for ground, sky and palette; performance screen legible on
  phones; `mossy-basalt` renders very dark; `split-columns` frames too far away.
- Field mode still uses only the original clipped stones.
- Drawn cracks, veins, moss fronds and looks are not baked into exported GLB files.
- Library: no instancing and no WebGPU renderer; ground cover (`cover: true`) is
  untested; moving a rock leaves its ground blend behind; the example has only been
  bundled with Vite; not published to npm.
